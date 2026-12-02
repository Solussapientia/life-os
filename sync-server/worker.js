// Life OS sync server (Cloudflare Worker + D1). Two jobs:
//
// 1. Sync. Stores one encrypted blob per sync code. The browser derives the document id, an
//    access token and the encryption key from the code; this server sees the id, a hash of the
//    token, and scrambled text it cannot read.
//
//      GET    /v1/docs/:id          X-Have: <version>  -> 200 body + X-Version | 204 unchanged | 404
//      PUT    /v1/docs/:id          X-Base: <version>  -> 200 + X-Version | 412 someone saved first
//      DELETE /v1/docs/:id                              -> 204
//
// 2. Remote commands for an AI agent. The agent sends a command to an address that contains a
//    secret key. The command waits in a queue until one of the owner's devices (which keep a
//    request open here) collects it, carries it out, and hands back the reply. The server never
//    touches the data itself; it only relays the command text and the reply, then deletes them.
//
//      GET|POST /v1/agent/:key/run            agent: send a command, wait for the reply
//      GET      /v1/agent/:key/result?id=     agent: fetch the reply to a queued command
//      GET|PUT|DELETE /v1/docs/:id/agent      device: is remote control on / turn it on / off
//      GET      /v1/docs/:id/inbox?wait=      device: wait for commands (long poll)
//      POST     /v1/docs/:id/inbox/results    device: hand back replies
//
// 3. Accounts. "Sign in with Google" gives each person their own storage: the first time someone
//    signs in, a sync code is made for them and kept here; every later sign-in, on any device,
//    hands the same code back, and the app syncs with it as in (1). Because this server keeps the
//    code, data belonging to an account is not hidden from whoever runs this server.
//
//      POST /v1/auth/google   { id_token, nonce, adopt? } -> { code, email, name, picture, new }
//
// 4. Clip stats. A signed-in account can link its Post for Me API key. The key is kept here and
//    never sent back to a browser. The routes below call Post for Me with it and return only
//    what the Clip stats page shows: account names and post numbers, with access tokens removed.
//
//      GET    /v1/docs/:id/clips/status     -> { account, connected }
//      PUT    /v1/docs/:id/clips/key        { key }   link a Post for Me key (checked first)
//      DELETE /v1/docs/:id/clips/key
//      GET    /v1/docs/:id/clips/accounts   -> connected social accounts
//      GET    /v1/docs/:id/clips/feed?account=&cursor=   -> one page of an account's posts with numbers
//      GET    /v1/docs/:id/clips/pipeline   -> scheduled / processing / published counts
//      GET    /v1/docs/:id/clips/results    -> every publishing attempt (channel, went out or not, why), 50 posts a page
//
// Device routes carry "Authorization: Bearer <token>" and are limited to the app's own origins.
import { verifyGoogleToken, googleKey, AuthError } from './google.js';
import { normalizePost, sanitizeAccount, refusal, slimResult } from './clips.js';

const ORIGINS = new Set(['https://solussapientia.github.io', 'http://localhost:4174', 'http://127.0.0.1:4174']);
const MAX_BODY = 1_900_000;   // D1 holds at most 2 MB in one value
const MAX_DOCS = 50;          // this is a personal server; refuse to become a public dumping ground
const MAX_USERS = 50;         // accounts that may sign in with Google
const MAX_COMMAND = 20_000;   // characters in one command
const MAX_QUEUE = 100;        // commands waiting for a device
const CLAIM_TTL = 120_000;    // a collected command that got no reply is offered again after this
const KEEP_DONE = 10 * 60_000;      // replies are kept this long, so a retry with the same rid gets the same answer
const KEEP_QUEUED = 24 * 3600_000;  // commands nobody collected are dropped after a day
const STEP = 700;             // how often a waiting request looks again (stays under 50 queries per request)

