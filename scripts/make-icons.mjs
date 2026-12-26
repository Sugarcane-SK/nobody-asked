// Draws the extension icon, the "n." mark: a dark rounded square, a white lowercase n, and a coral
// full stop (the conversation is over). Writes PNGs at the sizes Chrome wants. No image libraries:
// shapes are rasterised here with 4x supersampling for smooth edges, then encoded with Node's
// built-in zlib. Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const TILE = [0x0b, 0x0b, 0x10];
const WHITE = [0xff, 0xff, 0xff];
const CORAL = [0xff, 0x4d, 0x5e];
const SIZES = [16, 32, 48, 128];
const SUPERSAMPLE = 4;

// The mark is designed on a 64 x 64 grid.
const cubic = (p0, p1, p2, p3, n = 14) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return [
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ];
  });

// the stem, then the arch (two curves and a line down), as polylines in 64-grid units
const STEM = [[17, 20], [17, 46]];
const ARCH = [
  ...cubic([17, 30], [17, 24], [22, 21], [28, 21]),
  ...cubic([28, 21], [35, 21], [39, 25], [39, 32]).slice(1),
  [39, 46],
];
const DOT = { x: 50, y: 43.5, r: 5 };

/** Distance from point (px,py) to the segment (ax,ay)-(bx,by). */
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
const distToPolyline = (px, py, pts) => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    best = Math.min(best, distToSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  }
  return best;
};

/** Inside a rounded square of side 64 with corner radius r? */
function insideRoundedSquare(x, y, r) {
  const cx = Math.min(Math.max(x, r), 64 - r);
  const cy = Math.min(Math.max(y, r), 64 - r);
  return Math.hypot(x - cx, y - cy) <= r;
}

/** Colour of one sample point on the 64-grid, or null outside the tile. */
function sample(x, y, strokeHalf, dotScale) {
  if (!insideRoundedSquare(x, y, 14)) return null;
  if (Math.hypot(x - DOT.x, y - DOT.y) <= DOT.r * dotScale) return CORAL;
  if (distToPolyline(x, y, STEM) <= strokeHalf || distToPolyline(x, y, ARCH) <= strokeHalf) return WHITE;
  return TILE;
}

function render(size) {
  // thicker strokes and a bigger full stop on tiny sizes so the mark stays readable
  const strokeHalf = size <= 16 ? 4.6 : size <= 32 ? 3.9 : 3.25;
  const dotScale = size <= 16 ? 1.3 : size <= 32 ? 1.15 : 1;
  const pixels = Buffer.alloc(size * size * 4);
  // the stores want clear space round the big one: 96 of picture in 128 (developer.chrome.com/docs/webstore/images)
  const edge = size === 128 ? 16 : 0;
  const side = size - 2 * edge;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let covered = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = ((px - edge + (sx + 0.5) / SUPERSAMPLE) / side) * 64;
          const y = ((py - edge + (sy + 0.5) / SUPERSAMPLE) / side) * 64;
          const c = sample(x, y, strokeHalf, dotScale);
          if (c === null) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          covered++;
        }
      }
      const total = SUPERSAMPLE * SUPERSAMPLE;
      const i = (py * size + px) * 4;
      if (covered > 0) {
        pixels[i] = Math.round(r / covered);
        pixels[i + 1] = Math.round(g / covered);
        pixels[i + 2] = Math.round(b / covered);
      }
      pixels[i + 3] = Math.round((covered / total) * 255);
    }
  }
  return pixels;
}

// ---- minimal PNG encoder ----
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('assets/icons', { recursive: true });
for (const size of SIZES) {
  const file = `assets/icons/icon-${size}.png`;
  writeFileSync(file, encodePng(size, render(size)));
  console.log(`wrote ${file}`);
}
