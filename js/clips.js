// Clip stats data: talks to the Life OS server, which holds the Post for Me key and returns
// account names and post numbers only. What comes back is kept on this device so the page
// opens instantly and works offline; "Refresh" fetches it again.
import { syncAuth, syncInfo } from './sync/sync.js';
import { healthOf } from './clips-math.js';

const K = { cache: 'lifeos:clips', daily: 'lifeos:clips-daily' };
const read = (key, fallback = null) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const PAGES_PER_ACCOUNT = 6;  // up to 50 posts a page; TikTok gives 20
const RESULT_PAGES = 8;       // 50 posts' publishing attempts a page
const OLDEST = 120 * 864e5;   // stop paging once posts are older than this
const STALE = 15 * 60e3;      // refresh by itself when the saved copy is older than this

/** { at, accounts, posts, pipeline, skipped, health } from the last successful refresh, or null. */
export const clipsData = () => read(K.cache);
/** Views and engagement gained per day, as seen between refreshes on this device: { 'YYYY-MM-DD': { views, likes, comments, shares } }. */
export const clipsDaily = () => read(K.daily, {});

let status = { link: null, busy: false, progress: '', error: '' }; // link: null (unknown) | { account, connected }
const listeners = new Set();
export const onClips = (fn) => listeners.add(fn);
export const clipsStatus = () => status;
function set(patch) { status = { ...status, ...patch }; for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } } }

class ClipsError extends Error { constructor(code, message) { super(message); this.code = code; } }

async function call(path, init = {}) {
  const a = await syncAuth();
  if (!a) throw new ClipsError('signed_out', 'Sign in with Google first. Clip stats belong to your account.');
  let r;
  for (let attempt = 0; ; attempt++) {
    try { r = await fetch(`${a.url}/clips/${path}`, { ...init, headers: { ...a.headers, ...(init.headers || {}) }, cache: 'no-store' }); }
    catch { throw new ClipsError('offline', 'Could not reach the Life OS server. Check your connection.'); }
    if ((r.status !== 429 && r.status < 500) || attempt >= 3) break;
    await new Promise((done) => setTimeout(done, [1500, 4000, 9000][attempt])); // Post for Me asked us to slow down; wait and ask again
  }
  if (r.ok) return r.status === 204 ? null : r.json();
  const said = (await r.json().catch(() => ({}))).error || '';
  if (r.status === 404 && path !== 'status') throw new ClipsError(/no such document/.test(said) ? 'not_saved' : 'not_connected', /no such document/.test(said) ? 'Your account has not finished its first sync yet. Try again in a moment.' : 'Post for Me is not connected yet.');
  if (r.status === 403) throw new ClipsError('signed_out', 'Sign in with Google first. Clip stats belong to your account.');
  if (r.status === 401) throw new ClipsError('key_rejected', 'Post for Me no longer accepts the saved key. Connect it again.');
  if (r.status === 429) throw new ClipsError('rate_limited', 'Post for Me is busy. Try again in a minute.');
  throw new ClipsError('server', said ? said[0].toUpperCase() + said.slice(1) + '.' : `The server answered with an error (${r.status}).`);
}

/** Ask the server whether this account is signed in and has Post for Me linked. */
export async function checkLink() {
  if (!syncInfo().on) { set({ link: { account: false, connected: false } }); return status.link; }
  try { set({ link: await call('status'), error: '' }); }
  catch (e) { set({ link: e.code === 'signed_out' || e.code === 'not_saved' ? { account: false, connected: false } : status.link, error: e.code === 'offline' ? '' : e.message }); }
  return status.link;
}

/** Link a Post for Me API key to this account. The server checks it with Post for Me before saving. */
export async function connectClips(key) {
  await call('key', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: String(key).trim() }) });
  set({ link: { account: true, connected: true }, error: '' });
  return refreshClips();
}

export async function disconnectClips() {
  await call('key', { method: 'DELETE' });
  try { localStorage.removeItem(K.cache); localStorage.removeItem(K.daily); } catch {}
  set({ link: { account: true, connected: false }, error: '' });
}

/** Work out what was gained since the previous refresh and add it to today's tally. */
function track(before, posts, now) {
  if (!before?.posts) return; // the first refresh is the baseline
  const old = new Map(before.posts.map((p) => [p.id, p]));
  const gain = { views: 0, likes: 0, comments: 0, shares: 0 };
  for (const p of posts) {
    if (!p.m) continue;
    const was = old.get(p.id);
    // A post not seen before only counts if it was published since the last refresh.
    if (!was && !(p.at && Date.parse(p.at) > before.at)) continue;
    for (const k of Object.keys(gain)) gain[k] += Math.max(0, p.m[k] - (was?.m?.[k] || 0));
  }
  const daily = clipsDaily();
  const key = dayKey(new Date(now));
  const day = (daily[key] ||= { views: 0, likes: 0, comments: 0, shares: 0 });
  for (const k of Object.keys(gain)) day[k] += gain[k];
  const keep = Object.keys(daily).sort().slice(-120);
  write(K.daily, Object.fromEntries(keep.map((k) => [k, daily[k]])));
}

