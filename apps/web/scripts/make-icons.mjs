// Generates the PNG app icons (192, 512, maskable 512) with no dependencies.
// Draws the same "stone table" mark as public/icons/icon.svg.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BG = hex('#14202a');
const TOP = hex('#e4d6bb');
const LEG = hex('#c9b796');
const ACCENT = hex('#2fbfa8');

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC = crcTable();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// signed-distance rounded rect test, coordinates in a 512 design space
const inRoundRect = (x, y, rx, ry, w, h, r) => {
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= rx && x <= rx + w && y >= ry && y <= ry + h;
};

function draw(size, { maskable }) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 3; // supersampling for smooth edges
  // maskable icons need the artwork inside the central 80% safe zone
  const scale = maskable ? 0.72 : 1;
  const offset = (512 - 512 * scale) / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let acc = [0, 0, 0, 0];
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const X = ((px + (sx + 0.5) / ss) / size) * 512;
          const Y = ((py + (sy + 0.5) / ss) / size) * 512;
          let col = null;
          const bgInside = maskable ? true : inRoundRect(X, Y, 0, 0, 512, 512, 112);
          if (bgInside) col = BG;
          const x = (X - offset) / scale;
          const y = (Y - offset) / scale;
          if (bgInside) {
            if (inRoundRect(x, y, 88, 168, 336, 64, 20)) col = TOP;
            else if (inRoundRect(x, y, 132, 232, 56, 148, 14) || inRoundRect(x, y, 324, 232, 56, 148, 14)) col = LEG;
            else if ((x - 256) ** 2 + (y - 124) ** 2 <= 26 * 26) col = ACCENT;
            else if (inRoundRect(x, y, 88, 392, 336, 18, 9)) col = ACCENT.map((c, i) => Math.round(c * 0.55 + BG[i] * 0.45));
          }
          if (col) acc = [acc[0] + col[0], acc[1] + col[1], acc[2] + col[2], acc[3] + 255];
        }
      }
      const n = ss * ss;
      const a = acc[3] / n;
      const i = (py * size + px) * 4;
      buf[i] = a ? Math.round((acc[0] / n) * (255 / a)) : 0;
      buf[i + 1] = a ? Math.round((acc[1] / n) * (255 / a)) : 0;
      buf[i + 2] = a ? Math.round((acc[2] / n) * (255 / a)) : 0;
      buf[i + 3] = Math.round(a);
    }
  }
  return png(size, buf);
}

const targets = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['maskable-512.png', 512, true],
];
for (const [name, size, maskable] of targets) {
  const file = join(outDir, name);
  if (existsSync(file) && !process.argv.includes('--force')) continue;
  writeFileSync(file, draw(size, { maskable }));
  console.log('icon:', name);
}
