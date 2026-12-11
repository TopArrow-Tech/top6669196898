// BMP 编码：24 位真彩，自底向上行序，行按 4 字节对齐

export function encodeBmp(imageData, options = {}) {
  const bitDepth = options.bitDepth === 32 ? 32 : 24;
  const { width, height, data } = imageData;
  const bytesPerPixel = bitDepth === 32 ? 4 : 3;
  const stride = Math.ceil((width * bytesPerPixel) / 4) * 4;
  const pixelBytes = stride * height;
  const headerSize = 54;
  const buffer = new ArrayBuffer(headerSize + pixelBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes[0] = 0x42; // 'B'
  bytes[1] = 0x4d; // 'M'
  view.setUint32(2, buffer.byteLength, true);
  view.setUint32(10, headerSize, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // 正数：自底向上
  view.setUint16(26, 1, true);
  view.setUint16(28, bitDepth, true);
  view.setUint32(30, 0, true); // BI_RGB
  view.setUint32(34, pixelBytes, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);

  for (let y = 0; y < height; y += 1) {
    const srcRow = (height - 1 - y) * width * 4;
    let offset = headerSize + y * stride;
    for (let x = 0; x < width; x += 1) {
      const s = srcRow + x * 4;
      bytes[offset] = data[s + 2];
      bytes[offset + 1] = data[s + 1];
      bytes[offset + 2] = data[s];
      if (bytesPerPixel === 4) bytes[offset + 3] = data[s + 3];
      offset += bytesPerPixel;
    }
  }

  return new Blob([buffer], { type: 'image/bmp' });
}
