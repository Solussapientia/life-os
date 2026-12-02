// Tests for the Google sign-in check, using a key pair made here in place of Google's.
// node tools/test-auth.mjs
import assert from 'node:assert/strict';
const { verifyGoogleToken, AuthError } = await import('../sync-server/google.js');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; }
  catch (e) { failures.push(`${name}\n    ${String(e.stack || e.message).split('\n').slice(0, 5).join('\n    ')}`); }
}

const b64url = (data) => Buffer.from(typeof data === 'string' ? data : new Uint8Array(data)).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'key-1' };
const getKey = async (kid) => (kid === 'key-1' ? jwk : null);

const CLIENT = '1234-abc.apps.googleusercontent.com';
const NOW = 1_800_000_000_000;
const base = () => ({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1090001', email: 'alex@example.com', email_verified: true, name: 'Alex Example', picture: 'https://lh3.googleusercontent.com/a/x', nonce: 'n-123', iat: NOW / 1000 - 5, exp: NOW / 1000 + 3600 });
async function token(claims, { header = { alg: 'RS256', kid: 'key-1', typ: 'JWT' }, key = pair.privateKey } = {}) {
  const head = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head));
  return `${head}.${b64url(sig)}`;
}
const check = (t, extra = {}) => verifyGoogleToken(t, { clientId: CLIENT, getKey, nonce: 'n-123', now: NOW, ...extra });
const rejects = (promise, code) => assert.rejects(promise, (e) => e instanceof AuthError && e.code === code, `expected ${code}`);

await test('a genuine token is accepted and gives the account details', async () => {
  const who = await check(await token(base()));
  assert.deepEqual(who, { sub: '1090001', email: 'alex@example.com', name: 'Alex Example', picture: 'https://lh3.googleusercontent.com/a/x' });
  await check(await token({ ...base(), iss: 'accounts.google.com' }));
});
await test('a token signed by anyone else is refused', async () => {
  await rejects(check(await token(base(), { key: other.privateKey })), 'bad_signature');
  const good = await token(base());
  const [h, , s] = good.split('.');
  const forged = `${h}.${b64url(JSON.stringify({ ...base(), sub: 'someone-else' }))}.${s}`;
  await rejects(check(forged), 'bad_signature');
});
await test('tricks with the header are refused', async () => {
  const unsigned = `${b64url(JSON.stringify({ alg: 'none', kid: 'key-1' }))}.${b64url(JSON.stringify(base()))}.`;
  await rejects(check(unsigned), 'malformed');
  await rejects(check(await token(base(), { header: { alg: 'HS256', kid: 'key-1' } })), 'malformed');
  await rejects(check(await token(base(), { header: { alg: 'RS256' } })), 'malformed');
  await rejects(check(await token(base(), { header: { alg: 'RS256', kid: 'unknown' } })), 'unknown_key');
});
await test('a token for another app, another issuer, or another moment is refused', async () => {
  await rejects(check(await token({ ...base(), aud: 'other-app.apps.googleusercontent.com' })), 'wrong_audience');
  await rejects(check(await token(base()), { clientId: '' }), 'wrong_audience');
  await rejects(check(await token({ ...base(), iss: 'https://evil.example' })), 'wrong_issuer');
  await rejects(check(await token({ ...base(), exp: NOW / 1000 - 3600 })), 'expired');
  await rejects(check(await token({ ...base(), iat: NOW / 1000 + 3600 })), 'not_yet_valid');
  await check(await token({ ...base(), exp: NOW / 1000 - 20 })); // a little clock drift is tolerated
});
await test('the sign-in must have started on this device, with a confirmed email', async () => {
  await rejects(check(await token({ ...base(), nonce: 'someone-elses' })), 'wrong_nonce');
  await rejects(check(await token(base()), { nonce: '' }), 'wrong_nonce');
  const { nonce, ...withoutNonce } = base();
  await rejects(check(await token(withoutNonce)), 'wrong_nonce');
  await rejects(check(await token({ ...base(), email_verified: false })), 'unverified_email');
  const { sub, ...nobody } = base();
  await rejects(check(await token(nobody)), 'malformed');
});
await test('rubbish is refused cleanly', async () => {
  for (const junk of ['', 'abc', 'a.b.c', null, undefined, 42, {}, 'x'.repeat(5000)]) await rejects(check(junk), 'malformed');
});

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log('\n' + failures.map((f) => `FAIL ${f}`).join('\n\n')); process.exit(1); }
