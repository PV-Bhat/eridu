// Run from any directory with Node. Sample texel centres on a torus, without
// duplicating the first row/column at the repeat boundary.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const size = 256;
const wrap = (i, n) => ((i % n) + n) % n;
const mix = (a, b, t) => a + (b - a) * t;
const fade = t => t ** 3 * (t * (6 * t - 15) + 10);
function hash(x, y, seed) {
  let n = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495) ^ Math.imul(seed, 0x9e3779b9);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function perlin(u, v, nx, ny = nx) {
  const x = u * nx, y = v * ny, i = Math.floor(x), j = Math.floor(y);
  const a = x - i, b = y - j;
  const dot = (dx, dy) => {
    const angle = 2 * Math.PI * hash(wrap(i + dx, nx), wrap(j + dy, ny), nx + ny);
    return (a - dx) * Math.cos(angle) + (b - dy) * Math.sin(angle);
  };
  return mix(mix(dot(0, 0), dot(1, 0), fade(a)), mix(dot(0, 1), dot(1, 1), fade(a)), fade(b));
}

function worley(u, v, n) {
  const x = u * n, y = v * n;
  let d2 = Infinity, height = 0;
  for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
      const px = wrap(i, n), py = wrap(j, n);
      const dx = x - i - 0.1 - 0.8 * hash(px, py, n);
      const dy = y - j - 0.1 - 0.8 * hash(px, py, n + 1);
      const dist = dx * dx + dy * dy;
      if (dist < d2) {
        d2 = dist;
        height = hash(px, py, n + 2);
      }
    }
  }
  return { puff: Math.max(0, 1 - 1.48 * Math.sqrt(d2)), height };
}

function field(u, v) {
  const x = u + 0.032 * perlin(u, v, 7), y = v + 0.03 * perlin(v, u, 9);
  const cell = worley(x, y, 9);
  const coverage = 0.24 + 0.61 * cell.puff + 0.24 * worley(x, y, 21).puff
    + 0.44 * perlin(x, y, 4) + 0.14 * perlin(x, y, 15);
  const erosion = 0.5 + 0.66 * perlin(u, v, 41) + 0.39 * perlin(u, v, 93);
  const curl = v + 0.05 * perlin(u, v, 4, 6);
  const cirrus = 0.36 + 0.62 * perlin(u, curl, 5, 48) + 0.36 * perlin(u, curl, 12, 97)
    + 0.45 * perlin(u, v, 3, 8);
  return [coverage, erosion, cirrus, cell.height].map(c => Math.round(255 * Math.max(0, Math.min(1, c))));
}

// Place a break between banks over the initial low camera's solar sightlines.
// Shift the entire torus by whole texels so all layers and shadows stay locked.
const originX = 120, originY = 204;
const stride = size * 4 + 1;
const raw = Buffer.alloc(size * stride); // filter byte 0 per row
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    raw.set(field((x + originX + 0.5) / size, (y + originY + 0.5) / size), y * stride + 1 + x * 4);
  }
}

function chunk(name, data) {
  const buf = Buffer.alloc(data.length + 12);
  buf.writeUInt32BE(data.length);
  buf.write(name, 4);
  data.copy(buf, 8);
  let crc = -1;
  for (const byte of buf.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  buf.writeUInt32BE(~crc >>> 0, buf.length - 4);
  return buf;
}

const header = Buffer.alloc(13);
header.writeUInt32BE(size);
header.writeUInt32BE(size, 4);
header.set([8, 6], 8); // RGBA8, linear data without colour profile
const png = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
]);
const dir = new URL("../public/sky/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("cloud-field.png", dir), png);
console.log("Wrote public/sky/cloud-field.png", size, "x", size, "RGBA", png.length, "bytes");
