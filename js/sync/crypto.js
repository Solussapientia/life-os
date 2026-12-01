// Sync codes and encryption. Everything is derived from the sync code, in the browser:
// where the data is stored, the password for that storage, and the key that scrambles it.
// The server only ever receives scrambled text, so it cannot read anything.

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes (i, l, o, 0, 1)
const CODE_LENGTH = 20;
const utf8 = new TextEncoder();
const SALT = utf8.encode('life-os-sync-v1');

/** A new random sync code, about 99 bits of randomness. */
export function newCode() {
  let out = '';
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && out.length < CODE_LENGTH) out += ALPHABET[b % 31]; // 248 = 8 * 31, so no value is favoured
    }
  }
  return out;
}
export const cleanCode = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const validCode = (text) => { const c = cleanCode(text); return c.length === CODE_LENGTH && [...c].every((ch) => ALPHABET.includes(ch)); };
/** abcde-fghjk-mnpqr-stuvw */
export const formatCode = (text) => cleanCode(text).replace(/(.{5})(?=.)/g, '$1-');

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function deriveKeys(code) {
  const base = await crypto.subtle.importKey('raw', utf8.encode(cleanCode(code)), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: SALT, info: utf8.encode(info) });
  const [id, token, key] = await Promise.all([
    crypto.subtle.deriveBits(params('document id'), base, 128),
    crypto.subtle.deriveBits(params('access token'), base, 256),
    crypto.subtle.deriveKey(params('encryption key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  ]);
  return { id: hex(id), token: hex(token), key };
}

const canZip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Object -> compressed, encrypted, base64 text. Layout: 1 format byte, 12 byte nonce, ciphertext. */
export async function seal(key, value) {
  let plain = utf8.encode(JSON.stringify(value));
  const format = canZip ? 1 : 0;
  if (format) plain = await pipe(plain, new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(13 + cipher.length);
  out[0] = format;
  out.set(iv, 1);
  out.set(cipher, 13);
  return toBase64(out);
}

/** The reverse of seal. Throws if the text was not made with this key. */
export async function open(key, text) {
  const bytes = fromBase64(text.trim());
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 13) }, key, bytes.subarray(13))); }
  catch { throw new Error('The synced data could not be unlocked with this code.'); }
  if (bytes[0] === 1) {
    if (!canZip) throw new Error('This browser is too old to read the synced data. Update it and try again.');
    plain = await pipe(plain, new DecompressionStream('gzip'));
  }
  return JSON.parse(new TextDecoder().decode(plain));
}
