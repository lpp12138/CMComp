// Inspect the encoded canvas before allocating a full RGBA bitmap. Network
// bytes alone cannot bound memory for solid colours and scanned price lists.
function dimensions(v) {
  const u16 = (i) => v.getUint16(i, true);
  const u24 = (i) => u16(i) + 65536 * v.getUint8(i + 2);
  const tag = v.getUint32(0);
  if (tag === 0x89504e47 && v.getUint32(12) === 0x49484452)
    // PNG IHDR
    return [v.getUint32(16), v.getUint32(20)];
  if (tag === 0x47494638) return [u16(6), u16(8)]; // GIF logical screen
  if (tag === 0x52494646 && v.getUint32(8) === 0x57454250) {
    switch (v.getUint32(12)) {
      case 0x56503858: // VP8X
        return [1 + u24(24), 1 + u24(27)];
      case 0x5650384c: {
        // VP8L
        const bits = v.getUint32(21, true);
        return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
      }
      case 0x56503820: // VP8
        return [u16(26) & 0x3fff, u16(28) & 0x3fff];
    }
  }
  if (v.getUint16(0) !== 0xffd8) return;
  // JPEG segments before the frame may contain EXIF and thumbnail data.
  let i = 2;
  while (i < v.byteLength && v.getUint8(i++) === 0xff) {
    while (v.getUint8(i) === 0xff) i++;
    const type = v.getUint8(i++);
    if (type === 0xda || type === 0xd9) return;
    const length = v.getUint16(i);
    if (length < 2) return;
    if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type))
      return [v.getUint16(i + 5), v.getUint16(i + 3)];
    i += length;
  }
}

export async function checkImageSize(blob) {
  // Read the common header first. Only JPEGs with long metadata need more.
  const head = new DataView(await blob.slice(0, 4096).arrayBuffer());
  let size;
  try {
    size = dimensions(head);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  if (!size && blob.size > head.byteLength && head.getUint16(0) === 0xffd8)
    size = dimensions(new DataView(await blob.arrayBuffer()));
  const [width, height] = size || [];
  if (
    !width ||
    !height ||
    Math.max(width, height) > 16384 ||
    width * height > 24_000_000
  )
    throw Error("size");
}
