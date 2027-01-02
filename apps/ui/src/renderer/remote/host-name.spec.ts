import { describe, expect, it } from 'vitest';

import { hostText } from './host-name';

describe('hostText', () => {
  it('names the machine in a server’s page, and leaves a Mac’s copy alone', () => {
    const text =
      'The Mac serves it. Sign in on your Mac; this Mac’s keys stay.';
    expect(hostText(text, null)).toBe(text);
    expect(hostText(text, 'box $&')).toBe(
      'box $& serves it. Sign in on box $&; box $&’s keys stay.',
    );
  });

  it('says where a server keeps a key: it has no Keychain', () => {
    const text = 'The key goes straight to the macOS Keychain.';
    expect(hostText(text, null)).toBe(text);
    expect(hostText(text, 'box')).toBe(
      'The key goes straight to a private file on box.',
    );
  });

  it('leaves other words that start the same', () => {
    expect(hostText('Take your Machine to the MacBook', 'box')).toBe(
      'Take your Machine to the MacBook',
    );
  });
});
