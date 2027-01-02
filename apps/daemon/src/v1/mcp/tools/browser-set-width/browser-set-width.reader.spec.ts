import { describe, expect, it } from 'vitest';

import { readBrowserSetWidth } from './browser-set-width.reader';

describe('readBrowserSetWidth', () => {
  it('reads the tab and the width to hold it at', () => {
    expect(readBrowserSetWidth({ tab: 't1', width: 'phone' })).toEqual({
      ok: true,
      query: { kind: 'width', tab: 't1', width: 'phone' },
    });
  });

  it.each([{ tab: 't1' }, { tab: 't1', width: 390 }, { width: 'phone' }])(
    'refuses %j',
    (args) => {
      expect(readBrowserSetWidth(args)).toMatchObject({ ok: false });
    },
  );
});
