// TIFF 解码：baseline，支持 无压缩 / LZW / Deflate / PackBits，
// 8 位（灰度、RGB、RGBA、调色板）、16 位（取高位）、1 位与 4 位调色板。

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 2, 8: 4, 9: 8, 10: 8, 11: 4, 12: 8 };

function tiffError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function readValues(view, type, count, base, little) {
  const out = new Array(count);
  const readOne = (off) => {
    switch (type) {
      case 1:
      case 2:
      case 7:
        return view.getUint8(off);
      case 3:
        return view.getUint16(off, little);
      case 4:
        return view.getUint32(off, little);
      case 5: {
        const den = view.getUint32(off + 4, little);
        return den ? view.getUint32(off, little) / den : 0;
      }
      case 6:
        return view.getInt8(off);
      case 8:
        return view.getInt16(off, little);
      case 9:
        return view.getInt32(off, little);
      case 10: {
        const den = view.getInt32(off + 4, little);
        return den ? view.getInt32(off, little) / den : 0;
      }
      case 11:
        return view.getFloat32(off, little);
      case 12:
        return view.getFloat64(off, little);
      default:
        return view.getUint8(off);
    }
  };
  const stride = TYPE_SIZE[type] || 1;
  for (let i = 0; i < count; i += 1) out[i] = readOne(base + i * stride);
  return out;
}

function readIFD(view, offset, little) {
  const tags = new Map();
  if (offset + 2 > view.byteLength) throw tiffError('decode');
  const count = view.getUint16(offset, little);
  for (let i = 0; i < count; i += 1) {
    const entry = offset + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, little);
    const type = view.getUint16(entry + 2, little);
    const n = view.getUint32(entry + 4, little);
    if (!n || n > 0x1000000) continue;
    const total = (TYPE_SIZE[type] || 1) * n;
    const base = total <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
    if (base < 0 || base + total > view.byteLength) continue;
    tags.set(tag, { type, count: n, values: readValues(view, type, n, base, little) });
  }
  return tags;
}

function packBitsDecode(src, expected) {
  let out = new Uint8Array(expected > 0 ? expected : Math.max(1024, src.length * 3));
  let o = 0;
  let i = 0;
  const put = (byte) => {
    if (o >= out.length) {
      const next = new Uint8Array(out.length * 2);
      next.set(out);
      out = next;
    }
    out[o] = byte;
    o += 1;
  };
  while (i < src.length) {
    const n = (src[i] << 24) >> 24;
    i += 1;
    if (n >= 0) {
      for (let k = 0; k <= n && i < src.length; k += 1) put(src[i++]);
    } else if (n !== -128) {
      const value = src[i];
      i += 1;
      for (let k = 0; k < 1 - n; k += 1) put(value);
    }
  }
  return out.subarray(0, o);
}

function lzwDecode(src, expected) {
  let out = new Uint8Array(expected > 0 ? expected : Math.max(4096, src.length * 4));
  let o = 0;
  const put = (byte) => {
    if (o >= out.length) {
      const next = new Uint8Array(out.length * 2);
      next.set(out);
      out = next;
    }
    out[o] = byte;
    o += 1;
  };

  let dict = [];
  let codeSize = 9;
  let next = 258;
  let prev = null;
  let bitBuffer = 0;
  let bitCount = 0;
  let pos = 0;

  const resetDict = () => {
    dict = [];
    for (let i = 0; i < 256; i += 1) dict[i] = [i];
    dict[256] = null;
    dict[257] = null;
    codeSize = 9;
    next = 258;
    prev = null;
  };
  resetDict();

  const readCode = () => {
    while (bitCount < codeSize) {
      if (pos >= src.length) return -1;
      bitBuffer = (bitBuffer << 8) | src[pos];
      pos += 1;
      bitCount += 8;
    }
    const shift = bitCount - codeSize;
    const code = (bitBuffer >>> shift) & ((1 << codeSize) - 1);
    bitCount = shift;
    bitBuffer &= (1 << bitCount) - 1;
    return code;
  };

  for (;;) {
    const code = readCode();
    if (code < 0) break;
    if (code === 256) {
      resetDict();
      continue;
    }
    if (code === 257) break;

    let entry;
    if (code < next && dict[code]) entry = dict[code];
    else if (prev && code === next) entry = prev.concat(prev[0]);
    else break;

    for (let k = 0; k < entry.length; k += 1) put(entry[k]);

    if (prev && next < 4096) {
      dict[next] = prev.concat([entry[0]]);
      next += 1;
      // TIFF LZW 的早变更：表满 511/1023/2047 时就加宽
      if (next === (1 << codeSize) - 1 && codeSize < 12) codeSize += 1;
    }
    prev = entry;
    if (expected > 0 && o >= expected) break;
  }

  return out.subarray(0, o);
}

async function inflate(bytes) {
  if (typeof DecompressionStream === 'undefined') throw tiffError('tiffCompression');
  for (const format of ['deflate', 'deflate-raw']) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // 换一种包装再试
    }
  }
  throw tiffError('tiffCompression');
}

function num(tags, tag, fallback) {
  const entry = tags.get(tag);
  if (!entry || !entry.values.length) return fallback;
  return entry.values[0];
}

