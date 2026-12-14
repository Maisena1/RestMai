#!/usr/bin/env node
/**
 * Genera los íconos PNG de la PWA sin dependencias externas.
 * Uso: npm run icons
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const outDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'apps',
  'web',
  'public',
  'icons',
);
mkdirSync(outDir, { recursive: true });

const BG = [28, 25, 23, 255];
const ACCENT = [224, 82, 43, 255];
const CREAM = [245, 239, 228, 255];

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0; // filtro none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInCircle(x, y, cx, cy, r) {
  return (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function paint(canvas, size, x, y, color) {
  const index = (y * size + x) * 4;
  canvas[index] = color[0];
  canvas[index + 1] = color[1];
  canvas[index + 2] = color[2];
  canvas[index + 3] = color[3];
}

function drawIcon(size) {
  const scale = 4;
  const big = size * scale;
  const canvas = Buffer.alloc(big * big * 4);

  const center = big / 2;
  const plateRadius = big * 0.355;
  const plateInner = big * 0.285;
  const stroke = big * 0.052;

  const mPoints = [
    [0.335, 0.66],
    [0.335, 0.335],
    [0.5, 0.5],
    [0.665, 0.335],
    [0.665, 0.66],
  ].map(([x, y]) => [x * big, y * big]);

  for (let y = 0; y < big; y += 1) {
    for (let x = 0; x < big; x += 1) {
      let color = BG;
      if (pointInCircle(x, y, center, center, plateRadius)) color = ACCENT;
      if (pointInCircle(x, y, center, center, plateInner)) color = BG;

      let onM = false;
      for (let i = 0; i < mPoints.length - 1; i += 1) {
        const [ax, ay] = mPoints[i];
        const [bx, by] = mPoints[i + 1];
        if (distanceToSegment(x, y, ax, ay, bx, by) <= stroke / 2) {
          onM = true;
          break;
        }
      }
      if (onM) color = CREAM;
      paint(canvas, big, x, y, color);
    }
  }

  // Downsample (box filter) para bordes suaves.
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          const index = ((y * scale + sy) * big + (x * scale + sx)) * 4;
          r += canvas[index];
          g += canvas[index + 1];
          b += canvas[index + 2];
          a += canvas[index + 3];
        }
      }
      const count = scale * scale;
      const index = (y * size + x) * 4;
      out[index] = Math.round(r / count);
      out[index + 1] = Math.round(g / count);
      out[index + 2] = Math.round(b / count);
      out[index + 3] = Math.round(a / count);
    }
  }

  return encodePng(size, size, out);
}

for (const size of [192, 512]) {
  const file = path.join(outDir, `icon-${size}.png`);
  writeFileSync(file, drawIcon(size));
  console.log(`[icons] ${file}`);
}
