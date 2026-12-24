import { describe, expect, it } from 'vitest';

import { fillEnvReferences } from './env-references';

describe('fillEnvReferences', () => {
  const env = { TOKEN: 'abc', EMPTY: '' };

  it.each([
    ['${TOKEN}', 'abc'],
    ['Bearer ${TOKEN}', 'Bearer abc'],
    ['${env:TOKEN}', 'abc'],
    ['${TOKEN:-other}', 'abc'],
    ['${GONE:-https://api.example.com}', 'https://api.example.com'],
    ['a${EMPTY}b', 'ab'],
    ['pa$TOKEN', 'pa$TOKEN'],
    ['plain', 'plain'],
  ])('reads %s as %s', (written, filled) => {
    expect(fillEnvReferences(written, env)).toMatchObject({
      value: filled,
      unset: [],
    });
  });

  it('leaves a variable the environment does not have as written, and names it', () => {
    expect(fillEnvReferences('${TOKEN}:${GONE}', env)).toEqual({
      value: 'abc:${GONE}',
      used: ['abc'],
      unset: ['GONE'],
    });
  });
});
