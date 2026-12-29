// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangelogRelease } from '../../shared/changelog';
import {
  CARD_LINES,
  CHANGELOG_PAGE,
  ChangelogPage,
  changelogParts,
  filterReleases,
  seenBoundary,
} from './changelog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const RELEASES: ChangelogRelease[] = [
  {
    version: '1.2.0',
    date: '2026-03-02',
    sections: [
      {
        kind: 'new',
        entries: [
          {
            text: 'Search the changelog',
            description: 'Find any change by its words.',
          },
          { text: 'Dark sidebar', description: 'Easier on the eyes at night.' },
        ],
      },
      { kind: 'fixed', entries: [{ text: 'Keep the dialog open' }] },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-02-01',
    sections: [{ kind: 'fixed', entries: [{ text: 'Faster search results' }] }],
  },
];

function manyReleases(count: number): ChangelogRelease[] {
  return Array.from({ length: count }, (_, index) => ({
    version: `1.${count - index}.0`,
    date: '2026-01-01',
    sections: [
      { kind: 'fixed' as const, entries: [{ text: `Fix ${count - index}` }] },
    ],
  }));
}

describe('filterReleases', () => {
  it('keeps only entries containing the query, case-insensitively, and drops emptied releases', () => {
    expect(filterReleases(RELEASES, 'SEARCH', null)).toEqual([
      {
        ...RELEASES[0],
        sections: [
          {
            kind: 'new',
            entries: [
              {
                text: 'Search the changelog',
                description: 'Find any change by its words.',
              },
            ],
          },
        ],
      },
      RELEASES[1],
    ]);
  });

  it('matches an entry by the words of its description', () => {
    expect(filterReleases(RELEASES, 'at night', null)).toEqual([
      {
        ...RELEASES[0],
        sections: [
          {
            kind: 'new',
            entries: [
              {
                text: 'Dark sidebar',
                description: 'Easier on the eyes at night.',
              },
            ],
          },
        ],
      },
    ]);
  });

  it('narrows to one kind of change', () => {
    expect(filterReleases(RELEASES, '', 'new').map((r) => r.version)).toEqual([
      '1.2.0',
    ]);
  });

  it.each(['february', 'February 2026', 'Feb 1', '2026-02'])(
    'finds the releases of a month or a date by %s',
    (text) => {
      expect(filterReleases(RELEASES, text, null)).toEqual([RELEASES[1]]);
    },
  );

  it('keeps a word that only begins a month’s name a word', () => {
    expect(filterReleases(RELEASES, 'mar', null)).toEqual([]);
  });

  it('keeps a whole release alone when the query names its version', () => {
    const mentions: ChangelogRelease = {
      version: '11.2.0',
      date: null,
      sections: [{ kind: 'fixed', entries: [{ text: 'Broken since 1.2.0' }] }],
    };
    expect(filterReleases([mentions, ...RELEASES], '1.2.0', null)).toEqual([
      RELEASES[0],
    ]);
  });
});

