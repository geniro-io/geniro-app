// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  inboxStoreOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { mountRoots } from '../__tests__/mount-into-document';
import { ATTENTION_CHIP_CLASS } from '../components/attention-chip';
import { WaitingStatus } from './waiting-status';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(
  overrides: InboxViewOverrides,
  onJump = vi.fn(),
  compact = false,
): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  ({ root, container: host } = openRoot());
  act(() => {
    root?.render(
      <WaitingStatus
        store={inboxStoreOf(overrides)}
        onJump={onJump}
        compact={compact}
      />,
    );
  });
  return host;
}

const openRoot = mountRoots();

const button = (view: HTMLElement): HTMLButtonElement | null =>
  view.querySelector<HTMLButtonElement>('[data-slot="waiting-status"]');

const total = (view: HTMLElement): string | null | undefined =>
  view.querySelector('[data-slot="waiting-total"]')?.textContent;

const needs = (needsYou: number): InboxViewOverrides => ({
  counts: { needsYou, questions: needsYou },
});

describe('WaitingStatus', () => {
  it('says how many things need you, in the attention colour', () => {
    const view = render(needs(7));

    expect(total(view)).toBe('7 need you');
    expect(
      ATTENTION_CHIP_CLASS.split(' ').every((name) =>
        button(view)?.classList.contains(name),
      ),
    ).toBe(true);
    expect(total(render(needs(1)))).toBe('1 needs you');
  });

  it('draws nothing at zero, before every source answered, or when one failed', () => {
    expect(button(render(needs(0)))).toBeNull();
    expect(button(render({ ...needs(3), loaded: false }))).toBeNull();
    expect(
      button(render({ ...needs(3), failure: 'daemon is gone' })),
    ).toBeNull();
  });

  it('jumps on a press, in the phone header too', () => {
    for (const compact of [false, true]) {
      const onJump = vi.fn();
      const view = render(needs(1), onJump, compact);
      act(() => button(view)?.click());
      expect(onJump).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps the chord and the words off the phone header, which shows only the figure', () => {
    const view = render(
      {
        counts: {
          needsYou: 2,
          questions: 1,
          finished: 1,
          later: 3,
          reviews: 2,
        },
      },
      vi.fn(),
      true,
    );

    expect(total(view)).toBe('2');
    expect(button(view)?.querySelector('kbd')).toBeNull();
    expect(button(view)?.getAttribute('aria-label')).toBe(
      '2 need you: 1 question · 1 finished · 3 can wait: 1 finished, 2 reviews. Open the most urgent',
    );
  });
});
