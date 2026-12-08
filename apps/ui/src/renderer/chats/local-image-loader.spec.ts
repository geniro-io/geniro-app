import { describe, expect, it } from 'vitest';

import { imageSizeOf, markdownImageRefs } from './local-image-loader';

const PNG_300_BY_200 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAADICAYAAAAAAAAAAAAAAAAAAAA=';
const GIF_320_BY_32 =
  'data:image/gif;base64,R0lGODlhQAEgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
const JPEG_600_BY_400 =
  'data:image/jpeg;base64,/9j/4AAQAAAAAAAAAAAAAAAAAAD/wAARCAGQAlgDAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

describe('reading a picture’s size before it is drawn', () => {
  it('reads it from a PNG, a GIF and a JPEG header', () => {
    expect(imageSizeOf(PNG_300_BY_200)).toEqual({ width: 300, height: 200 });
    expect(imageSizeOf(GIF_320_BY_32)).toEqual({ width: 320, height: 32 });
    expect(imageSizeOf(JPEG_600_BY_400)).toEqual({ width: 600, height: 400 });
  });

  it('answers null for anything it cannot read', () => {
    expect(imageSizeOf('data:image/png;base64,AAAA')).toBeNull();
    expect(imageSizeOf('data:image/png;base64,%%%%not base64%%%%')).toBeNull();
    expect(imageSizeOf('/tmp/shot.png')).toBeNull();
  });
});

describe('finding the pictures a markdown text names', () => {
  it('lists every image reference as written, links left out', () => {
    expect(
      markdownImageRefs(
        'See ![shot](/tmp/a.png) and ![](<b c.png>) but not [link](/tmp/d.png).',
      ),
    ).toEqual(['/tmp/a.png', 'b c.png']);
  });
});
