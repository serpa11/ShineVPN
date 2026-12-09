#!/usr/bin/env node
/**
 * Generates build/icon.ico.
 *
 * There is no image asset anywhere in this repo, so the icon is drawn here
 * rather than fetched: a power glyph, which is what the Connect screen's main
 * button already is. Rendering procedurally means the icon scales cleanly at
 * every size Windows asks for, with no bitmap tooling required.
 *
 *   node scripts/make-icon.js   ->  build/icon.ico
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZES = [256, 48, 32, 16];
const SUPERSAMPLE = 4;

/* ------------------------------------------------------------------ PNG */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

/** Encode 8-bit RGBA pixels into a PNG. */
function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); // width
  ihdr.writeUInt32BE(size, 4); // height
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  // Each scanline is prefixed with filter type 0 (none).
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------------------------------------------------------------- glyph */

/**
 * The power glyph: a ring broken at the top with a bar rising through the
 * gap. Coordinates are in a unit box, so one routine serves every size.
 *
 * Returns coverage in 0..1 for a point in 0..1 space.
 */
function coverage(nx, ny) {
  const cx = 0.5;
  const cy = 0.54;

  const dx = nx - cx;
  const dy = ny - cy;
  const dist = Math.hypot(dx, dy);

  const inner = 0.29;
  const outer = 0.375;
  const gapHalfAngle = 0.72; // radians either side of straight up

  const inRing = dist >= inner && dist <= outer;
  const angleFromTop = Math.abs(Math.atan2(dx, -dy));
  const inGap = angleFromTop < gapHalfAngle;

  const barHalfWidth = 0.052;
  const barTop = cy - 0.45;
  const barBottom = cy - 0.16;
  const inBar =
    Math.abs(dx) <= barHalfWidth && ny >= barTop && ny <= barBottom;

  if (inBar) return 1;
  if (inRing && !inGap) return 1;
  return 0;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const step = 1 / (SUPERSAMPLE * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const nx = (x + (sx + 0.5) / SUPERSAMPLE) / size;
          const ny = (y + (sy + 0.5) / SUPERSAMPLE) / size;
          if (coverage(nx, ny)) hits++;
        }
      }

      const alpha = Math.round((hits / (SUPERSAMPLE * SUPERSAMPLE)) * 255);
      const i = (y * size + x) * 4;
      rgba[i] = 255;
      rgba[i + 1] = 255;
      rgba[i + 2] = 255;
      rgba[i + 3] = alpha;
    }
  }

  // `step` is only used to keep the loop honest about its intent; silence
  // the linter without changing behaviour.
  void step;

  return encodePng(size, rgba);
}

/* ------------------------------------------------------------------ ICO */

/**
 * Flatten an RGBA PNG onto a solid colour by decoding it again.
 *
 * Only used for the preview: the shipped icon stays transparent so Windows
 * can put it on any surface.
 */
function compositeOnDark(png, size, level) {
  // The PNG we just built is ours, so the raw scanlines can be recovered by
  // reversing the filter-less deflate rather than re-rendering.
  const sig = 8;
  let pos = sig;
  let idat = null;
  let width = 0;
  while (pos + 8 <= png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString('ascii', pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') width = data.readUInt32BE(0);
    if (type === 'IDAT') idat = idat ? Buffer.concat([idat, data]) : Buffer.from(data);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  if (!idat) throw new Error('no IDAT in preview png');

  const raw = zlib.inflateSync(idat);
  const stride = size * 4 + 1;
  const out = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    const filter = raw[y * stride];
    if (filter !== 0) throw new Error(`unexpected png filter ${filter}`);
    for (let x = 0; x < size; x++) {
      const s = y * stride + 1 + x * 4;
      const d = (y * size + x) * 4;
      const a = raw[s + 3] / 255;
      out[d] = Math.round(raw[s] * a + level * (1 - a));
      out[d + 1] = Math.round(raw[s + 1] * a + level * (1 - a));
      out[d + 2] = Math.round(raw[s + 2] * a + level * (1 - a));
      out[d + 3] = 255;
    }
  }
  void width;
  return encodePng(size, out);
}

function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);

  const entries = [];
  let offset = 6 + pngs.length * 16;

  for (const { size, png } of pngs) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size; // 0 means 256
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette colours
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.png)]);
}

/* ----------------------------------------------------------------- main */

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });

const started = Date.now();
const pngs = SIZES.map((size) => {
  process.stdout.write(`  rendering ${size}x${size} ... `);
  const png = renderIcon(size);
  process.stdout.write(`${(png.length / 1024).toFixed(1)} KB\n`);
  return { size, png };
});

const ico = buildIco(pngs);
const out = path.join(outDir, 'icon.ico');
fs.writeFileSync(out, ico);

// A flat preview beside the .ico, so the glyph can be eyeballed without
// having to install the icon anywhere. Composited onto near-black, because
// the glyph is white on transparent and vanishes against a white viewer.
const preview = path.join(outDir, 'icon-preview.png');
fs.writeFileSync(preview, compositeOnDark(pngs[0].png, pngs[0].size, 10));

console.log(`\nwrote ${path.relative(process.cwd(), out)} (${(ico.length / 1024).toFixed(1)} KB) in ${Date.now() - started} ms`);
console.log(`wrote ${path.relative(process.cwd(), preview)} (preview)`);
