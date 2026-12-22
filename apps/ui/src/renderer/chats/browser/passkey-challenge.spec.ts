import { describe, expect, it } from 'vitest';

import { isPasskeyChallengeUrl } from './passkey-challenge';

const PK = 'https://accounts.google.com/v3/signin/challenge/pk';

describe('isPasskeyChallengeUrl', () => {
  it.each([
    [`${PK}?TL=AbC123`, true],
    [PK, true],
    [`${PK}/`, true],
    ['https://accounts.google.com/v3/signin/challenge/pk/sub-step', true],
    ['https://accounts.google.com/v3/signin/challenge/pwd?TL=AbC123', false],
    ['https://accounts.google.com/v3/signin/challenge/pkx', false],
    ['https://accounts.google.com/v3/signin/identifier', false],
    ['https://example.com/v3/signin/challenge/pk', false],
    ['https://accounts.google.com.example.net/v3/signin/challenge/pk', false],
    ['http://accounts.google.com/v3/signin/challenge/pk?TL=AbC123', false],
    ['about:blank', false],
    ['', false],
    ['not a url', false],
  ])('%s → %s', (url, expected) => {
    expect(isPasskeyChallengeUrl(url)).toBe(expected);
  });
});
