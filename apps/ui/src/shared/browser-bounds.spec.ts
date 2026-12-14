import { describe, expect, it } from 'vitest';

import { wholeBounds } from './browser-bounds';

describe('wholeBounds', () => {
  it('rounds every edge of the box to the pixel a native view takes, and keeps nothing else', () => {
    expect(
      wholeBounds({
        x: 10.625,
        y: 20.25,
        width: 300.5,
        height: 199.4,
        aside: true,
      }),
    ).toStrictEqual({ x: 11, y: 20, width: 301, height: 199 });
  });
});
