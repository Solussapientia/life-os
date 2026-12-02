// Checks a "Sign in with Google" ID token: that Google really issued it, for this app, just now.
// Written without Worker-only APIs so the same code is tested under Node.

export class AuthError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const bytes = (b64url) => {
  const s = atob(b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '='));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const json = (b64url) => JSON.parse(new TextDecoder().decode(bytes(b64url)));

/**
 * Verify an ID token. `getKey(kid)` returns Google's public key (a JWK) with that id, or null.
 * Returns { sub, email, name, picture }. Throws AuthError when anything is off.
 */
export async function verifyGoogleToken(token, { clientId, getKey, nonce, now = Date.now() }) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) throw new AuthError('malformed', 'That is not a sign-in token.');
  let header, claims, signature;
  try { header = json(parts[0]); claims = json(parts[1]); signature = bytes(parts[2]); }
  catch { throw new AuthError('malformed', 'That is not a sign-in token.'); }
  // Only the algorithm Google uses; never "none" or a symmetric one.
  if (header.alg !== 'RS256' || !header.kid) throw new AuthError('malformed', 'Unsupported sign-in token.');
  const jwk = await getKey(header.kid);
  if (!jwk || jwk.kty !== 'RSA') throw new AuthError('unknown_key', 'The sign-in token was signed with an unknown key.');
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signed))) throw new AuthError('bad_signature', 'The sign-in token is not genuine.');

  if (!ISSUERS.includes(claims.iss)) throw new AuthError('wrong_issuer', 'The sign-in token did not come from Google.');
  if (!clientId || claims.aud !== clientId) throw new AuthError('wrong_audience', 'The sign-in token was made for a different app.');
  if (!(Number(claims.exp) * 1000 > now - 60_000)) throw new AuthError('expired', 'The sign-in has expired. Try again.');
  if (Number(claims.iat) * 1000 > now + 5 * 60_000) throw new AuthError('not_yet_valid', 'The sign-in token is dated in the future.');
  if (nonce !== undefined && claims.nonce !== nonce) throw new AuthError('wrong_nonce', 'The sign-in did not start on this device. Try again.');
  if (!claims.sub) throw new AuthError('malformed', 'The sign-in token names nobody.');
  if (claims.email && claims.email_verified === false) throw new AuthError('unverified_email', 'That Google account has not confirmed its email address.');
  return { sub: String(claims.sub), email: String(claims.email || ''), name: String(claims.name || ''), picture: String(claims.picture || '') };
}

// Google's public keys change every few days; keep them for an hour, and look again for an unknown id.
let cache = { at: 0, keys: [] };
export async function googleKey(kid) {
  if (Date.now() - cache.at > 3600_000 || !cache.keys.some((k) => k.kid === kid)) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    if (r.ok) cache = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  return cache.keys.find((k) => k.kid === kid) || null;
}
