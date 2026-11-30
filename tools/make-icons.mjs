// Generates the Life OS app icons and iOS launch screens as PNGs.
// No dependencies: the mark is drawn from line segments with a distance field.
// Run: node tools/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// The mark, on a 100 x 100 grid: a four-point star with a needle through it.
const STAR = [[50, 17], [63.5, 36.5], [88, 50], [63.5, 63.5], [50, 83], [36.5, 63.5], [12, 50], [36.5, 36.5]];
const SEGS = STAR.map((p, i) => [p, STAR[(i + 1) % STAR.length]]);
SEGS.push([[50, 5], [50, 95]], [[12, 50], [88, 50]]);
const STROKE = 4.2;

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const INK = hex('#0A100F');
const INK_HI = hex('#14221F');
const INK_LO = hex('#050908');
const MINT_HI = hex('#8AF7E6');
const MINT_LO = hex('#2CCDB9');
const MINT = hex('#3DDBC8');

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToMark(x, y) {
  let best = Infinity;
  for (const [[ax, ay], [bx, by]] of SEGS) {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
    if (d < best) best = d;
  }
  return best;
}

/** bg: null for flat ink, or 'icon' for the gradient + glow used on app icons. */
function draw(w, h, { size, bg }) {
  const buf = Buffer.alloc(w * h * 3);
  if (bg === 'icon') {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = x / w, v = y / h;
        let c = mix(INK_HI, INK_LO, Math.min(1, u * 0.35 + v * 0.75));
        const g = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.46) / 0.62);
        c = mix(c, MINT, g * g * 0.17);
        const n = ((x * 12.9898 + y * 78.233) % 1) - 0.5; // light dither against banding
        const i = (y * w + x) * 3;
        buf[i] = c[0] + n; buf[i + 1] = c[1] + n; buf[i + 2] = c[2] + n;
      }
    }
  } else {
    for (let i = 0; i < buf.length; i += 3) { buf[i] = INK[0]; buf[i + 1] = INK[1]; buf[i + 2] = INK[2]; }
  }
  const s = size / 100;
  const x0 = (w - size) / 2, y0 = (h - size) / 2;
  const hw = (STROKE * s) / 2;
  const pad = Math.ceil(hw + 2);
  for (let y = Math.max(0, Math.floor(y0 - pad)); y < Math.min(h, Math.ceil(y0 + size + pad)); y++) {
    for (let x = Math.max(0, Math.floor(x0 - pad)); x < Math.min(w, Math.ceil(x0 + size + pad)); x++) {
      const ux = (x + 0.5 - x0) / s, uy = (y + 0.5 - y0) / s;
      const a = Math.max(0, Math.min(1, hw - distToMark(ux, uy) * s + 0.5));
      if (!a) continue;
      const c = mix(MINT_HI, MINT_LO, Math.max(0, Math.min(1, (uy - 5) / 90)));
      const i = (y * w + x) * 3;
      buf[i] = lerp(buf[i], c[0], a); buf[i + 1] = lerp(buf[i + 1], c[1], a); buf[i + 2] = lerp(buf[i + 2], c[2], a);
    }
  }
  return png(w, h, buf);
}

const out = (rel, data) => {
  const p = join(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, data);
  console.log(rel, (data.length / 1024).toFixed(1) + ' KB');
};

out('icons/apple-touch-icon.png', draw(180, 180, { size: 180 * 0.68, bg: 'icon' }));
out('icons/icon-192.png', draw(192, 192, { size: 192 * 0.68, bg: 'icon' }));
out('icons/icon-512.png', draw(512, 512, { size: 512 * 0.68, bg: 'icon' }));
out('icons/icon-1024.png', draw(1024, 1024, { size: 1024 * 0.68, bg: 'icon' }));
out('icons/icon-maskable-512.png', draw(512, 512, { size: 512 * 0.54, bg: 'icon' }));

// iPhone launch screens (portrait): [css width, css height, pixel ratio].
// The mark is 104pt, matching the in-app boot overlay so launch is seamless.
export const SPLASH = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [414, 736, 3], [375, 667, 2],
];
for (const [w, h, r] of SPLASH) out(`splash/${w * r}x${h * r}.png`, draw(w * r, h * r, { size: 104 * r }));
