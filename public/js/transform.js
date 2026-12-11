// 尺寸计算与画布合成

import { createCanvas } from './util.js';

const MAX_EDGE = 16384;
const MAX_PIXELS = 16384 * 8192;

function tooLarge(width, height) {
  const err = new Error('tooLarge');
  err.code = 'tooLarge';
  err.width = width;
  err.height = height;
  return err;
}

export function computeTargetSize(width, height, opts = {}) {
  const srcW = Math.max(1, Math.round(width));
  const srcH = Math.max(1, Math.round(height));
  let w = srcW;
  let h = srcH;

  const mode = opts.resizeMode || 'original';
  if (mode === 'maxEdge') {
    const edge = Math.max(1, Math.round(Number(opts.maxEdge) || 0));
    if (edge && Math.max(srcW, srcH) > edge) {
      const scale = edge / Math.max(srcW, srcH);
      w = Math.max(1, Math.round(srcW * scale));
      h = Math.max(1, Math.round(srcH * scale));
    }
  } else if (mode === 'percent') {
    const scale = Math.min(800, Math.max(1, Number(opts.percent) || 100)) / 100;
    w = Math.max(1, Math.round(srcW * scale));
    h = Math.max(1, Math.round(srcH * scale));
  } else if (mode === 'custom') {
    const targetW = Math.max(1, Math.round(Number(opts.width) || srcW));
    const targetH = Math.max(1, Math.round(Number(opts.height) || srcH));
    if (opts.lockRatio) {
      const scale = Math.min(targetW / srcW, targetH / srcH);
      w = Math.max(1, Math.round(srcW * scale));
      h = Math.max(1, Math.round(srcH * scale));
    } else {
      w = targetW;
      h = targetH;
    }
  }

  if (w > MAX_EDGE || h > MAX_EDGE || w * h > MAX_PIXELS) throw tooLarge(w, h);
  return { width: w, height: h };
}

function sourceToCanvas(source) {
  const canvas = createCanvas(source.width, source.height);
  const ctx = canvas.getContext('2d');
  if (source.bitmap) {
    ctx.drawImage(source.bitmap, 0, 0);
  } else {
    const imageData = new ImageData(source.data, source.width, source.height);
    ctx.putImageData(imageData, 0, 0);
  }
  return canvas;
}

// background 为 null 时保留透明；否则先铺底色再画图，alpha 直接合成掉
export function drawToCanvas(source, target, options = {}) {
  const { width, height } = target;
  const from = sourceToCanvas(source);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (options.background) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(from, 0, 0, width, height);
  return canvas;
}
