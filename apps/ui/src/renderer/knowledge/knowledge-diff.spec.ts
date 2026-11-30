import { describe, expect, it } from 'vitest';

import { withoutFileHeader, withSpacedMarkers } from './knowledge-diff';

describe('withoutFileHeader', () => {
  it('drops the file header lines before the first hunk', () => {
    const diff = [
      '--- a/payments',
      '+++ b/payments',
      '@@ -1,2 +1,2 @@',
      '- old',
      '+ new',
    ].join('\n');

    expect(withoutFileHeader(diff)).toBe('@@ -1,2 +1,2 @@\n- old\n+ new');
  });

  it('keeps a removed line that reads like a header inside a hunk', () => {
    const diff = '@@ -1 +1 @@\n--- a rule\n+++ a rule';

    expect(withoutFileHeader(diff)).toBe(diff);
  });

  it('leaves a diff with no hunk as it is', () => {
    expect(withoutFileHeader('')).toBe('');
  });
});

describe('withSpacedMarkers', () => {
  it('puts one space after each line marker and leaves hunk headers alone', () => {
    expect(withSpacedMarkers('@@ -1,3 +1,3 @@\n - kept\n-- old\n+- new')).toBe(
      '@@ -1,3 +1,3 @@\n  - kept\n- - old\n+ - new',
    );
  });
});
