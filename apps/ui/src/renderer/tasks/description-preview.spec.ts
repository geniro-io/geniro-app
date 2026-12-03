import { describe, expect, it } from 'vitest';

import { descriptionPreview } from './description-preview';

describe('descriptionPreview', () => {
  it('reads markdown as its words: markers, bullets, emphasis, link text and quotes go, and the lines join', () => {
    const description = [
      '## Context',
      '',
      '- the cards are **thin**',
      '2. and *empty*',
      '> see [the spec](https://example.test/spec)',
      '```ts',
      'const x = 1;',
      '```',
    ].join('\n');

    expect(descriptionPreview(description)).toBe(
      'Context the cards are thin and empty see the spec const x = 1;',
    );
  });

  it('drops an image reference whole, its alt text included', () => {
    expect(
      descriptionPreview('Before ![Pasted image](staged-image:1) after'),
    ).toBe('Before after');
    expect(
      descriptionPreview('Shot: ![the login page](./shots/login page.png)'),
    ).toBe('Shot:');
  });

  it('shows nothing when no words are left', () => {
    for (const description of [
      null,
      '',
      '   \n  ',
      '![diagram](diagram.png)',
      '```\n```',
      '![a](a.png)\n![b](b.png)',
    ]) {
      expect(descriptionPreview(description)).toBeNull();
    }
  });
});
