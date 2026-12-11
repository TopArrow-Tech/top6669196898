// GIF 编码（GIF89a，单帧）：中位切分量化 + LZW，支持单一透明索引

const MIN_CODE_SIZE = 2;

function makeBox(pixels) {
  let rmin = 255;
  let rmax = 0;
  let gmin = 255;
  let gmax = 0;
  let bmin = 255;
  let bmax = 0;
  for (let i = 0; i < pixels.length; i += 1) {
    const p = pixels[i];
    if (p[0] < rmin) rmin = p[0];
    if (p[0] > rmax) rmax = p[0];
    if (p[1] < gmin) gmin = p[1];
    if (p[1] > gmax) gmax = p[1];
    if (p[2] < bmin) bmin = p[2];
    if (p[2] > bmax) bmax = p[2];
  }
  return {
    pixels,
    rmin,
    rmax,
    gmin,
    gmax,
    bmin,
    bmax,
    volume: rmax - rmin + (gmax - gmin) + (bmax - bmin)
  };
}

function splitBox(box) {
  const dr = box.rmax - box.rmin;
  const dg = box.gmax - box.gmin;
  const db = box.bmax - box.bmin;
  const channel = dr >= dg && dr >= db ? 0 : dg >= db ? 1 : 2;
  const sorted = box.pixels.slice().sort((p, q) => p[channel] - q[channel]);
  const mid = sorted.length >> 1;
  return [makeBox(sorted.slice(0, mid)), makeBox(sorted.slice(mid))];
}

function averageColor(box) {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const p of box.pixels) {
    r += p[0];
    g += p[1];
    b += p[2];
  }
  const n = box.pixels.length || 1;
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

function quantize(samples, maxColors) {
  if (!samples.length) return [[255, 255, 255]];
  const boxes = [makeBox(samples)];
  while (boxes.length < maxColors) {
    let target = -1;
    let best = 0;
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (box.pixels.length < 2) continue;
      const score = box.volume * Math.log(box.pixels.length + 1);
      if (score > best) {
        best = score;
        target = i;
      }
    }
    if (target < 0) break;
    const [a, b] = splitBox(boxes[target]);
    if (!a.pixels.length || !b.pixels.length) break;
    boxes.splice(target, 1, a, b);
  }
  return boxes.map(averageColor);
}

function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const out = [];
  let bitBuffer = 0;
  let bitCount = 0;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();

  const resetDict = () => {
    dict = new Map();
    nextCode = eoiCode + 1;
    codeSize = minCodeSize + 1;
  };

  const emit = (code) => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuffer & 0xff);
      bitBuffer >>>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode);

  if (indices.length) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i += 1) {
      const char = indices[i];
      const key = (prefix << 8) | char;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode);
        nextCode += 1;
        // 解码端的字典比编码端晚一格，所以这里要多等一格再升码长
        if (nextCode === (1 << codeSize) + 1 && codeSize < 12) codeSize += 1;
      } else {
        emit(clearCode);
        resetDict();
      }
      prefix = char;
    }
    emit(prefix);
  }

  emit(eoiCode);
  if (bitCount > 0) out.push(bitBuffer & 0xff);
  return Uint8Array.from(out);
}

function pushSubBlocks(target, bytes) {
  for (let i = 0; i < bytes.length; i += 255) {
    const end = Math.min(i + 255, bytes.length);
    target.push(end - i);
    for (let k = i; k < end; k += 1) target.push(bytes[k]);
  }
  target.push(0);
}

export function encodeGif(imageData, options = {}) {
  const { width, height, data } = imageData;
  const total = width * height;
  const maxColors = Math.min(256, Math.max(2, options.maxColors || 256));

  // 采样建调色板，透明像素不参与
  const step = Math.max(1, Math.floor(total / 24000));
  const samples = [];
  let hasAlpha = false;
  for (let i = 0; i < total; i += step) {
    const s = i * 4;
    if (data[s + 3] < 128) {
      hasAlpha = true;
      continue;
    }
    samples.push([data[s], data[s + 1], data[s + 2]]);
  }
  // 全透明图也要有调色板
  const paletteLimit = hasAlpha ? Math.max(2, maxColors - 1) : maxColors;
  const palette = quantize(samples, paletteLimit);

  let transparentIndex = -1;
  if (hasAlpha) {
    transparentIndex = palette.length;
    palette.push([0, 0, 0]);
  }

  let sizeBits = 1;
  while (1 << sizeBits < palette.length && sizeBits < 8) sizeBits += 1;
  const tableSize = 1 << sizeBits;
  while (palette.length < tableSize) palette.push([0, 0, 0]);

  const indices = new Uint8Array(total);
  const cache = new Map();
  for (let i = 0; i < total; i += 1) {
    const s = i * 4;
    if (transparentIndex >= 0 && data[s + 3] < 128) {
      indices[i] = transparentIndex;
      continue;
    }
    const r = data[s];
    const g = data[s + 1];
    const b = data[s + 2];
    const key = (r << 16) | (g << 8) | b;
    let idx = cache.get(key);
    if (idx === undefined) {
      let bestDist = Infinity;
      let best = 0;
      for (let p = 0; p < tableSize; p += 1) {
        if (p === transparentIndex) continue;
        const c = palette[p];
        const dr = c[0] - r;
        const dg = c[1] - g;
        const db = c[2] - b;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
          if (dist === 0) break;
        }
      }
      idx = best;
      if (cache.size < 200000) cache.set(key, idx);
    }
    indices[i] = idx;
  }

  const minCodeSize = Math.max(MIN_CODE_SIZE, sizeBits);
  const lzw = lzwEncode(indices, minCodeSize);

  const header = [
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    width & 0xff, (width >> 8) & 0xff,
    height & 0xff, (height >> 8) & 0xff,
    0x80 | 0x70 | (sizeBits - 1), // 全局调色板 + 8 位色深 + 表大小
    0, // 背景色索引
    0 // 像素宽高比
  ];

  const out = header.slice();
  for (const color of palette) {
    out.push(color[0], color[1], color[2]);
  }

  // 图形控制扩展：透明索引
  out.push(0x21, 0xf9, 0x04);
  out.push(transparentIndex >= 0 ? 0x01 : 0x00);
  out.push(0x00, 0x00); // 延迟
  out.push(transparentIndex >= 0 ? transparentIndex : 0);
  out.push(0x00);

  // 图像描述符
  out.push(0x2c);
  out.push(0, 0, 0, 0);
  out.push(width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff, 0x00);

  out.push(minCodeSize);
  pushSubBlocks(out, lzw);
  out.push(0x3b); // trailer

  return new Blob([Uint8Array.from(out)], { type: 'image/gif' });
}