const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function newCode() {
  let out = '';
  while (out.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && out.length < 20) out += CODE_ALPHABET[b % 31];
  return out;
}
const validCode = (c) => typeof c === 'string' && c.length === 20 && [...c].every((ch) => CODE_ALPHABET.includes(ch));
/** The document id a sync code leads to. Must match deriveKeys() in js/sync/crypto.js. */
async function docIdOf(code) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('life-os-sync-v1'), info: enc.encode('document id') }, base, 128);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** The Google account whose data lives in this document, or null. */
async function accountFor(db, id) {
  const { results } = await db.prepare('SELECT sub, code, doc_id, pfm_key FROM users').all();
  for (const u of results) {
    if (!u.doc_id) {
      u.doc_id = await docIdOf(u.code);
      await db.prepare('UPDATE users SET doc_id = ? WHERE sub = ?').bind(u.doc_id, u.sub).run();
    }
    if (u.doc_id === id) return u;
  }
  return null;
}
const PFM = 'https://api.postforme.dev';
const pfm = (key, path) => fetch(PFM + path, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

/* ---------- the agent's side ---------- */
const AGENT_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
const agentReply = (status, body) => new Response(JSON.stringify(body, null, 2), { status, headers: AGENT_HEADERS });
const RESERVED = ['do', 'cmd', 'rid', 'wait'];

function queuedReply(id) {
  return agentReply(202, {
    ok: false, queued: true, id,
    error: { code: 'queued', message: 'No Life OS device answered in time, so the command is waiting in the queue. It will be carried out as soon as Life OS is open on one of the owner\'s devices. Do not send it again; ask for the outcome later with /result?id=' + id + '.' },
  });
}
const doneReply = (row) => { try { return agentReply(200, JSON.parse(row.result)); } catch { return agentReply(200, { ok: false, error: { code: 'internal_error', message: 'The reply could not be read.' } }); } };

async function waitForReply(db, id, seconds) {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const row = await db.prepare('SELECT status, result FROM commands WHERE id = ?').bind(id).first();
    if (!row) return agentReply(410, { ok: false, error: { code: 'expired', message: 'That command is no longer in the queue.' } });
    if (row.status === 'done') return doneReply(row);
    if (Date.now() + STEP > until) return queuedReply(id);
    await sleep(STEP);
  }
}

async function agent(request, env, url, key, action) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: AGENT_HEADERS });
  const db = env.DB;
  const owner = await db.prepare('SELECT doc_id FROM agents WHERE key_hash = ?').bind(await sha256(key)).first();
  if (!owner) return agentReply(404, { ok: false, error: { code: 'wrong_key', message: 'This Life OS agent address is not valid any more. Ask the owner for the current one from the Agent page in Life OS.' } });
  const doc = owner.doc_id;
  const q = url.searchParams;
  const wait = clamp(Number(q.get('wait') ?? 15), 0, 20);

  if (action === 'result') {
    const row = await db.prepare('SELECT id FROM commands WHERE id = ? AND doc_id = ?').bind(Number(q.get('id')) || 0, doc).first();
    if (!row) return agentReply(404, { ok: false, error: { code: 'not_found', message: 'There is no queued command with that id. Replies are kept for ten minutes.' } });
    return waitForReply(db, row.id, wait);
  }

  // Read the command: a POST body (JSON or short form), ?cmd=<json>, or ?do=<name>&param=value…
  let input = '';
  if (request.method === 'POST') input = (await request.text()).trim();
  else if (q.get('cmd')) input = q.get('cmd');
  else if (q.get('do')) {
    const o = { do: q.get('do') };
    for (const [k, v] of q) if (!RESERVED.includes(k)) o[k] = v;
    input = JSON.stringify(o);
  }
  if (!input) {
    return agentReply(200, {
      ok: true, message: 'This is the Life OS remote API. Send a command with ?do=<command>&<parameter>=<value>, or POST a JSON command. Try ?do=help for the list of commands, or ?do=status for today.',
      examples: ['?do=status', '?do=tasks.add&title=Call+the+bank&due=tomorrow', 'POST {"do": "food.log", "name": "Greek yogurt", "calories": 150}'],
    });
  }
  if (input.length > MAX_COMMAND) return agentReply(413, { ok: false, error: { code: 'too_big', message: 'That command is too long.' } });

  const now = Date.now();
  const rid = (q.get('rid') || '').slice(0, 80) || null;
  if (rid) {
    // The same rid twice means a retry: answer with the first attempt instead of doing it again.
    const seen = await db.prepare('SELECT id FROM commands WHERE doc_id = ? AND rid = ?').bind(doc, rid).first();
    if (seen) return waitForReply(db, seen.id, wait);
  }
  await db.prepare('DELETE FROM commands WHERE (status = \'done\' AND created_at < ?) OR created_at < ?').bind(now - KEEP_DONE, now - KEEP_QUEUED).run();
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM commands WHERE doc_id = ? AND status != \'done\'').bind(doc).first();
  if (n >= MAX_QUEUE) return agentReply(429, { ok: false, error: { code: 'queue_full', message: 'Too many commands are waiting for a Life OS device. Try again once Life OS has been opened.' } });
  const made = await db.prepare('INSERT INTO commands (doc_id, rid, input, status, created_at) VALUES (?, ?, ?, \'new\', ?) RETURNING id').bind(doc, rid, input, now).first();
  return waitForReply(db, made.id, wait);
}

