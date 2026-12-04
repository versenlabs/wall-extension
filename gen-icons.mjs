// Renders extension icons: the dark void with a faint glowing point at center.
// Same aesthetic/algorithm as stare/gen-icons.mjs, sized for MV3 manifest icons.
// Pure Node — encodes PNG by hand (no deps). Run: node gen-icons.mjs
import zlib from 'node:zlib';
import fs from 'node:fs';

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0, 0);
  return Buffer.concat([len, t, data, crc]);
}

function makePNG(size, path) {
  const w = size, h = size;
  const raw = Buffer.alloc(h * (1 + w * 4));
  const cx = (w - 1) / 2, cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) / (size * 0.5);
      let r = 10, g = 10, b = 12;
      const core = Math.max(0, 1 - dist * 3.6);
      const gg = Math.pow(core, 1.6);
      r += gg * (236 - 10);
      g += gg * (231 - 10);
      b += gg * (240 - 12);
      const ringD = Math.abs(dist - 0.62);
      const ring = Math.max(0, 1 - ringD * 16) * 0.10;
      r += ring * 120; g += ring * 110; b += ring * 150;
      const off = y * (1 + w * 4) + 1 + x * 4;
      raw[off]     = Math.min(255, Math.round(r));
      raw[off + 1] = Math.min(255, Math.round(g));
      raw[off + 2] = Math.min(255, Math.round(b));
      raw[off + 3] = 255;
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(path, png);
  console.log('wrote', path, png.length, 'bytes');
}

for (const size of [16, 32, 48, 128]) {
  makePNG(size, `icons/icon-${size}.png`);
}
