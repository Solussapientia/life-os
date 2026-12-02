// Sync in the app: wires the replica to the store, localStorage and the server, and keeps it running.
import { state, onCommit, applySynced, freshState } from '../store.js';
import { emptyStamps, merge, LISTS } from './merge.js';
import { newCode, cleanCode, validCode, formatCode, deriveKeys, open } from './crypto.js';
import { Replica, syncRound, SyncError } from './replica.js';

import { SERVER } from '../config.js';
export { SERVER };
const K = { cfg: 'lifeos:sync', stamps: 'lifeos:sync-stamps' };
const POLL = 8000;          // how often to look for changes from other devices while the app is open
const SEND_AFTER = 1500;    // how long to wait after an edit before sending it

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

/** { code, version, dirty, last } while sync is on, otherwise null. */
const cfg = () => read(K.cfg, null);
const setCfg = (patch) => { const c = cfg(); if (c) write(K.cfg, { ...c, ...patch }); };

const replica = new Replica({
  getState: () => state,
  adopt: applySynced,
  fresh: freshState,
  loadStamps: () => read(K.stamps, emptyStamps()),
  saveStamps: (s) => write(K.stamps, s),
  setDirty: (dirty) => setCfg({ dirty }),
  now: () => Date.now(),
});
const dev = { replica, version: () => cfg()?.version || 0, setVersion: (version) => setCfg({ version }), isDirty: () => !!cfg()?.dirty, setDirty: (dirty) => setCfg({ dirty }) };

// Every change to the data passes through here; local edits are stamped and queued for sending.
onCommit((kind) => {
  if (!cfg()) return;
  if (replica.commit(kind)) schedule(SEND_AFTER);
});

const keyCache = new Map();
const keysFor = (code) => { if (!keyCache.has(code)) keyCache.set(code, deriveKeys(code)); return keyCache.get(code); };

function net(k) {
  const url = `${SERVER}/v1/docs/${k.id}`;
  const auth = { Authorization: `Bearer ${k.token}` };
  const version = (r) => Number(r.headers.get('X-Version')) || 0;
  return {
    async get(have) {
      const r = await fetch(url, { headers: { ...auth, 'X-Have': String(have) }, cache: 'no-store' });
      return { status: r.status, version: version(r), body: r.status === 200 ? await r.text() : null };
    },
    async put(base, body) {
      const r = await fetch(url, { method: 'PUT', headers: { ...auth, 'X-Base': String(base), 'Content-Type': 'text/plain' }, body, cache: 'no-store' });
      return { status: r.status, version: version(r) };
    },
    async remove() { return (await fetch(url, { method: 'DELETE', headers: auth, cache: 'no-store' })).status; },
  };
}

/** Where this device's synced copy lives and how to prove access, or null while sync is off. */
export async function syncAuth() {
  const c = cfg();
  if (!c) return null;
  const k = await keysFor(c.code);
  return { url: `${SERVER}/v1/docs/${k.id}`, headers: { Authorization: `Bearer ${k.token}` } };
}

/* ---------- status ---------- */
let status = { state: 'off', error: '' };  // off | ok | syncing | offline | error
let lastOk = 0;
const listeners = new Set();
/** Be told whenever the sync status changes. */
export const onSync = (fn) => listeners.add(fn);
function setStatus(next, error = '') {
  if (status.state === next && status.error === error) return;
  status = { state: next, error };
  for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } }
}
export function syncInfo() {
  const c = cfg();
  return { on: !!c, code: c ? formatCode(c.code) : '', state: c ? status.state : 'off', error: status.error, last: Math.max(lastOk, c?.last || 0), pending: !!c?.dirty };
}
export const hasData = () => LISTS.some((k) => state[k]?.length);

/* ---------- the loop ---------- */
let timer = 0, running = null, again = false, fails = 0;
function schedule(ms) {
  clearTimeout(timer);
  if (cfg()) timer = setTimeout(() => { syncNow().catch(() => {}); }, ms);
}
function stopLocal() {
  clearTimeout(timer);
  try { localStorage.removeItem(K.cfg); localStorage.removeItem(K.stamps); } catch {}
}