/* ---------- the devices' side ---------- */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      const forAgent = url.pathname.match(/^\/v1\/agent\/([a-z0-9]{24,64})(?:\/(run|result))?\/?$/);
      if (forAgent) return await agent(request, env, url, forAgent[1], forAgent[2] || 'run');
    } catch (e) {
      return agentReply(500, { ok: false, error: { code: 'server_error', message: 'The Life OS relay had a problem. Try again in a moment.' } });
    }

    const origin = request.headers.get('Origin');
    const cors = {
      'Access-Control-Allow-Origin': origin && ORIGINS.has(origin) ? origin : 'https://solussapientia.github.io',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Have, X-Base',
      'Access-Control-Expose-Headers': 'X-Version, X-Auth-Error',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const reply = (status, body = null, extra = {}) => new Response(body, { status, headers: { ...cors, ...extra } });
    const say = (status, error, extra) => reply(status, JSON.stringify({ error }), { 'Content-Type': 'application/json', ...extra });
    const json = (status, value) => reply(status, JSON.stringify(value), { 'Content-Type': 'application/json' });

    try {
      if (origin && !ORIGINS.has(origin)) return say(403, 'origin not allowed');
      if (request.method === 'OPTIONS') return reply(204);
      if (url.pathname === '/') return reply(200, 'Life OS sync server', { 'Content-Type': 'text/plain' });

      /* --- accounts --- */
      if (url.pathname === '/v1/auth/google') {
        if (request.method !== 'POST') return say(405, 'method not allowed');
        if (!env.GOOGLE_CLIENT_ID) return say(503, 'google sign-in is not set up');
        const body = await request.json().catch(() => null);
        let who;
        try { who = await verifyGoogleToken(body?.id_token, { clientId: env.GOOGLE_CLIENT_ID, getKey: googleKey, nonce: body?.nonce ?? '' }); }
        catch (e) { if (e instanceof AuthError) return say(401, e.message, { 'X-Auth-Error': e.code }); throw e; }
        const allowed = (env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
        if (allowed.length && !allowed.includes(who.email.toLowerCase())) return say(403, 'this Google account is not allowed here');
        const db = env.DB;
        const now = Date.now();
        let user = await db.prepare('SELECT code FROM users WHERE sub = ?').bind(who.sub).first();
        const isNew = !user;
        if (!user) {
          const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').first();
          if (n >= MAX_USERS) return say(507, 'no more accounts can be created');
          // A device that was already syncing with a code can bring that data into the new account.
          let code = validCode(body?.adopt) ? body.adopt : newCode();
          if (await db.prepare('SELECT 1 AS x FROM users WHERE code = ?').bind(code).first()) code = newCode();
          await db.prepare('INSERT INTO users (sub, email, name, picture, code, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(sub) DO NOTHING').bind(who.sub, who.email, who.name, who.picture, code, now, now).run();
          user = await db.prepare('SELECT code FROM users WHERE sub = ?').bind(who.sub).first();
        } else {
          await db.prepare('UPDATE users SET email = ?, name = ?, picture = ?, last_login = ? WHERE sub = ?').bind(who.email, who.name, who.picture, now, who.sub).run();
        }
        return json(200, { code: user.code, email: who.email, name: who.name, picture: who.picture, new: isNew });
      }

      const match = url.pathname.match(/^\/v1\/docs\/([0-9a-f]{32})(\/agent|\/inbox|\/inbox\/results|\/clips\/(?:status|key|accounts|feed|pipeline|results))?$/);
      if (!match) return say(404, 'not found');
      const id = match[1], part = match[2] || '';
      const token = (request.headers.get('Authorization') || '').match(/^Bearer ([0-9a-f]{64})$/)?.[1];
      if (!token) return say(401, 'missing token');
      const hash = await sha256(token);
      const db = env.DB;
      const row = await db.prepare('SELECT version, token_hash FROM docs WHERE id = ?').bind(id).first();
      if (row && row.token_hash !== hash) return say(403, 'wrong token');
      const method = request.method;

      /* --- remote control for an agent --- */
      if (part) {
        if (!row) return say(404, 'no such document');

        /* --- clip stats (Post for Me) --- */
        if (part.startsWith('/clips/')) {
          const user = await accountFor(db, id);
          const what = part.slice(7);
          if (what === 'status') return json(200, { account: !!user, connected: !!user?.pfm_key });
          if (!user) return say(403, 'sign in with Google to use clip stats');
          if (what === 'key') {
            if (method === 'DELETE') { await db.prepare('UPDATE users SET pfm_key = NULL WHERE sub = ?').bind(user.sub).run(); return reply(204); }
            if (method !== 'PUT') return say(405, 'method not allowed');
            const body = await request.json().catch(() => null);
            const key = typeof body?.key === 'string' ? body.key.trim() : '';
            if (key.length < 16 || key.length > 4000 || /\s/.test(key)) return say(400, 'that does not look like an API key');
            const check = await pfm(key, '/v1/social-accounts?limit=1');
            if (check.status === 401 || check.status === 403) return say(400, 'Post for Me rejected that key');
            if (!check.ok) return say(502, `Post for Me answered ${check.status}`);
            await db.prepare('UPDATE users SET pfm_key = ? WHERE sub = ?').bind(key, user.sub).run();
            return reply(204);
          }
          if (method !== 'GET') return say(405, 'method not allowed');
          if (!user.pfm_key) return say(404, 'Post for Me is not connected');
          // A 401 can mean the key is dead or only that one channel's own sign-in has lapsed; tell them apart.
          const why = async (r) => refusal(r.status, await r.json().catch(() => null));
          const upstream = async (r, w) => { w ||= await why(r); return w.kind === 'key' ? say(401, 'Post for Me no longer accepts the saved key')
            : w.kind === 'busy' ? say(429, 'Post for Me is rate limiting; try again shortly')
            : w.kind === 'channel' ? say(424, w.message) : say(502, `Post for Me answered ${r.status}`); };

          if (what === 'accounts') {
            const accounts = [];
            for (let offset = 0, page = 0; page < 6; page++) {
              const r = await pfm(user.pfm_key, `/v1/social-accounts?limit=100&offset=${offset}`);
              if (!r.ok) return upstream(r);
              const d = await r.json();
              for (const a of d.data || []) accounts.push(sanitizeAccount(a));
              offset += (d.data || []).length;
              if (!d.meta?.next || !(d.data || []).length) break;
            }
            return json(200, { accounts });
          }
          if (what === 'feed') {
            const account = url.searchParams.get('account') || '';
            if (!/^[A-Za-z0-9_-]{3,100}$/.test(account)) return say(400, 'bad account id');
            const cursor = url.searchParams.get('cursor');
            const r = await pfm(user.pfm_key, `/v1/social-account-feeds/${account}?limit=50&expand=metrics${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
            if (!r.ok) {
              const w = await why(r);
              // The channel itself needs reconnecting: an answer about this channel, not a failure of the request.
              if (w.kind === 'channel') return json(200, { posts: [], cursor: null, problem: w.message || 'This channel needs reconnecting in Post for Me.' });
              return upstream(r, w);
            }
            const d = await r.json();
            return json(200, { posts: (d.data || []).map(normalizePost).filter((x) => x && x.id), cursor: d.meta?.has_more ? d.meta.cursor || null : null });
          }
          if (what === 'pipeline') {
            const total = async (status) => { const r = await pfm(user.pfm_key, `/v1/social-posts?limit=1&status=${status}`); return r.ok ? (await r.json()).meta?.total ?? 0 : null; };
            const [scheduled, processing, processed, draft] = await Promise.all(['scheduled', 'processing', 'processed', 'draft'].map(total));
            return json(200, { scheduled, processing, processed, draft });
          }
          if (what === 'results') {
            // Every publishing attempt, 50 posts a page (each post has one attempt per channel it was sent to).
            const offset = clamp(parseInt(url.searchParams.get('offset') || '0', 10), 0, 100000);
            const r = await pfm(user.pfm_key, `/v1/social-post-results?limit=50&offset=${offset}`);
            if (!r.ok) return upstream(r);
            const d = await r.json();
            return json(200, { results: (d.data || []).map(slimResult).filter((x) => x.account), next: d.meta?.next ? offset + 50 : null });
          }
          return say(404, 'not found');
        }
        if (part === '/agent') {
          if (method === 'GET') {
            const a = await db.prepare('SELECT created_at FROM agents WHERE doc_id = ?').bind(id).first();
            return json(200, { enabled: !!a });
          }
          if (method === 'PUT') {
            const body = await request.json().catch(() => null);
            if (!body || !/^[0-9a-f]{64}$/.test(body.hash || '')) return say(400, 'hash must be a SHA-256 in hex');
            await db.batch([
              db.prepare('DELETE FROM agents WHERE doc_id = ?').bind(id),
              db.prepare('INSERT INTO agents (key_hash, doc_id, created_at) VALUES (?, ?, ?)').bind(body.hash, id, Date.now()),
            ]);
            return reply(204);
          }
          if (method === 'DELETE') {
            await db.batch([db.prepare('DELETE FROM agents WHERE doc_id = ?').bind(id), db.prepare('DELETE FROM commands WHERE doc_id = ?').bind(id)]);
            return reply(204);
          }
          return say(405, 'method not allowed');
        }
        if (part === '/inbox' && method === 'GET') {
          // Hold the request open until a command arrives, so the device hears about it at once.
          const until = Date.now() + clamp(Number(url.searchParams.get('wait') ?? 20), 0, 25) * 1000;
          for (;;) {
            const now = Date.now();
            const got = await db.prepare(`UPDATE commands SET status = 'claimed', claimed_at = ?1
              WHERE id IN (SELECT id FROM commands WHERE doc_id = ?2 AND (status = 'new' OR (status = 'claimed' AND claimed_at < ?3)) ORDER BY id LIMIT 20)
              RETURNING id, input`).bind(now, id, now - CLAIM_TTL).all();
            if (got.results.length) return json(200, got.results);
            if (Date.now() + STEP > until) return reply(204);
            await sleep(STEP);
          }
        }
        if (part === '/inbox/results' && method === 'POST') {
          const items = await request.json().catch(() => null);
          if (!Array.isArray(items) || items.length > 50) return say(400, 'expected a list of results');
          const good = items.filter((x) => Number.isInteger(x?.id) && typeof x.result === 'string' && x.result.length <= MAX_BODY);
          if (good.length) await db.batch(good.map((x) => db.prepare('UPDATE commands SET status = \'done\', result = ? WHERE id = ? AND doc_id = ?').bind(x.result, x.id, id)));
          return reply(204);
        }
        return say(405, 'method not allowed');
      }

      /* --- the synced document --- */
      if (method === 'GET') {
        if (!row) return say(404, 'no such document');
        const version = { 'X-Version': String(row.version) };
        if (request.headers.get('X-Have') === String(row.version)) return reply(204, null, version);
        const full = await db.prepare('SELECT version, body FROM docs WHERE id = ?').bind(id).first();
        if (!full) return say(404, 'no such document');
        return reply(200, full.body, { 'X-Version': String(full.version), 'Content-Type': 'text/plain' });
      }

      if (method === 'PUT') {
        const base = Number(request.headers.get('X-Base'));
        if (!Number.isInteger(base) || base < 0) return say(400, 'X-Base must be a version number');
        const body = await request.text();
        if (!body || body.length > MAX_BODY) return say(413, 'body is empty or too large');
        if (!/^[A-Za-z0-9+/=]+$/.test(body)) return say(400, 'body must be base64');
        const now = Date.now();
        if (!row) {
          if (base !== 0) return say(404, 'no such document');
          const { n } = await db.prepare('SELECT COUNT(*) AS n FROM docs').first();
          if (n >= MAX_DOCS) return say(507, 'server is full');
          const made = await db.prepare('INSERT INTO docs (id, token_hash, version, body, updated_at) VALUES (?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING').bind(id, hash, body, now).run();
          if (made.meta.changes === 1) return reply(200, null, { 'X-Version': '1' });
        } else {
          // Only saves if nobody else saved since this device last looked.
          const saved = await db.prepare('UPDATE docs SET body = ?, version = version + 1, updated_at = ? WHERE id = ? AND token_hash = ? AND version = ?').bind(body, now, id, hash, base).run();
          if (saved.meta.changes === 1) return reply(200, null, { 'X-Version': String(base + 1) });
        }
        const current = await db.prepare('SELECT version FROM docs WHERE id = ?').bind(id).first();
        return say(412, 'someone saved first', { 'X-Version': String(current?.version ?? 0) });
      }

      if (method === 'DELETE') {
        await db.batch([
          db.prepare('DELETE FROM docs WHERE id = ? AND token_hash = ?').bind(id, hash),
          db.prepare('DELETE FROM agents WHERE doc_id = ?').bind(id),
          db.prepare('DELETE FROM commands WHERE doc_id = ?').bind(id),
        ]);
        return reply(204);
      }
      return say(405, 'method not allowed');
    } catch (e) {
      return say(500, 'server error');
    }
  },
};
