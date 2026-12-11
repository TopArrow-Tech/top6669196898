// 公共工具：格式表、字节格式化、Canvas 帮助函数

export const FORMATS = ['png', 'jpg', 'webp', 'bmp', 'gif', 'ico', 'tiff'];

export const EXT_BY_FORMAT = {
  png: 'png',
  jpg: 'jpg',
  webp: 'webp',
  bmp: 'bmp',
  gif: 'gif',
  ico: 'ico',
  tiff: 'tiff'
};

export const MIME_BY_FORMAT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  tiff: 'image/tiff'
};

// 带透明通道的输出格式；其余格式需要先合成底色
export const FORMATS_WITH_ALPHA = new Set(['png', 'webp', 'gif', 'ico', 'tiff']);

// 支持质量参数的格式
export const FORMATS_WITH_QUALITY = new Set(['jpg', 'webp']);

const INPUT_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'jpe', 'jfif', 'webp', 'gif', 'bmp', 'dib',
  'ico', 'cur', 'avif', 'tif', 'tiff', 'heic', 'heif'
]);

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return n + ' B';
  const kb = n / 1024;
  if (kb < 1024) return (kb < 10 ? kb.toFixed(1) : Math.round(kb)) + ' KB';
  const mb = kb / 1024;
  return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' MB';
}

export function extOf(name) {
  const idx = String(name || '').lastIndexOf('.');
  if (idx < 0) return '';
  return String(name).slice(idx + 1).toLowerCase();
}

export function baseName(name) {
  const str = String(name || '');
  const idx = str.lastIndexOf('.');
  return idx <= 0 ? str : str.slice(0, idx);
}

export function isSupportedInput(name) {
  return INPUT_EXTS.has(extOf(name));
}

let seq = 0;
export function uid() {
  seq += 1;
  return 'f' + seq.toString(36) + Math.random().toString(36).slice(2, 6);
}

export function createCanvas(width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

export function canvasToBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type, quality });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode failed'))), type, quality);
  });
}

export function readImageData(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// 同名文件自动加 (1)(2)
export function uniqueName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const base = baseName(name);
  const ext = extOf(name);
  let i = 1;
  let next = name;
  do {
    next = `${base} (${i})${ext ? '.' + ext : ''}`;
    i += 1;
  } while (used.has(next) && i < 5000);
  used.add(next);
  return next;
}

export function percentText(from, to) {
  if (!from || !to) return '';
  const diff = (from - to) / from;
  const pct = Math.abs(diff * 100);
  return pct < 0.5 ? '0%' : pct.toFixed(pct < 10 ? 1 : 0) + '%';
}

export function debounce(fn, ms) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
