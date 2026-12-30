/** Reads `length` bytes of a picture from `offset`, fewer at its end. */
export type PictureBytes = (offset: number, length: number) => Buffer;

export interface PictureSize {
  width: number;
  height: number;
}

/** The most JPEG segments looked through for the one that names the size. */
const MAX_JPEG_SEGMENTS = 512;

/**
 * A picture's pixel size read from its header alone (PNG, GIF, WebP, JPEG), or
 * null when the header names none.
 *
 * TWIN PARSER: `imageSizeOf` in
 * `apps/ui/src/renderer/chats/local-image-loader.ts`, for bytes the renderer
 * already holds.
 */
export function pictureSizeOf(bytesAt: PictureBytes): PictureSize | null {
  const head = bytesAt(0, 30);
  if (head.length < 30) {
    return null;
  }
  const ascii = (from: number, to: number): string =>
    head.toString('latin1', from, to);
  if (ascii(1, 4) === 'PNG') {
    return sized(head.readUInt32BE(16), head.readUInt32BE(20));
  }
  if (ascii(0, 3) === 'GIF') {
    return sized(head.readUInt16LE(6), head.readUInt16LE(8));
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return webpSize(head, ascii(12, 16));
  }
  return head[0] === 0xff && head[1] === 0xd8 ? jpegSize(bytesAt) : null;
}

function sized(width: number, height: number): PictureSize | null {
  return width > 0 && height > 0 ? { width, height } : null;
}

function webpSize(head: Buffer, chunk: string): PictureSize | null {
  switch (chunk) {
    case 'VP8X':
      return sized(1 + head.readUIntLE(24, 3), 1 + head.readUIntLE(27, 3));
    case 'VP8L': {
      const bits = head.readUInt32LE(21);
      return sized(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
    }
    case 'VP8 ':
      return sized(
        head.readUInt16LE(26) & 0x3fff,
        head.readUInt16LE(28) & 0x3fff,
      );
    default:
      return null;
  }
}

function jpegSize(bytesAt: PictureBytes): PictureSize | null {
  let at = 2;
  for (let segment = 0; segment < MAX_JPEG_SEGMENTS; segment += 1) {
    const bytes = bytesAt(at, 9);
    if (bytes.length < 9 || bytes[0] !== 0xff) {
      return null;
    }
    const marker = bytes[1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return sized(bytes.readUInt16BE(7), bytes.readUInt16BE(5));
    }
    at += 2 + bytes.readUInt16BE(2);
  }
  return null;
}
