// PNG / JPG / WebP：直接交给浏览器 Canvas 编码

import { canvasToBlob, MIME_BY_FORMAT } from '../util.js';

export async function encodeWithCanvas(canvas, format, options = {}) {
  const type = MIME_BY_FORMAT[format];
  if (!type) {
    const err = new Error('unsupported format');
    err.code = 'encode';
    throw err;
  }
  const quality = options.lossless ? 1 : Math.min(100, Math.max(1, Number(options.quality) || 90)) / 100;
  let blob;
  try {
    blob = await canvasToBlob(canvas, type, quality);
  } catch {
    blob = null;
  }
  if (!blob || blob.type !== type) {
    const err = new Error('encode failed');
    err.code = 'encode';
    throw err;
  }
  return blob;
}