describe('ChangelogPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  const scrollIntoViewBefore = Element.prototype.scrollIntoView;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    Element.prototype.scrollIntoView = scrollIntoViewBefore;
  });

  const versions = (): (string | null)[] =>
    [...container.querySelectorAll('[data-slot="changelog-release"]')].map(
      (node) => node.getAttribute('aria-label'),
    );

  const draw = (releases: ChangelogRelease[], current: string | null): void => {
    act(() =>
      root.render(<ChangelogPage releases={releases} current={current} />),
    );
  };

  function type(text: string): void {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search the changelog"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  async function choose(label: string, option: string): Promise<void> {
    const trigger = container.querySelector<HTMLElement>(
      `[data-menu-trigger][aria-label="${label}"]`,
    )!;
    await act(async () => trigger.click());
    const item = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((candidate) => candidate.textContent?.trim() === option)!;
    await act(async () => item.click());
  }

  const button = (words: string): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find(
      (candidate) => candidate.textContent === words,
    );

  it('marks the running version and narrows the list as the user types', () => {
    draw(RELEASES, '1.1.0');

    const current = container.querySelector('[aria-label="Version 1.1.0"]');
    expect(current?.textContent).toContain('This app');

    type('dialog');

    expect(versions()).toEqual(['Version 1.2.0']);
    expect(container.textContent).toContain('1 matching change in 1 version');
  });

  it('keeps a feature’s description behind the card’s press, and shows it there', () => {
    draw(RELEASES, '1.2.0');
    expect(container.textContent).not.toContain('Easier on the eyes at night.');

    act(() => button('Read more')!.click());

    expect(
      [
        ...document.querySelectorAll(
          '[data-slot="changelog-entry-description"]',
        ),
      ].map((node) => node.textContent),
    ).toEqual([
      'Find any change by its words.',
      'Easier on the eyes at night.',
    ]);
  });

  it('keeps the search and the kind filter on one line, the search giving way', () => {
    draw(RELEASES, '1.2.0');

    const filters = container.querySelector('[data-slot="changelog-filters"]')!;
    expect(filters.className.split(' ')).not.toContain('flex-wrap');
    const search = filters.firstElementChild!;
    expect(search.className.split(' ')).toContain('min-w-0');
    expect(search.className.split(' ')).toContain('flex-1');
    const selects = container.querySelector('[data-slot="changelog-selects"]')!;
    expect(selects.className.split(' ')).toContain('shrink-0');
    expect(
      selects.querySelector('[aria-label="Kind of change"]')?.textContent,
    ).toBe('All');
  });

  it('shows the newest versions first and the older ones a page at a time', () => {
    draw(manyReleases(CHANGELOG_PAGE + 5), null);

    expect(versions()).toHaveLength(CHANGELOG_PAGE);
    expect(versions()[0]).toBe(`Version 1.${CHANGELOG_PAGE + 5}.0`);

    act(() => button('Show older')!.click());

    expect(versions()).toHaveLength(CHANGELOG_PAGE + 5);
    expect(button('Show older')).toBeUndefined();
  });

  it('finds a version far down the list by its number', () => {
    draw(manyReleases(CHANGELOG_PAGE * 4), null);
    expect(versions()).not.toContain('Version 1.3.0');

    type('1.3.0');

    expect(versions()).toContain('Version 1.3.0');
  });

  const field = (): HTMLInputElement =>
    container.querySelector('input[aria-label="Search the changelog"]')!;

  const suggested = (): (string | null)[] =>
    [
      ...container.querySelectorAll(
        '[data-slot="changelog-versions"] [role="option"]',
      ),
    ].map((option) => option.textContent);

  function key(name: string): void {
    act(() => {
      field().dispatchEvent(
        new KeyboardEvent('keydown', {
          key: name,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }

  it('offers the versions by month with their dates, and shows alone the one pressed', () => {
    draw(
      [
        ...RELEASES,
        ...manyReleases(CHANGELOG_PAGE * 2).filter(
          ({ version }) => version !== '1.1.0' && version !== '1.2.0',
        ),
      ],
      null,
    );
    expect(suggested()).toEqual([]);

    act(() => field().click());
    const list = container.querySelector('[data-slot="changelog-versions"]')!;
    expect(
      [...list.querySelectorAll('[role="group"]')].map((group) =>
        group.getAttribute('aria-label'),
      ),
    ).toEqual(['March 2026', 'February 2026', 'January 2026']);
    expect(suggested()[0]).toBe('1.2.0Mar 2, 2026');

    const far = [...list.querySelectorAll<HTMLElement>('[role="option"]')].at(
      -1,
    )!;
    act(() => far.click());

    expect(field().value).toBe('1.3.0');
    expect(versions()).toEqual(['Version 1.3.0']);
    expect(suggested()).toEqual([]);
  });

  it('narrows the versions by number, month or date, and offers none for other words', () => {
    draw(RELEASES, null);
    act(() => field().click());

    for (const text of ['1.1', 'feb', 'february', 'feb 1', '2026-02']) {
      type(text);
      expect(suggested(), text).toEqual(['1.1.0Feb 1, 2026']);
    }
    type('dialog');
    expect(suggested()).toEqual([]);
    expect(field().getAttribute('aria-expanded')).toBe('false');
  });

  it('picks a version with the arrows and Enter, and Escape closes only the list', () => {
    draw(RELEASES, null);
    act(() => field().click());
    key('ArrowDown');
    key('ArrowDown');
    expect(
      container
        .querySelector('[role="option"][aria-selected="true"]')
        ?.getAttribute('id'),
    ).toBe(field().getAttribute('aria-activedescendant'));
    key('Enter');
    expect(versions()).toEqual(['Version 1.1.0']);

    type('');
    expect(suggested()).toHaveLength(2);
    const above = vi.fn();
    document.addEventListener('keydown', above);
    key('Escape');
    document.removeEventListener('keydown', above);
    expect(above).not.toHaveBeenCalled();
    expect(suggested()).toEqual([]);
    expect(versions()).toEqual(['Version 1.2.0', 'Version 1.1.0']);
  });

  it('keeps the words typed when Enter comes before any arrow', () => {
    draw(RELEASES, null);
    act(() => field().click());
    type('1.');
    key('Enter');

    expect(field().value).toBe('1.');
    expect(suggested()).toEqual([]);
  });

  it('offers only the versions that hold the chosen kind of change', async () => {
    draw(RELEASES, null);
    await choose('Kind of change', 'New');
    act(() => field().click());

    expect(suggested()).toEqual(['1.2.0Mar 2, 2026']);
  });

  it('cuts a long version to its first lines, and opens every change on the press', () => {
    const texts = Array.from(
      { length: CARD_LINES + 3 },
      (_, index) => `Change ${index}`,
    );
    draw(
      [
        {
          version: '2.0.0',
          date: '2026-05-01',
          sections: [{ kind: 'new', entries: texts.map((text) => ({ text })) }],
        },
      ],
      null,
    );

    expect(container.querySelectorAll('li[data-kind]')).toHaveLength(
      CARD_LINES,
    );
    act(() => button(`Show all ${CARD_LINES + 3} changes`)!.click());

    expect(
      document.querySelectorAll('[data-slot="changelog-full-note"] li'),
    ).toHaveLength(CARD_LINES + 3);
  });

  it('shows every line that matches a search, past what a card holds at rest', () => {
    draw(
      [
        {
          version: '2.0.0',
          date: null,
          sections: [
            {
              kind: 'new',
              entries: Array.from({ length: CARD_LINES + 3 }, (_, index) => ({
                text: `Chat ${index}`,
              })),
            },
          ],
        },
      ],
      null,
    );

    type('chat');

    expect(container.querySelectorAll('li[data-kind]')).toHaveLength(
      CARD_LINES + 3,
    );
  });

  it('narrows the list to one kind of change from its menu', async () => {
    draw(RELEASES, null);

    await choose('Kind of change', 'New');

    expect(versions()).toEqual(['Version 1.2.0']);
    expect(container.textContent).not.toContain('Keep the dialog open');
  });

  it('says so when the build carries no changelog, and when nothing matches', () => {
    draw([], null);
    expect(container.textContent).toBe('This build carries no changelog.');

    draw(RELEASES, null);
    type('zzz');

    expect(container.textContent).toContain('No changes match.');
  });
});

describe('seenBoundary', () => {
  const at = (version: string | null): ChangelogRelease => ({
    version,
    date: null,
    sections: [],
  });
  const NEWEST_FIRST = [at('1.3.0'), at('1.2.0'), at('1.1.0')];

  it('places the rule above the first release already seen, under newer ones', () => {
    expect(seenBoundary(NEWEST_FIRST, '1.1.0')).toBe(2);
    expect(seenBoundary(NEWEST_FIRST, '1.2.0')).toBe(1);
  });

  it('draws nothing when no release is seen yet, all are seen, or no record exists', () => {
    expect(seenBoundary(NEWEST_FIRST, '1.0.0')).toBe(-1);
    expect(seenBoundary(NEWEST_FIRST, '1.3.0')).toBe(-1);
    expect(seenBoundary(NEWEST_FIRST, null)).toBe(-1);
  });

  it('counts a release not shipped yet as new', () => {
    expect(seenBoundary([at(null), at('1.2.0')], '1.2.0')).toBe(1);
  });
});

describe('ChangelogPage seen rule', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('draws the rule between the versions seen and the new ones', () => {
    act(() =>
      root.render(
        <ChangelogPage
          releases={RELEASES}
          current={null}
          seenThrough="1.1.0"
        />,
      ),
    );

    const rule = container.querySelector('[data-slot="changelog-seen"]');
    expect(rule?.textContent).toContain('You have seen everything below');
    expect(rule?.previousElementSibling?.getAttribute('aria-label')).toBe(
      'Version 1.2.0',
    );
    expect(rule?.nextElementSibling?.getAttribute('aria-label')).toBe(
      'Version 1.1.0',
    );
  });

  it('draws no rule without a record of what was seen', () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current={null} />),
    );

    expect(container.querySelector('[data-slot="changelog-seen"]')).toBeNull();
  });
});

