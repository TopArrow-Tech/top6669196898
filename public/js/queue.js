// 导入：读取尺寸、生成缩略图、做初步校验（不保留大图，省内存）

import { extOf, isSupportedInput, uid } from './util.js';
import { decodeImage } from './decode.js';

const THUMB = 96;

function thumbOf(source) {
  const scale = Math.min(THUMB / source.width, THUMB / source.height, 1);
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = THUMB;
  canvas.height = THUMB;
  const ctx = canvas.getContext('2d');

  let drawable = source.bitmap;
  if (!drawable) {
    const temp = document.createElement('canvas');
    temp.width = source.width;
    temp.height = source.height;
    temp.getContext('2d').putImageData(new ImageData(source.data, source.width, source.height), 0, 0);
    drawable = temp;
  }
  ctx.drawImage(drawable, Math.round((THUMB - w) / 2), Math.round((THUMB - h) / 2), w, h);
  return canvas.toDataURL('image/png');
}

export async function inspectFile(file, limits) {
  const item = {
    id: uid(),
    file,
    name: file.name || 'image',
    ext: extOf(file.name),
    size: file.size || 0,
    width: 0,
    height: 0,
    thumb: '',
    status: 'ready',
    error: null,
    result: null
  };

  if (file.size > limits.maxFileBytes) {
    item.status = 'error';
    item.error = 'fileTooBig';
    return item;
  }
  if (!isSupportedInput(file.name)) {
    item.status = 'error';
    item.error = 'unsupportedType';
    return item;
  }

  try {
    const decoded = await decodeImage(file);
    item.width = decoded.width;
    item.height = decoded.height;
    item.thumb = thumbOf(decoded);
    if (decoded.bitmap && typeof decoded.bitmap.close === 'function') decoded.bitmap.close();
  } catch (err) {
    item.status = 'error';
    item.error = (err && err.code) || 'decode';
  }
  return item;
}
