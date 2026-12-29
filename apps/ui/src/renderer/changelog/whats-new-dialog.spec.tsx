// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangelogRelease } from '../../shared/changelog';
import { WhatsNewDialog } from './whats-new-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const release = (
  version: string,
  notes: string | undefined,
  noteImages: string[] = [],
): ChangelogRelease => ({
  version,
  date: '2026-04-01',
  notes,
  noteImages,
  sections: [
    { kind: 'fixed', entries: [{ text: `**Small:** fix of ${version}` }] },
  ],
});

const NEWER = release(
  '1.4.0',
  'A lead.\n\n## Highlights\n\n### Talk to your agents\nPress the microphone. Nothing is sent.\n\n![Row](./assets/row.png)\n\n### Goals\nGive a goal.\n\n![Goals](./assets/goals.png)',
  ['./assets/row.png', './assets/goals.png'],
);
const OLDER = release(
  '1.3.0',
  'A lead.\n\n## Highlights\n\n### Linked files\nOpen a file.\n\n![Files](./assets/files.png)',
  ['./assets/files.png'],
);
const PATCH = release('1.4.1', 'Only a lead.');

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

function render(...releases: ChangelogRelease[]) {
  const onClose = vi.fn();
  const onOpenFullChangelog = vi.fn();
  act(() =>
    root.render(
      <WhatsNewDialog
        open
        releases={releases}
        changes={23}
        current="1.4.1"
        onClose={onClose}
        onOpenFullChangelog={onOpenFullChangelog}
      />,
    ),
  );
  return { onClose, onOpenFullChangelog };
}

const content = (): HTMLElement =>
  document.querySelector<HTMLElement>('[data-slot="whats-new"]')!;
const texts = (selector: string): (string | null)[] =>
  [...content().querySelectorAll(selector)].map((node) => node.textContent);
const pictures = (): (string | null)[] =>
  [...content().querySelectorAll('img')].map((node) =>
    node.getAttribute('src'),
  );

function press(label: string): void {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent === label,
  );
  act(() => button!.click());
}

describe('WhatsNewDialog', () => {
  it('shows every highlight of every missed release in full, newest first, nothing folded and no patch line in the way', () => {
    render(PATCH, NEWER, OLDER);

    expect(texts('h3')).toEqual([
      'Talk to your agents',
      'Goals',
      'Linked files',
    ]);
    expect(pictures()).toEqual([
      './assets/row.png',
      './assets/goals.png',
      './assets/files.png',
    ]);
    expect(content().textContent).toContain(
      'Press the microphone. Nothing is sent.',
    );
    expect(texts('header')).toEqual(['1.4.0Apr 1, 2026', '1.3.0Apr 1, 2026']);
    expect(content().querySelector('details, [aria-expanded]')).toBeNull();
    expect(content().textContent).not.toContain('fix of');
  });

  it('names no version over the only release it shows', () => {
    render(PATCH, NEWER);

    expect(texts('h3')).toEqual(['Talk to your agents', 'Goals']);
    expect(texts('header')).toEqual([]);
  });

  it('lists the small changes when no release has a highlight', () => {
    render(PATCH, release('1.4.0', undefined));

    expect(texts('li')).toEqual(['Small: fix of 1.4.1', 'Small: fix of 1.4.0']);
  });

  it('leads to all the changes by their number, and closes on Got it', () => {
    const { onClose, onOpenFullChangelog } = render(NEWER);

    press('All 23 changes');
    expect(onOpenFullChangelog).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    press('Got it');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens with the focus on the text, so the keys scroll it and none of them presses a button', () => {
    render(NEWER);

    expect(document.activeElement).toBe(content());
  });

  it('never fetches a picture the build did not carry', () => {
    render({ ...NEWER, noteImages: ['./assets/goals.png'] });

    expect(pictures()).toEqual(['./assets/goals.png']);
    expect(document.body.textContent).toContain('Press the microphone.');
  });
});