describe('ChangelogPage with release notes and betas', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const NOTED: ChangelogRelease = {
    version: '1.3.0',
    date: '2026-04-01',
    notes: 'Release **summary** with channels.',
    noteImages: [],
    sections: [
      { kind: 'new', entries: [{ text: 'Channels', description: 'Beta.' }] },
    ],
  };
  const BETAS: ChangelogRelease[] = [
    {
      version: '1.3.1-beta.2',
      date: '2026-04-03',
      prerelease: true,
      sections: [{ kind: 'fixed', entries: [{ text: 'Beta two fix' }] }],
    },
    {
      version: '1.3.1-beta.1',
      date: '2026-04-02',
      prerelease: true,
      sections: [{ kind: 'improved', entries: [{ text: 'Beta one' }] }],
    },
  ];

  const versions = (): (string | null)[] =>
    [...container.querySelectorAll('[data-slot="changelog-release"]')].map(
      (node) => node.getAttribute('aria-label'),
    );

  function type(text: string): void {
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search the changelog"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('mounts a version’s pictures only once its note is opened', () => {
    const picture =
      'file:///Applications/Geniro.app/Contents/Resources/app.asar/out/renderer/assets/row-1a2b.png';
    act(() =>
      root.render(
        <ChangelogPage
          releases={[
            {
              ...NOTED,
              notes: `Release **summary**.\n\n![The row](<${picture}>)`,
              noteImages: [picture],
            },
          ]}
          current={null}
        />,
      ),
    );
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('[data-slot="release-note"]')).toBeNull();

    act(() =>
      [...container.querySelectorAll('button')]
        .find((candidate) =>
          candidate.textContent?.startsWith('Read the full note'),
        )!
        .click(),
    );

    expect(
      document
        .querySelector('[data-slot="release-note-image"]')
        ?.getAttribute('src'),
    ).toBe(picture);
  });

  it('lists the noted release and the older ones together, newest first', () => {
    act(() =>
      root.render(
        <ChangelogPage releases={[NOTED, ...RELEASES]} current="1.3.0" />,
      ),
    );

    expect(versions()).toEqual([
      'Version 1.3.0',
      'Version 1.2.0',
      'Version 1.1.0',
    ]);
    act(() =>
      [...container.querySelectorAll('button')]
        .find((candidate) =>
          candidate.textContent?.startsWith('Read the full note'),
        )!
        .click(),
    );
    expect(
      document.querySelector('[data-slot="release-note"]')?.textContent,
    ).toBe('Release summary with channels.');
  });

  it('searches the note and every release alike', () => {
    act(() =>
      root.render(
        <ChangelogPage releases={[NOTED, ...RELEASES]} current="1.3.0" />,
      ),
    );

    type('summary');
    expect(versions()).toEqual(['Version 1.3.0']);

    type('dialog');
    expect(versions()).toEqual(['Version 1.2.0']);
    expect(container.textContent).toContain('1 matching change in 1 version');
  });

  it('draws a Beta block on top on a beta, with every change since the last stable by kind', () => {
    act(() =>
      root.render(
        <ChangelogPage
          releases={[...BETAS, NOTED, ...RELEASES]}
          current="1.3.1-beta.2"
        />,
      ),
    );

    const beta = container.querySelector('[data-slot="changelog-beta"]')!;
    expect(beta.querySelector('h3')?.textContent).toBe('Beta 1.3.1-beta.2');
    expect(beta.textContent).toContain('Changes since 1.3.0');
    expect(
      [...beta.querySelectorAll('li[data-kind]')].map((line) =>
        line.getAttribute('data-kind'),
      ),
    ).toEqual(['improved', 'fixed']);
    expect(versions()).not.toContain('Version 1.3.1-beta.1');
  });

  it('draws no Beta block on a stable build', () => {
    expect(changelogParts([...BETAS, NOTED], '1.3.0').beta).toBeNull();
  });

  it('gives a card to every stable release, the betas standing apart', () => {
    expect(changelogParts([...BETAS, ...RELEASES], '1.2.0').releases).toEqual(
      RELEASES,
    );
  });
});
