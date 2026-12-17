// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangelogRelease } from '../../shared/changelog';
import {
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

  it('keeps a whole release when the query names its version', () => {
    expect(filterReleases(RELEASES, '1.2.0', null)).toEqual([RELEASES[0]]);
  });
});

describe('ChangelogPage', () => {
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

  const versions = (): (string | null)[] =>
    [...container.querySelectorAll('[data-slot="changelog-release"]')].map(
      (node) => node.getAttribute('aria-label'),
    );

  it('marks the running version and narrows the list as the user types', () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current="1.1.0" />),
    );

    const current = container.querySelector('[aria-label="Version 1.1.0"]');
    expect(current?.textContent).toContain('this app');

    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search the changelog"]',
    )!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      setter.call(input, 'dialog');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(versions()).toEqual(['Version 1.2.0']);
    expect(container.textContent).toContain('1 matching change in 1 version');
  });

  it('draws a feature’s description under its line', () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current="1.2.0" />),
    );

    expect(
      [
        ...container.querySelectorAll(
          '[data-slot="changelog-entry-description"]',
        ),
      ].map((node) => node.textContent),
    ).toEqual([
      'Find any change by its words.',
      'Easier on the eyes at night.',
    ]);
  });

  it('puts the kind filter and the version jump in one row of their own', () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current="1.2.0" />),
    );

    const row = container.querySelector('[data-slot="changelog-selects"]')!;
    expect(row.querySelector('[aria-label="Kind of change"]')).not.toBeNull();
    expect(row.querySelector('[aria-label="Jump to version"]')).not.toBeNull();
    expect(row.className.split(' ')).toContain('flex');
    expect(row.className).not.toContain('flex-col');
    expect(
      row.contains(
        container.querySelector('input[aria-label="Search the changelog"]'),
      ),
    ).toBe(false);
  });

  it('keeps the search and both filters on one line, the search giving way', () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current="1.2.0" />),
    );

    const filters = container.querySelector('[data-slot="changelog-filters"]')!;
    expect(filters.className.split(' ')).not.toContain('flex-wrap');
    const search = filters.firstElementChild!;
    expect(search.className.split(' ')).toContain('min-w-0');
    expect(search.className.split(' ')).toContain('flex-1');
    expect(
      container
        .querySelector('[data-slot="changelog-selects"]')!
        .className.split(' '),
    ).toContain('shrink-0');
  });

  it('shows the kind filter as "All" on a phone and hides the version jump below sm', () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current="1.2.0" />),
    );

    const row = container.querySelector('[data-slot="changelog-selects"]')!;
    const jump = row.lastElementChild;
    expect(jump?.className).toContain('max-sm:hidden');
    expect(
      jump?.querySelector('[aria-label="Jump to version"]'),
    ).not.toBeNull();
    const kind = row.querySelector('[aria-label="Kind of change"]')!;
    expect(kind.querySelector('[class~="sm:hidden"]')?.textContent).toBe('All');
    expect(kind.querySelector('[class~="max-sm:hidden"]')?.textContent).toBe(
      'All changes',
    );
  });

  it('shows the newest releases first and the rest behind Show all', () => {
    const releases = manyReleases(CHANGELOG_PAGE + 5);
    act(() =>
      root.render(<ChangelogPage releases={releases} current={null} />),
    );

    expect(versions()).toHaveLength(CHANGELOG_PAGE);
    expect(versions()[0]).toBe(`Version 1.${CHANGELOG_PAGE + 5}.0`);

    const showAll = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.startsWith('Show all'),
    )!;
    act(() => showAll.click());

    expect(versions()).toHaveLength(CHANGELOG_PAGE + 5);
  });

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

  it('jumps to a version behind Show all by revealing it and scrolling to its card', async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    try {
      const releases = manyReleases(CHANGELOG_PAGE + 5);
      act(() =>
        root.render(<ChangelogPage releases={releases} current={null} />),
      );

      await choose('Jump to version', '1.1.0');

      expect(versions()).toHaveLength(CHANGELOG_PAGE + 5);
      expect(scrolled.map((element) => element.id)).toEqual(['release-1.1.0']);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('narrows the list to one kind of change from its menu', async () => {
    act(() =>
      root.render(<ChangelogPage releases={RELEASES} current={null} />),
    );

    await choose('Kind of change', 'New');

    expect(versions()).toEqual(['Version 1.2.0']);
    expect(container.textContent).not.toContain('Keep the dialog open');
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

  it('shows a noted release open with its note, and folds the older releases under Earlier releases', () => {
    act(() =>
      root.render(
        <ChangelogPage releases={[NOTED, ...RELEASES]} current="1.3.0" />,
      ),
    );

    expect(versions()).toEqual(['Version 1.3.0']);
    expect(
      container.querySelector('[data-slot="release-note"]')?.textContent,
    ).toBe('Release summary with channels.');
    const fold = container.querySelector<HTMLButtonElement>(
      '[data-slot="changelog-earlier"] > button',
    )!;
    expect(fold.textContent).toBe('Earlier releases2');
    expect(fold.getAttribute('aria-expanded')).toBe('false');

    act(() => fold.click());
    expect(versions()).toEqual([
      'Version 1.3.0',
      'Version 1.2.0',
      'Version 1.1.0',
    ]);
  });

  it('searches the note and the earlier releases alike, opening the fold while it narrows', () => {
    act(() =>
      root.render(
        <ChangelogPage releases={[NOTED, ...RELEASES]} current="1.3.0" />,
      ),
    );

    type('summary');
    expect(versions()).toEqual(['Version 1.3.0']);

    type('dialog');
    expect(versions()).toEqual(['Version 1.2.0']);
    expect(
      container
        .querySelector('[data-slot="changelog-earlier"] > button')
        ?.getAttribute('aria-expanded'),
    ).toBe('true');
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
      [...beta.querySelectorAll('section[data-kind]')].map((s) =>
        s.getAttribute('data-kind'),
      ),
    ).toEqual(['improved', 'fixed']);
    expect(versions()).not.toContain('Version 1.3.1-beta.1');
  });

  it('draws no Beta block on a stable build', () => {
    expect(changelogParts([...BETAS, NOTED], '1.3.0').beta).toBeNull();
  });

  it('keeps the page as it was while no release has a note', () => {
    const parts = changelogParts(RELEASES, '1.2.0');
    expect(parts.noted).toEqual([]);
    expect(parts.earlier).toEqual(RELEASES);
  });
});
