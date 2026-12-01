// Life OS sync server (Cloudflare Worker + D1).
//
// It stores one encrypted blob per sync code and nothing else. The browser derives the
// document id, an access token and the encryption key from the code; this server sees the
// id, a hash of the token, and scrambled text it cannot read.
//
//   GET    /v1/docs/:id   X-Have: <version>   -> 200 body + X-Version | 204 unchanged | 404
//   PUT    /v1/docs/:id   X-Base: <version>   -> 200 + X-Version | 412 someone saved first
//   DELETE /v1/docs/:id                        -> 204
// Every request carries "Authorization: Bearer <token>".

const ORIGINS = new Set(['https://solussapientia.github.io', 'http://localhost:4174', 'http://127.0.0.1:4174']);
const MAX_BODY = 1_900_000; // D1 holds at most 2 MB in one value
const MAX_DOCS = 50;        // this is a personal server; refuse to become a public dumping ground

const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const cors = {
      'Access-Control-Allow-Origin': origin && ORIGINS.has(origin) ? origin : 'https://solussapientia.github.io',
      'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Have, X-Base',
      'Access-Control-Expose-Headers': 'X-Version',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const reply = (status, body = null, extra = {}) => new Response(body, { status, headers: { ...cors, ...extra } });
    const say = (status, error, extra) => reply(status, JSON.stringify({ error }), { 'Content-Type': 'application/json', ...extra });

    try {
      if (origin && !ORIGINS.has(origin)) return say(403, 'origin not allowed');
      if (request.method === 'OPTIONS') return reply(204);

      const url = new URL(request.url);
      if (url.pathname === '/') return reply(200, 'Life OS sync server', { 'Content-Type': 'text/plain' });
      const match = url.pathname.match(/^\/v1\/docs\/([0-9a-f]{32})$/);
      if (!match) return say(404, 'not found');
      const id = match[1];
      const token = (request.headers.get('Authorization') || '').match(/^Bearer ([0-9a-f]{64})$/)?.[1];
      if (!token) return say(401, 'missing token');
      const hash = await sha256(token);
      const row = await env.DB.prepare('SELECT version, token_hash FROM docs WHERE id = ?').bind(id).first();
      if (row && row.token_hash !== hash) return say(403, 'wrong token');

      if (request.method === 'GET') {
        if (!row) return say(404, 'no such document');
        const version = { 'X-Version': String(row.version) };
        if (request.headers.get('X-Have') === String(row.version)) return reply(204, null, version);
        const full = await env.DB.prepare('SELECT version, body FROM docs WHERE id = ?').bind(id).first();
        if (!full) return say(404, 'no such document');
        return reply(200, full.body, { 'X-Version': String(full.version), 'Content-Type': 'text/plain' });
      }

      if (request.method === 'PUT') {
        const base = Number(request.headers.get('X-Base'));
        if (!Number.isInteger(base) || base < 0) return say(400, 'X-Base must be a version number');
        const body = await request.text();
        if (!body || body.length > MAX_BODY) return say(413, 'body is empty or too large');
        if (!/^[A-Za-z0-9+/=]+$/.test(body)) return say(400, 'body must be base64');
        const now = Date.now();
        if (!row) {
          if (base !== 0) return say(404, 'no such document');
          const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM docs').first();
          if (n >= MAX_DOCS) return say(507, 'server is full');
          const made = await env.DB.prepare('INSERT INTO docs (id, token_hash, version, body, updated_at) VALUES (?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING').bind(id, hash, body, now).run();
          if (made.meta.changes === 1) return reply(200, null, { 'X-Version': '1' });
        } else {
          // Only saves if nobody else saved since this device last looked.
          const saved = await env.DB.prepare('UPDATE docs SET body = ?, version = version + 1, updated_at = ? WHERE id = ? AND token_hash = ? AND version = ?').bind(body, now, id, hash, base).run();
          if (saved.meta.changes === 1) return reply(200, null, { 'X-Version': String(base + 1) });
        }
        const current = await env.DB.prepare('SELECT version FROM docs WHERE id = ?').bind(id).first();
        return say(412, 'someone saved first', { 'X-Version': String(current?.version ?? 0) });
      }

      if (request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM docs WHERE id = ? AND token_hash = ?').bind(id, hash).run();
        return reply(204);
      }
      return say(405, 'method not allowed');
    } catch (e) {
      return say(500, 'server error');
    }
  },
};