export async function decodeTiff(buffer) {
  if (!buffer || buffer.byteLength < 8) throw tiffError('decode');
  const view = new DataView(buffer);
  const order = view.getUint16(0, false);
  let little;
  if (order === 0x4949) little = true;
  else if (order === 0x4d4d) little = false;
  else throw tiffError('decode');
  if (view.getUint16(2, little) !== 42) throw tiffError('decode');

  const tags = readIFD(view, view.getUint32(4, little), little);

  const width = num(tags, 256, 0);
  const height = num(tags, 257, 0);
  if (!width || !height) throw tiffError('decode');

  const bitsEntry = tags.get(258);
  const bits = bitsEntry ? bitsEntry.values : [8];
  const bitDepth = bits[0] || 8;
  const compression = num(tags, 259, 1);
  const photometric = num(tags, 262, 1);
  const planar = num(tags, 284, 1);
  const predictor = num(tags, 317, 1);
  const samplesPerPixel = num(tags, 277, bits.length || 1);

  if (planar !== 1) throw tiffError('tiffCompression'); // 平面存储暂不支持
  if (photometric === 5 || photometric === 6) throw tiffError('tiffCompression'); // CMYK / YCbCr

  const stripOffsets = tags.get(273) ? tags.get(273).values : null;
  const stripCounts = tags.get(279) ? tags.get(279).values : null;
  if (!stripOffsets || !stripOffsets.length) throw tiffError('tiffCompression'); // 分块(tile)暂不支持

  const bytesPerRow = Math.ceil((width * bitDepth * samplesPerPixel) / 8);
  const rowsPerStrip = num(tags, 278, height) || height;

  const chunks = [];
  let expectedTotal = 0;
  for (let i = 0; i < stripOffsets.length; i += 1) {
    const start = stripOffsets[i];
    const size = stripCounts && stripCounts[i] ? stripCounts[i] : buffer.byteLength - start;
    if (start < 0 || start + size > buffer.byteLength) continue;
    const src = new Uint8Array(buffer, start, size);
    const rows = Math.max(1, Math.min(rowsPerStrip, height - i * rowsPerStrip));
    const expected = rows * bytesPerRow;
    let decoded;
    switch (compression) {
      case 1:
        decoded = src;
        break;
      case 5:
        decoded = lzwDecode(src, expected);
        break;
      case 8:
      case 32946:
        decoded = await inflate(src);
        break;
      case 32773:
        decoded = packBitsDecode(src, expected);
        break;
      default:
        throw tiffError('tiffCompression');
    }
    chunks.push(decoded);
    expectedTotal += decoded.length;
  }

  if (!chunks.length) throw tiffError('decode');

  const pixels = new Uint8Array(expectedTotal);
  let offset = 0;
  for (const chunk of chunks) {
    pixels.set(chunk, offset);
    offset += chunk.length;
  }

  // 水平差分预测（Predictor=2）
  if (predictor === 2 && bitDepth === 8) {
    for (let y = 0; y < height; y += 1) {
      const rowStart = y * bytesPerRow;
      for (let x = samplesPerPixel; x < bytesPerRow; x += 1) {
        pixels[rowStart + x] = (pixels[rowStart + x] + pixels[rowStart + x - samplesPerPixel]) & 0xff;
      }
    }
  }

  const out = new Uint8ClampedArray(width * height * 4);
  const colorMap = tags.get(320) ? tags.get(320).values : null;
  const paletteEntries = 1 << Math.min(16, bitDepth);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * bytesPerRow;
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;

      if (bitDepth === 8) {
        const p = rowStart + x * samplesPerPixel;
        if (photometric === 3 && colorMap) {
          const idx = pixels[p] || 0;
          out[dst] = (colorMap[idx] || 0) >> 8;
          out[dst + 1] = (colorMap[paletteEntries + idx] || 0) >> 8;
          out[dst + 2] = (colorMap[2 * paletteEntries + idx] || 0) >> 8;
          out[dst + 3] = 255;
        } else if (photometric === 2) {
          out[dst] = pixels[p] || 0;
          out[dst + 1] = pixels[p + 1] || 0;
          out[dst + 2] = pixels[p + 2] || 0;
          out[dst + 3] = samplesPerPixel > 3 ? pixels[p + 3] : 255;
        } else {
          let gray = pixels[p] || 0;
          if (photometric === 0) gray = 255 - gray;
          out[dst] = gray;
          out[dst + 1] = gray;
          out[dst + 2] = gray;
          out[dst + 3] = 255;
        }
        continue;
      }

      if (bitDepth === 16) {
        const p = rowStart + x * samplesPerPixel * 2;
        const sample = (i) => pixels[p + i * 2] || 0;
        if (photometric === 2) {
          out[dst] = sample(0);
          out[dst + 1] = sample(1);
          out[dst + 2] = sample(2);
          out[dst + 3] = samplesPerPixel > 3 ? sample(3) : 255;
        } else {
          let gray = sample(0);
          if (photometric === 0) gray = 255 - gray;
          out[dst] = gray;
          out[dst + 1] = gray;
          out[dst + 2] = gray;
          out[dst + 3] = 255;
        }
        continue;
      }

      // 1 位 / 4 位
      const perByte = 8 / bitDepth;
      const byteIndex = rowStart + Math.floor(x / perByte);
      const byte = pixels[byteIndex] || 0;
      const shift = 8 - bitDepth * ((x % perByte) + 1);
      const value = (byte >> shift) & ((1 << bitDepth) - 1);

      if (photometric === 3 && colorMap) {
        out[dst] = (colorMap[value] || 0) >> 8;
        out[dst + 1] = (colorMap[paletteEntries + value] || 0) >> 8;
        out[dst + 2] = (colorMap[2 * paletteEntries + value] || 0) >> 8;
        out[dst + 3] = 255;
      } else {
        const scale = Math.floor(255 / ((1 << bitDepth) - 1));
        let gray = value * scale;
        if (photometric === 0) gray = 255 - gray;
        out[dst] = gray;
        out[dst + 1] = gray;
        out[dst + 2] = gray;
        out[dst + 3] = 255;
      }
    }
  }

  return { width, height, data: out };
}
