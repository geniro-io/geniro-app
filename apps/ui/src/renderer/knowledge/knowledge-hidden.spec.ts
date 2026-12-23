// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MarkdownContent } from '../chats/markdown-content';
import { hidesSource } from './knowledge-hidden';

const FENCE = '```';

describe('hidesSource', () => {
  it.each([
    ['a link definition nothing uses', 'Text.\n\n[spec]: https://x.test/spec'],
    ['a comment written as a definition', 'Text.\n\n[//]: # (do not say)'],
    [
      'a second definition of a used name',
      '[a]\n\n[a]: https://one.test\n[a]: https://two.test',
    ],
    ['a footnote nothing refers to', 'Text.\n\n[^1]: Unseen.'],
    [
      'a footnote only another unseen footnote refers to',
      'Text.\n\n[^1]: Unseen[^2].\n\n[^2]: Unseen too.',
    ],
    [
      'words after a code block’s language',
      `${FENCE}ts title="unseen"\nx\n${FENCE}`,
    ],
    [
      'a code block’s first word that names no language',
      `${FENCE}run:unseen/words\nx\n${FENCE}`,
    ],
    ['a table row’s cells past its header', '| a |\n|---|\n| 1 | unseen |'],
    ['a link with no text', 'Go [](https://x.test/unseen) on.'],
  ])('says so for %s', (_what, text) => {
    expect(hidesSource(text)).toBe(true);
  });

  it('says nothing for a document whose every part is drawn', () => {
    expect(
      hidesSource(
        [
          '# Title',
          '<!-- a comment is drawn as text -->',
          'A [link](https://x.test "tip"), a [named one][spec], ![](/tmp/a.png) and a note[^1].',
          '- [ ] a task\n- a **strong** item',
          `${FENCE}ts\nconst a = 1;\n${FENCE}`,
          '| a | b |\n|---|---|\n| 1 | |',
          '[spec]: https://x.test/spec',
          '[^1]: Seen, with [the same link][spec].',
        ].join('\n\n'),
      ),
    ).toBe(false);
  });

  it.each([
    ['a captioned picture', '![Caption](./unseen.png)', './unseen.png'],
    [
      'a captioned picture named by reference',
      '![Caption][shot]\n\n[shot]: /tmp/unseen.png',
      '/tmp/unseen.png',
    ],
    [
      'a captioned picture whose path has a space',
      '![Caption](/tmp/un seen.png)',
      '/tmp/un seen.png',
    ],
    [
      'an address the view refuses to hand on',
      '![Caption](file:///tmp/unseen.png)',
      'file:///tmp/unseen.png',
    ],
    [
      'the words that follow a picture’s path',
      '![](/tmp/a.png "unseen words")',
      'unseen words',
    ],
    ['a picture with no caption', '![](./seen.png)', './seen.png'],
    [
      'a captioned remote picture',
      '![Caption](https://x.test/seen.png)',
      'https://x.test/seen.png',
    ],
    [
      'a captioned relative file that is no picture',
      '![Caption](notes/seen.txt)',
      'notes/seen.txt',
    ],
  ])('agrees with what is drawn of %s', (_what, text, part) => {
    const drawn = document.createElement('div');
    drawn.innerHTML = renderToStaticMarkup(
      createElement(MarkdownContent, { content: text }),
    );

    expect(hidesSource(text)).toBe(!drawn.textContent?.includes(part));
  });
});
