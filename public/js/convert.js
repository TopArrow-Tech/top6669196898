// 转换流水线：解码 → 缩放/合成 → 编码 → 交付

import { decodeImage } from './decode.js';
import { computeTargetSize, drawToCanvas } from './transform.js';
import { encodeWithCanvas } from './encode/canvas.js';
import { encodeBmp } from './encode/bmp.js';
import { encodeGif } from './encode/gif.js';
import { encodeIco, normalizeIcoSizes } from './encode/ico.js';
import { encodeTiff } from './encode/tiff.js';
import { FORMATS_WITH_ALPHA, FORMATS_WITH_QUALITY, readImageData } from './util.js';

async function encodeByTarget(canvas, format, startQuality, limit) {
  const encode = (quality) => encodeWithCanvas(canvas, format, { quality });

  const lowest = await encode(1);
  if (lowest.size > limit) return { blob: lowest, unreachable: true };

  const top = await encode(Math.min(100, Math.max(2, startQuality)));
  if (top.size <= limit) return { blob: top, unreachable: false };

  let best = lowest;
  let low = 1;
  let high = Math.min(100, Math.max(2, startQuality));
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = await encode(mid);
    if (candidate.size <= limit) {
      best = candidate;
      low = mid;
    } else {
      high = mid;
    }
  }
  return { blob: best, unreachable: false };
}

export async function convertFile(file, options) {
  const format = options.format;
  const decoded = await decodeImage(file);

  try {
    const target = format === 'ico'
      // 图标尺寸由 ICO 条目的 px 决定，先按用户尺寸缩一遍只会掉细节
      ? { width: decoded.width, height: decoded.height }
      : computeTargetSize(decoded.width, decoded.height, options);
    let background = options.background || null;
    if (!FORMATS_WITH_ALPHA.has(format) && !background) background = '#ffffff';

    const canvas = drawToCanvas(decoded, target, { background });
    const size = { width: canvas.width, height: canvas.height };

    if (format === 'png' || format === 'jpg' || format === 'webp') {
      const lossless = format === 'webp' && !!options.lossless;
      const limit = options.targetBytes && FORMATS_WITH_QUALITY.has(format) && !lossless ? options.targetBytes : 0;
      if (limit) {
        const found = await encodeByTarget(canvas, format, options.quality, limit);
        return { blob: found.blob, ...size, format, unreachable: found.unreachable };
      }
      const blob = await encodeWithCanvas(canvas, format, { quality: options.quality, lossless });
      return { blob, ...size, format, unreachable: false };
    }

    if (format === 'bmp') {
      return { blob: encodeBmp(readImageData(canvas)), ...size, format, unreachable: false };
    }
    if (format === 'gif') {
      return { blob: encodeGif(readImageData(canvas)), ...size, format, unreachable: false };
    }
    if (format === 'ico') {
      const sizes = normalizeIcoSizes(options.icoSizes);
      const blob = await encodeIco(canvas, sizes, { fit: options.icoFit });
      const maxIcon = sizes[sizes.length - 1];
      const sourceEdge = Math.max(decoded.width, decoded.height);
      return {
        blob, ...size, format, unreachable: false,
        dimsLabel: sizes.join('/'),
        cappedTo: sourceEdge > maxIcon ? maxIcon : 0
      };
    }
    if (format === 'tiff') {
      const blob = await encodeTiff(readImageData(canvas), { compress: options.tiffCompress !== 'none' });
      return { blob, ...size, format, unreachable: false };
    }

    const err = new Error('unsupported format');
    err.code = 'encode';
    throw err;
  } finally {
    if (decoded.bitmap && typeof decoded.bitmap.close === 'function') decoded.bitmap.close();
  }
}
