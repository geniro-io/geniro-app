import { describe, expect, it } from 'vitest';

import { TASK_DESCRIPTION_MAX, TASK_TITLE_MAX } from '../../tasks/tasks.types';
import { descriptionOf, issueLink, titleOf } from './issue-text';

describe('what a card takes of an issue', () => {
  it('holds nothing hidden, since the card opens an agent’s conversation', () => {
    expect(titleOf(' Keep\u202E the\n cart\u200B ')).toBe('Keep the cart');
    expect(descriptionOf('a\u{E0041}b\nc', 'Linear', null)).toEqual({
      description: 'ab\nc',
      cut: false,
    });
  });

  it.each([
    ['![shot](/tmp/a.png)', '! [shot] (/tmp/a.png)'],
    ['!\u200B[shot](/tmp/a.png)', '! [shot] (/tmp/a.png)'],
    [
      '![shot][pic]\n\n[pic]: /tmp/a.png',
      '! [shot][pic]\n\n[pic] : /tmp/a.png',
    ],
    [
      '[![b](/tmp/a.png)](open:/tmp/a.md)',
      '[! [b] (/tmp/a.png)] (open:/tmp/a.md)',
    ],
    [
      '[a](reveal:/tmp/a) [b](#/settings)',
      '[a] (reveal:/tmp/a) [b] (#/settings)',
    ],
    [
      '[a](&#47;tmp/a.md) [b](\\/tmp/b.md)',
      '[a] (&#47;tmp/a.md) [b] (\\/tmp/b.md)',
    ],
    ['> [a](\n> /tmp/a.md)', '> [a] (\n> /tmp/a.md)'],
    ['<open:/tmp/a.md>', '< open:/tmp/a.md>'],
  ])(
    'leaves nothing that opens or loads a file of this Mac: %j',
    (raw, kept) => {
      expect(descriptionOf(raw, 'Linear', null).description).toBe(kept);
      if (!raw.includes('\n')) {
        expect(titleOf(raw)).toBe(kept);
      }
    },
  );

  it('keeps web links, turns a web picture into one, and leaves code its meaning', () => {
    const kept = (raw: string): string | null =>
      descriptionOf(raw, 'Linear', null).description;
    const links = 'See [docs](https://example.com/a_(b)) and [x](docs/a.md).';
    expect(kept(links)).toBe(links);
    expect(
      kept('![shot](https://example.com/a.png) ![](https://b.example)'),
    ).toBe('[shot](https://example.com/a.png) [Picture](https://b.example)');
    const code = 'arr[0](x); /[a-z](\\d+)/; <xs:element> d["k"]: 1';
    expect(kept(code)).toBe(code);
    expect(kept("vec![1]; !['a'].includes(x)")).toBe(
      "vec! [1]; ! ['a'].includes(x)",
    );
  });

  it('fits a card’s limits and says where the rest is', () => {
    expect(titleOf('x'.repeat(500))).toHaveLength(TASK_TITLE_MAX);
    const url = 'https://linear.app/acme/issue/ENG-1/slug';
    const { description, cut } = descriptionOf(
      'y'.repeat(30_000),
      'Linear',
      url,
    );
    expect(description).toHaveLength(TASK_DESCRIPTION_MAX);
    expect(description?.endsWith(url)).toBe(true);
    expect(cut).toBe(true);
  });

  it('links only to the tracker itself', () => {
    const own = 'https://linear.app/acme/issue/ENG-1/slug';
    expect(issueLink(own, 'linear.app', 'ENG-1')).toBe(own);
    for (const url of [
      'http://linear.app/acme/issue/ENG-1',
      'https://linear.app.evil.example/acme/issue/ENG-1',
      'https://user:pass@linear.app/acme/issue/ENG-1',
      'https://linear.app/acme/issue/ENG-2',
      'https://linear.app/logout',
      `${own}?${'x'.repeat(600)}`,
      'javascript:alert(1)',
      null,
    ]) {
      expect(issueLink(url, 'linear.app', 'ENG-1')).toBeNull();
    }
  });
});
