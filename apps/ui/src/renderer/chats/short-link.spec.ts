import { describe, expect, it } from 'vitest';

import { shortLinkText } from './short-link';

describe('shortLinkText', () => {
  it('shortens a long address to its host and last path segment', () => {
    expect(
      shortLinkText('https://github.com/geniro-io/geniro-app/pull/752/files'),
    ).toBe('github.com/…/files');
  });

  it('keeps a short address whole', () => {
    expect(shortLinkText('https://example.com/a')).toBe(
      'https://example.com/a',
    );
  });

  it('keeps a long host with no path whole', () => {
    const host = 'https://a-very-long-subdomain.example-company-name.com';
    expect(shortLinkText(host)).toBe(host);
  });

  it('keeps text that is not an address whole', () => {
    const text = 'see the pull request description for the whole story here';
    expect(shortLinkText(text)).toBe(text);
  });

  it('keeps an address that does not parse whole', () => {
    const broken = 'https://[bad-address-that-is-long-enough-to-matter-here';
    expect(shortLinkText(broken)).toBe(broken);
  });
});
