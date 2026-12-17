// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangelogRelease } from '../../shared/changelog';
import { WhatsNewDialog } from './whats-new-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const RELEASES: ChangelogRelease[] = [
  {
    version: '1.3.0',
    date: '2026-03-01',
    sections: [
      {
        kind: 'new',
        entries: [{ text: 'Third', description: 'Why it helps.' }],
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-02-01',
    sections: [{ kind: 'fixed', entries: [{ text: 'Second' }] }],
  },
];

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

function button(label: string): HTMLButtonElement {
  return [...document.querySelectorAll('button')].find(
    (node) => node.textContent === label,
  )!;
}

function entryLines(): string[] {
  return [
    ...document.querySelectorAll('[data-slot="changelog-digest"] li'),
  ].map((node) => node.textContent ?? '');
}

describe('WhatsNewDialog', () => {
  it('heads the list with the range from the last seen version to the running one', () => {
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={RELEASES}
          since="1.1.0"
          current="1.3.0"
          onClose={() => undefined}
          onOpenFullChangelog={() => undefined}
        />,
      ),
    );

    const range = document.querySelector('[data-slot="whats-new-range"]');
    expect(range?.textContent).toContain('1.1.0');
    expect(range?.textContent).toContain('1.3.0');
    expect(range?.textContent).toContain('You updated from 1.1.0 to 1.3.0');
  });

  it('shows every release’s changes as one list, each tagged with its release and described, no cards', () => {
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={RELEASES}
          since="1.1.0"
          current="1.3.0"
          onClose={() => undefined}
          onOpenFullChangelog={() => undefined}
        />,
      ),
    );

    expect(
      document.querySelectorAll('[data-slot="changelog-digest"]'),
    ).toHaveLength(1);
    expect(
      document.querySelector('[data-slot="changelog-release"]'),
    ).toBeNull();
    expect(entryLines()).toEqual(['ThirdWhy it helps.1.3.0', 'Second1.2.0']);
    expect(
      document.querySelector('[data-slot="changelog-entry-marker"]'),
    ).toBeNull();
    expect(
      document.querySelector('[data-slot="changelog-entry-description"]')
        ?.textContent,
    ).toBe('Why it helps.');
  });

  it('is a centred 680px card whose changes scroll alone, with the range and the buttons held in view', () => {
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={RELEASES}
          since="1.1.0"
          current="1.3.0"
          onClose={() => undefined}
          onOpenFullChangelog={() => undefined}
        />,
      ),
    );

    const card = document.querySelector('[role="dialog"] > div[tabindex]');
    expect(card?.classList.contains('max-w-[680px]')).toBe(true);
    const range = document.querySelector('[data-slot="whats-new-range"]');
    expect(range?.classList.contains('sticky')).toBe(true);
    const body = document.querySelector('[data-slot="whats-new-body"]');
    expect(
      body?.querySelector('[data-slot="changelog-digest"]'),
    ).not.toBeNull();
    expect(body?.querySelector('[data-slot="whats-new-range"]')).toBeNull();
    const buttons = [...document.querySelectorAll('button')].find(
      (node) => node.textContent === 'Got it',
    )?.parentElement;
    expect(buttons?.classList.contains('sticky')).toBe(true);
  });

  it('names only the running version when the profile had none recorded', () => {
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={RELEASES.slice(0, 1)}
          since={null}
          current="1.3.0"
          onClose={() => undefined}
          onOpenFullChangelog={() => undefined}
        />,
      ),
    );

    const range = document.querySelector('[data-slot="whats-new-range"]');
    expect(range?.textContent).toBe('1.3.0What changed in this version.');
    expect(entryLines()).toEqual(['ThirdWhy it helps.']);
  });

  it('draws each kind as its tag: icon in its hue on the soft fill, word in ink', () => {
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={RELEASES}
          since="1.1.0"
          current="1.3.0"
          onClose={() => undefined}
          onOpenFullChangelog={() => undefined}
        />,
      ),
    );

    const tag = document.querySelector<HTMLElement>(
      '[data-kind="new"] h4 [data-slot="tag"]',
    );
    expect(tag).not.toBeNull();
    expect(tag!.className).toContain('bg-info-soft');
    expect(tag!.className).toContain('text-foreground');
    expect(tag!.querySelector('.text-info svg, svg.text-info')).not.toBeNull();
  });

  it('closes on Got it and opens the full changelog on its button', () => {
    const onClose = vi.fn();
    const onOpenFullChangelog = vi.fn();
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={RELEASES.slice(0, 1)}
          since="1.2.0"
          current="1.3.0"
          onClose={onClose}
          onOpenFullChangelog={onOpenFullChangelog}
        />,
      ),
    );

    act(() => button('Got it').click());
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => button('Full changelog').click());
    expect(onOpenFullChangelog).toHaveBeenCalledTimes(1);
  });

  it('shows a stable release note on top, its changes folded by kind with counts, Internal left out', () => {
    const noted: ChangelogRelease = {
      version: '1.4.0',
      date: '2026-04-01',
      notes:
        'The **big** one.\n\n![Row](./assets/row.png)\n\n![Gone](./assets/gone.png)',
      noteImages: ['./assets/row.png'],
      sections: [
        { kind: 'new', entries: [{ text: 'Channels', description: 'Beta.' }] },
        { kind: 'fixed', entries: [{ text: 'One' }, { text: 'Two' }] },
        { kind: 'internal', entries: [{ text: 'CI' }] },
      ],
    };
    act(() =>
      root.render(
        <WhatsNewDialog
          open
          releases={[noted, ...RELEASES]}
          since="1.1.0"
          current="1.4.0"
          onClose={vi.fn()}
          onOpenFullChangelog={vi.fn()}
        />,
      ),
    );

    const note = document.querySelector('[data-slot="release-note"]')!;
    expect(note.textContent).toContain('The big one.');
    expect(
      note
        .querySelector('[data-slot="release-note-image"]')
        ?.getAttribute('src'),
    ).toBe('./assets/row.png');
    expect(
      note.querySelector('[data-slot="release-note-missing-image"]')
        ?.textContent,
    ).toBe('Gone');

    const changes = document.querySelector('[data-slot="release-changes"]')!;
    expect(changes.querySelector('h4')?.textContent).toBe(
      'All changes in 1.4.0',
    );
    const folds = [...changes.querySelectorAll('button[aria-expanded]')];
    expect(folds.map((b) => b.textContent)).toEqual(['New1', 'Fixed2']);
    expect(
      folds.every((b) => b.getAttribute('aria-expanded') === 'false'),
    ).toBe(true);

    act(() => (folds[1] as HTMLButtonElement).click());
    expect(folds[1]!.getAttribute('aria-expanded')).toBe('true');
    expect(
      [...changes.querySelectorAll('[data-kind="fixed"] li')].map(
        (li) => li.textContent,
      ),
    ).toEqual(['One', 'Two']);

    // The older releases, which have no note, read as before, under the
    // heading Settings → What's new folds them under.
    expect(
      [...document.querySelectorAll('[data-slot="whats-new-body"] h3')].map(
        (h) => h.textContent,
      ),
    ).toContain('Earlier releases');
    expect(entryLines()).toEqual(['ThirdWhy it helps.1.3.0', 'Second1.2.0']);
  });
});
