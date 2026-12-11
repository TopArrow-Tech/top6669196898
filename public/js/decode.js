// 图片解码：普通格式交给浏览器，TIFF 走自写解码器

import { decodeTiff } from './decode-tiff.js';
import { extOf } from './util.js';

function fail(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

export async function decodeImage(file) {
  const ext = extOf(file.name);
  if (ext === 'heic' || ext === 'heif') throw fail('heic');

  if (ext === 'tif' || ext === 'tiff') {
    const buffer = await file.arrayBuffer();
    const decoded = await decodeTiff(buffer);
    return { bitmap: null, width: decoded.width, height: decoded.height, data: decoded.data };
  }

  try {
    const bitmap = await createImageBitmap(file);
    return { bitmap, width: bitmap.width, height: bitmap.height, data: null };
  } catch {
    // 扩展名不可信时再按 TIFF 试一次
    try {
      const buffer = await file.arrayBuffer();
      const decoded = await decodeTiff(buffer);
      return { bitmap: null, width: decoded.width, height: decoded.height, data: decoded.data };
    } catch {
      throw fail('decode');
    }
  }
}
