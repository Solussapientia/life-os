// Accounts: "Sign in with Google" so each person's data follows them to any device.
//
// How it fits together: Google confirms who the person is; the server looks up (or creates) that
// account's sync code and hands it back; the device then syncs with that code exactly as it would
// with a code typed by hand. Signing in on another device hands back the same code, so the same
// data appears there.
import { state, replaceState } from './store.js';
import { SERVER, GOOGLE_CLIENT_ID } from './config.js';
import { syncInfo, startSync, joinSync, stopSync, syncNow, codeExists, hasData } from './sync/sync.js';
import { cleanCode } from './sync/crypto.js';

const K = { account: 'lifeos:account', nonce: 'lifeos:auth-nonce' };
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

/** True once a Google client ID has been configured. */
export const googleReady = () => !!GOOGLE_CLIENT_ID;
/** { email, name, picture } while signed in, otherwise null. */
export const account = () => read(K.account);

const listeners = new Set();
export const onAccount = (fn) => listeners.add(fn);
const changed = () => { for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } } };

const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

/** Send the person to Google. They come back to this app with the answer in the address. */
export function signIn() {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(K.nonce, nonce); } catch {}
  // A full-page redirect (no pop-up) is the one way that also works inside an iPhone Home Screen app.
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, redirect_uri: appUrl(), response_type: 'id_token', scope: 'openid email profile', nonce, prompt: 'select_account',
  }));
}

/** If Google has just sent the person back, take its answer out of the address bar and return it. */
export function takeReply() {
  const h = location.hash.slice(1);
  if (h.startsWith('/') || !/(^|&)(id_token|error)=/.test(h)) return null;
  const q = new URLSearchParams(h);
  history.replaceState(null, '', location.pathname + location.search + '#/settings');
  return { token: q.get('id_token'), error: q.get('error') };
}

const SERVER_SAYS = {
  401: 'Google sign-in could not be confirmed. Please try again.',
  403: 'This Google account is not allowed to use this Life OS.',
  503: 'Google sign-in is not set up yet.',
  507: 'No more accounts can be created on this Life OS.',
};

/**
 * Finish a sign-in that takeReply() found.
 * `chooseMode()` is asked only when this device has data and the account does too; it resolves
 * to 'merge', 'replace' or null (cancel).
 */
export async function finishSignIn(reply, chooseMode) {
  if (reply.error || !reply.token) throw new Error(reply.error === 'access_denied' ? 'Sign-in was cancelled.' : 'Google did not complete the sign-in.');
  const nonce = localStorage.getItem(K.nonce);
  try { localStorage.removeItem(K.nonce); } catch {}
  if (!nonce) throw new Error('This sign-in was not started on this device. Please try again.');
  const now = syncInfo();
  let r;
  try {
    r = await fetch(`${SERVER}/v1/auth/google`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      // A device already syncing with a code brings that data into a brand-new account.
      body: JSON.stringify({ id_token: reply.token, nonce, adopt: now.on ? cleanCode(now.code) : undefined }),
    });
  } catch { throw new Error('Could not reach the Life OS server. Check your connection and try again.'); }
  if (!r.ok) throw new Error(SERVER_SAYS[r.status] || `The server answered with an error (${r.status}).`);
  const who = await r.json();

  await connect(who.code, chooseMode);
  try { localStorage.setItem(K.account, JSON.stringify({ email: who.email, name: who.name, picture: who.picture })); } catch {}
  changed();
  return account();
}

async function connect(code, chooseMode) {
  const now = syncInfo();
  if (now.on && cleanCode(now.code) === code) { syncNow().catch(() => {}); return; }
  if (now.on) await stopSync(); // was syncing under a different code: leave it, keep what is on this device
  if (!(await codeExists(code))) { await startSync(code); return; } // first device: what is here becomes the account's data
  const mode = hasData() ? await chooseMode() : 'replace';
  if (!mode) throw new Error('Sign-in cancelled. Nothing was changed.');
  await joinSync(code, mode);
}

/** Forget who is signed in on this device, leaving the data here untouched. */
export function forgetAccount() {
  try { localStorage.removeItem(K.account); } catch {}
  changed();
}

/**
 * Sign out: stop syncing and remove this device's copy (it stays in the account).
 * Rejects with code 'unsaved' if there are changes that could not be saved first; pass force to sign out anyway.
 */
export async function signOut({ force = false } = {}) {
  if (syncInfo().on) {
    try { await syncNow(); } catch { /* offline: handled below */ }
    if (syncInfo().pending && !force) throw Object.assign(new Error('Some changes have not been saved to your account yet.'), { code: 'unsaved' });
    await stopSync();
  }
  try { localStorage.removeItem(K.account); } catch {}
  const { theme, collapsed } = state.settings;
  replaceState({ onboarded: true, settings: { theme, collapsed } });
  changed();
}
