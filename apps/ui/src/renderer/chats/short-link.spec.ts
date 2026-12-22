import { describe, expect, it } from 'vitest';

import { shortLinkText } from './short-link';

describe('shortLinkText', () => {
  it('shortens a long address to its host and last path segment', () => {
    expect(
      shortLinkText('https://github.com/geniro-io/geniro-app/pull/752/files'),
    ).toBe('github.com/…/files');
  });

  it('keeps an address that does not parse whole', () => {
    const broken = 'https://[bad-address-that-is-long-enough-to-matter-here';
    expect(shortLinkText(broken)).toBe(broken);
  });

  it('cuts the middle of a last segment that alone runs long, staying near the limit', () => {
    const short = shortLinkText(
      'https://example.com/case/83cd2b75-4126-43e6-960f-7be405228072-the-tasks-page',
    );

    expect(short).toBe('example.com/…/83cd2b75-4126-43e…2-the-tasks-page');
    expect(short.length).toBeLessThanOrEqual(48);
  });
});
