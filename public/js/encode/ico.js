// ICO 编码：每个尺寸编码成 PNG，再拼 ICONDIR / ICONDIRENTRY

import { createCanvas, canvasToBlob } from '../util.js';

const MAX_ICO_SIZE = 256;

export function normalizeIcoSizes(sizes) {
  const list = Array.from(new Set((sizes || []).map((n) => Math.round(Number(n)) || 0)))
    .filter((n) => n >= 1 && n <= MAX_ICO_SIZE)
    .sort((a, b) => a - b);
  return list.length ? list : [16, 32, 48, 256];
}

export async function encodeIco(canvas, sizes, options) {
  const list = normalizeIcoSizes(sizes);
  const fit = options && options.fit === 'contain' ? 'contain' : 'cover';

  const images = [];
  for (const size of list) {
    const target = createCanvas(size, size);
    const ctx = target.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, size, size);
    // 图标是正方形：cover 铺满后居中裁切，contain 等比缩放后留白
    const scale = fit === 'cover'
      ? Math.max(size / canvas.width, size / canvas.height)
      : Math.min(size / canvas.width, size / canvas.height);
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    ctx.drawImage(canvas, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
    const blob = await canvasToBlob(target, 'image/png');
    images.push({ size, bytes: new Uint8Array(await blob.arrayBuffer()) });
  }

  const dirSize = 6 + images.length * 16;
  const total = dirSize + images.reduce((sum, img) => sum + img.bytes.length, 0);
  const buffer = new ArrayBuffer(total);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = icon
  view.setUint16(4, images.length, true);

  let offset = dirSize;
  let cursor = 6;
  for (const img of images) {
    bytes[cursor] = img.size >= MAX_ICO_SIZE ? 0 : img.size;
    bytes[cursor + 1] = img.size >= MAX_ICO_SIZE ? 0 : img.size;
    bytes[cursor + 2] = 0; // 调色板颜色数
    bytes[cursor + 3] = 0; // reserved
    view.setUint16(cursor + 4, 1, true); // color planes
    view.setUint16(cursor + 6, 32, true); // bits per pixel
    view.setUint32(cursor + 8, img.bytes.length, true);
    view.setUint32(cursor + 12, offset, true);
    bytes.set(img.bytes, offset);
    offset += img.bytes.length;
    cursor += 16;
  }

  return new Blob([buffer], { type: 'image/x-icon' });
}
