// TIFF 编码：baseline，RGB 或 RGBA（unassociated alpha），可选 Deflate 压缩

const TYPE_SHORT = 3;
const TYPE_LONG = 4;
const TYPE_RATIONAL = 5;

async function zlibDeflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    const packed = new Uint8Array(await new Response(stream).arrayBuffer());
    return packed.length < bytes.length ? packed : null;
  } catch {
    return null;
  }
}

export async function encodeTiff(imageData, options = {}) {
  const { width, height, data } = imageData;
  const pixels = width * height;

  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      hasAlpha = true;
      break;
    }
  }
  const samplesPerPixel = hasAlpha ? 4 : 3;

  const raw = new Uint8Array(pixels * samplesPerPixel);
  for (let p = 0, s = 0, d = 0; p < pixels; p += 1, s += 4, d += samplesPerPixel) {
    raw[d] = data[s];
    raw[d + 1] = data[s + 1];
    raw[d + 2] = data[s + 2];
    if (samplesPerPixel === 4) raw[d + 3] = data[s + 3];
  }

  let payload = raw;
  let compression = 1;
  if (options.compress) {
    const packed = await zlibDeflate(raw);
    if (packed) {
      payload = packed;
      compression = 8; // Adobe Deflate
    }
  }

  const tagCount = samplesPerPixel === 4 ? 14 : 13;
  const ifdOffset = 8;
  const ifdSize = 2 + tagCount * 12 + 4;
  const bitsOffset = ifdOffset + ifdSize;
  const xresOffset = bitsOffset + samplesPerPixel * 2;
  const yresOffset = xresOffset + 8;
  const dataOffset = yresOffset + 8;

  const buffer = new ArrayBuffer(dataOffset + payload.length);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes[0] = 0x49; // 'I'
  bytes[1] = 0x49; // 'I' 小端
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);
  view.setUint16(ifdOffset, tagCount, true);

  let cursor = ifdOffset + 2;
  const writeTag = (tag, type, count, value) => {
    view.setUint16(cursor, tag, true);
    view.setUint16(cursor + 2, type, true);
    view.setUint32(cursor + 4, count, true);
    if (type === TYPE_SHORT && count === 1) view.setUint16(cursor + 8, value, true);
    else view.setUint32(cursor + 8, value, true);
    cursor += 12;
  };

  writeTag(256, TYPE_LONG, 1, width);
  writeTag(257, TYPE_LONG, 1, height);
  writeTag(258, TYPE_SHORT, samplesPerPixel, bitsOffset);
  writeTag(259, TYPE_SHORT, 1, compression);
  writeTag(262, TYPE_SHORT, 1, 2); // RGB
  writeTag(273, TYPE_LONG, 1, dataOffset);
  writeTag(277, TYPE_SHORT, 1, samplesPerPixel);
  writeTag(278, TYPE_LONG, 1, height);
  writeTag(279, TYPE_LONG, 1, payload.length);
  writeTag(282, TYPE_RATIONAL, 1, xresOffset);
  writeTag(283, TYPE_RATIONAL, 1, yresOffset);
  writeTag(284, TYPE_SHORT, 1, 1); // chunky
  writeTag(296, TYPE_SHORT, 1, 2); // 英寸
  if (samplesPerPixel === 4) writeTag(338, TYPE_SHORT, 1, 2); // unassociated alpha

  view.setUint32(cursor, 0, true); // 没有下一个 IFD

  for (let i = 0; i < samplesPerPixel; i += 1) view.setUint16(bitsOffset + i * 2, 8, true);
  view.setUint32(xresOffset, 72, true);
  view.setUint32(xresOffset + 4, 1, true);
  view.setUint32(yresOffset, 72, true);
  view.setUint32(yresOffset + 4, 1, true);

  bytes.set(payload, dataOffset);
  return new Blob([buffer], { type: 'image/tiff' });
}
