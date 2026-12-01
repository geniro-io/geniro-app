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
});
