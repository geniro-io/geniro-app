// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangelogRelease } from '../../shared/changelog';
import { WhatsNewDialog } from './whats-new-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const NOTED: ChangelogRelease = {
  version: '1.4.0',
  date: '2026-04-01',
  notes:
    'A lead.\n\n## Highlights\n\n### Talk to your agents\nPress the microphone.\n\n![Row](./assets/row.png)',
  noteImages: ['./assets/row.png'],
  sections: [{ kind: 'new', entries: [{ text: 'Dictation' }] }],
};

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

function render(release: ChangelogRelease) {
  const onClose = vi.fn();
  const onOpenFullChangelog = vi.fn();
  act(() =>
    root.render(
      <WhatsNewDialog
        open
        releases={[release]}
        changes={23}
        current="1.4.0"
        onClose={onClose}
        onOpenFullChangelog={onOpenFullChangelog}
      />,
    ),
  );
  return { onClose, onOpenFullChangelog };
}

const picture = (): string | null | undefined =>
  document
    .querySelector('[data-slot="whats-new-picture"]')
    ?.getAttribute('src');

function press(label: string): void {
  const button = [...document.querySelectorAll('button')].find(
    (node) => node.textContent === label,
  );
  act(() => button!.click());
}

describe('WhatsNewDialog', () => {
  it('shows one highlight with its picture, and leads to all the changes by their number', () => {
    const { onClose, onOpenFullChangelog } = render(NOTED);

    expect(
      document.querySelector('[data-slot="whats-new"] h3')?.textContent,
    ).toBe('Talk to your agents');
    expect(picture()).toBe('./assets/row.png');

    press('All 23 changes');
    expect(onOpenFullChangelog).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    press('Got it');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never fetches a picture the build did not carry', () => {
    render({ ...NOTED, noteImages: [] });

    expect(document.querySelector('[data-slot="whats-new"] img')).toBeNull();
    expect(document.body.textContent).toContain('Press the microphone.');
  });
});