let running = null;
/** Fetch everything again. Resolves with the new data; rejects with why it could not. */
export function refreshClips() {
  if (running) return running;
  running = (async () => {
    set({ busy: true, progress: 'Loading your channels…', error: '' });
    try {
      const { accounts } = await call('accounts');
      const now = Date.now();
      const posts = [];
      const skipped = [];
      const queue = accounts.filter((a) => a.status === 'connected');
      let done = 0;
      const worker = async () => {
        for (let a = queue.shift(); a; a = queue.shift()) {
          try {
            let cursor = null;
            for (let page = 0; page < PAGES_PER_ACCOUNT; page++) {
              const d = await call(`feed?account=${encodeURIComponent(a.id)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
              if (d.problem) { skipped.push({ id: a.id, username: a.username, platform: a.platform, reason: d.problem, reconnect: true }); break; }
              for (const p of d.posts) posts.push({ ...p, account: a.id, platform: p.platform || a.platform });
              const oldest = d.posts.reduce((t, p) => Math.min(t, Date.parse(p.at || 0) || t), now);
              cursor = d.cursor;
              if (!cursor || oldest < now - OLDEST) break;
            }
          } catch (e) {
            if (e.code === 'key_rejected' || e.code === 'offline') throw e;
            skipped.push({ id: a.id, username: a.username, platform: a.platform, reason: e.message });
          }
          set({ progress: `Loaded ${++done} of ${accounts.filter((x) => x.status === 'connected').length} channels…` });
        }
      };
      await Promise.all([worker(), worker()]); // two channels at a time, to stay under Post for Me's rate limit
      // The same clip can come back twice across pages; keep one.
      const seen = new Set();
      const unique = posts.filter((p) => { const k = `${p.account}:${p.id}`; if (seen.has(k)) return false; seen.add(k); return true; });
      let pipeline = null;
      try { pipeline = await call('pipeline'); } catch { /* optional */ }
      // What was sent to each channel and whether it went out. Also the only record of clips on
      // channels whose platform returns no feed, so those are added as clips without numbers.
      set({ progress: 'Checking what was published…' });
      let health = [];
      try {
        const results = [];
        // One page after another: Post for Me answers with an error when asked for a page past the end.
        for (let offset = 0, page = 0; offset != null && page < RESULT_PAGES; page++) {
          const d = await call(`results?offset=${offset}`);
          results.push(...d.results);
          offset = d.next;
        }
        health = healthOf(results);
        for (const r of results) {
          if (!r.ok || !r.id || seen.has(`${r.account}:${r.id}`)) continue;
          const a = accounts.find((x) => x.id === r.account);
          if (!a) continue;
          seen.add(`${r.account}:${r.id}`);
          unique.push({ id: r.id, account: r.account, platform: a.platform, at: r.at, url: r.url, text: '', viaApi: true, m: null });
        }
      } catch (e) {
        if (e.code === 'key_rejected') throw e;
        // Could not be read this time: keep what the last refresh knew rather than showing nothing.
        const last = clipsData();
        health = last?.health || [];
        for (const p of last?.posts || []) {
          if (p.m || seen.has(`${p.account}:${p.id}`)) continue;
          seen.add(`${p.account}:${p.id}`);
          unique.push(p);
        }
      }
      track(clipsData(), unique, now);
      const data = { at: now, accounts, posts: unique, pipeline, skipped, health };
      if (!write(K.cache, data)) write(K.cache, { ...data, posts: unique.slice(0, 800) });
      set({ busy: false, progress: '', error: '', link: { account: true, connected: true } });
      return data;
    } catch (e) {
      set({ busy: false, progress: '', error: e.message, ...(e.code === 'not_connected' ? { link: { account: true, connected: false } } : {}) });
      throw e;
    } finally { running = null; }
  })();
  return running;
}

/** Called when the Clip stats page opens: learn the link state, and refresh if the saved copy is old. */
export async function openClips() {
  const link = status.link || await checkLink();
  if (!link?.connected || status.busy) return;
  const data = clipsData();
  if (!data || Date.now() - data.at > STALE) refreshClips().catch(() => {});
}
