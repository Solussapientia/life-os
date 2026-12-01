// Remote control: lets an AI agent anywhere send commands to this person's Life OS through
// their sync server. The agent gets one web address containing a secret key. Each device with
// sync on keeps a request open to the server; when a command arrives, one device carries it out
// with the normal agent engine and hands back the reply. The data itself never leaves the
// devices unencrypted; only the command text and its reply pass through the server.
import { state, update, on } from '../store.js';
import { run } from './engine.js';
import { SERVER, syncAuth, syncInfo, syncNow, onSync } from '../sync/sync.js';

const K = 'lifeos:remote'; // { key }: kept only on the device that made the address
const read = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch { return {}; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const listeners = new Set();
export const onRemote = (fn) => listeners.add(fn);
const changed = () => { for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } } };

/** { syncOn, on, key, url }. `key` and `url` are empty on devices that did not create the address. */
export function remoteInfo() {
  const syncOn = syncInfo().on;
  const on = syncOn && !!state.settings.remoteApi;
  const key = on ? read().key || '' : '';
  return { syncOn, on, key, url: key ? `${SERVER}/v1/agent/${key}/run` : '' };
}

function makeKey() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  while (out.length < 32) for (const b of crypto.getRandomValues(new Uint8Array(48))) if (b < 248 && out.length < 32) out += alphabet[b % 31];
  return out;
}
const sha256 = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Turn remote control on, or replace the address with a new one. Returns the new status. */
export async function enableRemote() {
  if (!syncInfo().on) throw new Error('Turn on sync first. Remote commands travel through it.');
  const key = makeKey();
  const body = JSON.stringify({ hash: await sha256(key) });
  const put = async () => { const a = await syncAuth(); return fetch(`${a.url}/agent`, { method: 'PUT', headers: { ...a.headers, 'Content-Type': 'application/json' }, body, cache: 'no-store' }); };
  let r;
  try {
    r = await put();
    if (r.status === 404) { await syncNow(); r = await put(); } // the synced copy had not been saved yet
  } catch { throw new Error('Could not reach the sync server. Check your connection and try again.'); }
  if (r.status !== 204) throw new Error(`The sync server answered with an error (${r.status}).`);
  try { localStorage.setItem(K, JSON.stringify({ key })); } catch {}
  update((s) => { s.settings.remoteApi = true; });
  listen();
  changed();
  return remoteInfo();
}

export async function disableRemote() {
  const a = await syncAuth();
  if (a) {
    let r;
    try { r = await fetch(`${a.url}/agent`, { method: 'DELETE', headers: a.headers, cache: 'no-store' }); }
    catch { throw new Error('Could not reach the sync server, so remote commands are still on.'); }
    if (r.status !== 204 && r.status !== 404) throw new Error(`The sync server answered with an error (${r.status}).`);
  }
  try { localStorage.removeItem(K); } catch {}
  update((s) => { s.settings.remoteApi = false; });
  changed();
}

/* ---------- listening for commands ---------- */
const wanted = () => syncInfo().on && !!state.settings.remoteApi;
let listening = false;

async function loop() {
  let fails = 0;
  while (wanted()) {
    try {
      const a = await syncAuth();
      if (!a) return;
      // The server holds this request open until a command arrives (or about 20 seconds pass),
      // so commands are heard at once, even while this tab is in the background.
      const r = await fetch(`${a.url}/inbox?wait=20`, { headers: a.headers, cache: 'no-store' });
      if (r.status === 200) {
        const commands = await r.json();
        const results = commands.map((c) => ({ id: c.id, result: JSON.stringify(run(c.input, { source: 'remote' })) }));
        await fetch(`${a.url}/inbox/results`, { method: 'POST', headers: { ...a.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(results), cache: 'no-store' });
        syncNow().catch(() => {}); // send the change on to the person's other devices straight away
      } else if (r.status !== 204) throw new Error(String(r.status));
      fails = 0;
    } catch {
      fails++;
      await sleep(Math.min(60000, 2000 * 2 ** Math.min(fails, 5)));
    }
  }
}

/** Start listening if remote control is on. Safe to call often. */
export function listen() {
  if (listening || !wanted()) return;
  listening = true;
  // With several tabs open in this browser, only one listens.
  const work = () => loop().finally(() => { listening = false; });
  if (navigator.locks) navigator.locks.request('lifeos-remote', work).catch(() => { listening = false; });
  else work();
}

/** Call once at start-up. */
export function initRemote() {
  on(listen); // another device may have turned remote control on; the setting arrives through sync
  onSync(() => {
    // Sync was turned off here: the address belongs to the synced copy, so forget it.
    if (!syncInfo().on && (state.settings.remoteApi || read().key)) {
      try { localStorage.removeItem(K); } catch {}
      update((s) => { s.settings.remoteApi = false; });
    }
    listen();
    changed();
  });
  listen();
}