/** Sync once, now. Resolves with { pulled, pushed }; rejects with the reason it could not. */
export function syncNow() {
  const c = cfg();
  if (!c) return Promise.resolve(null);
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      const k = await keysFor(c.code);
      const round = () => syncRound(dev, net(k), k.key);
      // One tab at a time, when several are open on this device.
      const result = navigator.locks ? await navigator.locks.request('lifeos-sync', round) : await round();
      fails = 0;
      lastOk = Date.now();
      if (result.pulled || result.pushed) setCfg({ last: lastOk });
      setStatus('ok');
      return result;
    } catch (e) {
      fails++;
      if (e instanceof SyncError && e.code === 'gone') {
        stopLocal();
        setStatus('off', `${e.message} Sync was turned off on this device; the data here is untouched.`);
      } else if (e instanceof SyncError) setStatus('error', e.message);
      else setStatus('offline'); // fetch failed: no connection, or the server could not be reached
      throw e;
    } finally {
      running = null;
      const soon = again;
      again = false;
      if (cfg()) {
        if (soon) schedule(250);
        else if (!document.hidden) schedule(Math.min(60000, POLL * 2 ** Math.min(fails, 3)));
        else if (cfg().dirty) schedule(20000);
      }
    }
  })();
  return running;
}

/** Turn sync on for the first time. Returns the new status, including the code to enter on other devices. */
export async function startSync(code = newCode()) {
  if (cfg()) return syncInfo();
  write(K.cfg, { code: cleanCode(code), version: 0, dirty: true, last: 0 });
  replica.begin(2);
  setStatus('syncing');
  try { await syncNow(); } catch { /* stays on and retries by itself */ }
  return syncInfo();
}

/**
 * Join sync that was started on another device.
 * mode 'merge' keeps what is on this device and combines it; 'replace' swaps it for the synced data.
 */
export async function joinSync(codeText, mode = 'merge') {
  if (cfg()) throw new SyncError('already_on', 'Sync is already on for this device.');
  if (!validCode(codeText)) throw new SyncError('bad_code', 'That does not look like a sync code. It is 20 letters and numbers.');
  const code = cleanCode(codeText);
  const k = await keysFor(code);
  // Fetch and unlock the synced copy before touching anything here, so a wrong code changes nothing.
  let probe;
  try { probe = await net(k).get(0); } catch { throw new SyncError('offline', 'Could not reach the sync server. Check your connection and try again.'); }
  if (probe.status === 404) throw new SyncError('no_such_code', 'No synced data was found for that code. Check it and try again.');
  if (probe.status !== 200) throw new SyncError('server', `The sync server answered with an error (${probe.status}).`);
  const remote = await open(k.key, probe.body);

  if (mode === 'replace') {
    const blank = freshState();
    blank.settings.theme = state.settings.theme;
    blank.settings.collapsed = state.settings.collapsed;
    applySynced(blank);
  }
  write(K.cfg, { code, version: probe.version, dirty: false, last: Date.now() });
  replica.begin(1);
  const m = merge(replica.localDoc(), remote);
  if (m.aBehind) replica.apply(m.doc);
  if (m.bBehind) setCfg({ dirty: true });
  lastOk = Date.now();
  setStatus('ok');
  syncNow().catch(() => {});
  return syncInfo();
}

/** Is there already synced data stored under this code? */
export async function codeExists(codeText) {
  const k = await keysFor(cleanCode(codeText));
  let probe;
  try { probe = await net(k).get(0); } catch { throw new SyncError('offline', 'Could not reach the sync server. Check your connection and try again.'); }
  if (probe.status === 200) return true;
  if (probe.status === 404) return false;
  throw new SyncError('server', `The sync server answered with an error (${probe.status}).`);
}

/** Turn sync off on this device. With `cloud`, also delete the encrypted copy from the server. */
export async function stopSync({ cloud = false } = {}) {
  const c = cfg();
  if (!c) return;
  if (cloud) {
    let code;
    try { code = await net(await keysFor(c.code)).remove(); } catch { throw new SyncError('offline', 'Could not reach the sync server, so the cloud copy was not deleted.'); }
    if (code !== 204) throw new SyncError('server', `The sync server answered with an error (${code}).`);
  }
  stopLocal();
  setStatus('off');
}

/** Call once at start-up. */
export function initSync() {
  document.addEventListener('visibilitychange', () => { if (cfg() && (!document.hidden || cfg().dirty)) syncNow().catch(() => {}); });
  addEventListener('online', () => { if (cfg()) syncNow().catch(() => {}); });
  // Sync turned on or off in another tab of this browser.
  let wasOn = !!cfg();
  addEventListener('storage', (e) => {
    if (e.key !== K.cfg || !!cfg() === wasOn) return;
    wasOn = !wasOn;
    if (wasOn) { setStatus('syncing'); schedule(500); } else { clearTimeout(timer); setStatus('off'); }
  });
  if (cfg()) { setStatus('syncing'); syncNow().catch(() => {}); }
}
