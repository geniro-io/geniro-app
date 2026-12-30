import { describe, expect, it } from 'vitest';

import { pictureSizeOf } from './picture-size';

const sizeOf = (...parts: (string | number[])[]) => {
  const bytes = Buffer.concat(
    parts.map((part) =>
      typeof part === 'string'
        ? Buffer.from(part, 'latin1')
        : Buffer.from(part),
    ),
  );
  return pictureSizeOf((offset, length) =>
    bytes.subarray(offset, offset + length),
  );
};
const zeros = (count: number): number[] =>
  Array.from({ length: count }, () => 0);

describe('pictureSizeOf', () => {
  it('reads each kind of picture the image route serves from its header', () => {
    expect(
      sizeOf(
        '\x89PNG\r\n\x1a\n',
        [0, 0, 0, 13],
        'IHDR',
        [0, 0, 5, 160, 0, 0, 3, 132],
        zeros(8),
      ),
    ).toEqual({ width: 1440, height: 900 });
    expect(sizeOf('GIF89a', [64, 1, 200, 0], zeros(20))).toEqual({
      width: 320,
      height: 200,
    });
    expect(
      sizeOf('RIFF', zeros(4), 'WEBPVP8X', zeros(8), [0x3f, 1, 0, 0xc7, 0, 0]),
    ).toEqual({ width: 320, height: 200 });
    expect(
      sizeOf(
        'RIFF',
        zeros(4),
        'WEBPVP8L',
        zeros(4),
        [0x2f, 0x3f, 0xc1, 0x31, 0],
        zeros(8),
      ),
    ).toEqual({ width: 320, height: 200 });
    expect(
      sizeOf('RIFF', zeros(4), 'WEBPVP8 ', zeros(10), [64, 1, 200, 0]),
    ).toEqual({ width: 320, height: 200 });
  });

  it('finds a JPEG’s size behind a profile longer than any one read', () => {
    const profile = 60_000;
    expect(
      sizeOf(
        [0xff, 0xd8, 0xff, 0xe2, profile >> 8, profile & 255],
        zeros(profile - 2),
        [0xff, 0xe2, profile >> 8, profile & 255],
        zeros(profile - 2),
        [0xff, 0xc0, 0, 17, 8, 0, 200, 1, 64, 3],
        zeros(20),
      ),
    ).toEqual({ width: 320, height: 200 });
  });

  it('names no size for a file that is not the picture its name says', () => {
    expect(
      sizeOf('<!doctype html><html><body>sign in</body></html>'),
    ).toBeNull();
    expect(sizeOf('GIF89a')).toBeNull();
    expect(sizeOf([0xff, 0xd8], zeros(40))).toBeNull();
  });
});
