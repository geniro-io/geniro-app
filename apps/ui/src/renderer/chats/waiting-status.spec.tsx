// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  inboxStoreOf,
  type InboxViewOverrides,
} from '../__fixtures__/inbox-store';
import { mountRoots } from '../__tests__/mount-into-document';
import type { InboxWait } from '../command-center/inbox-words';
import { ATTENTION_CHIP_CLASS } from '../components/attention-chip';
import { WaitingStatus } from './waiting-status';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const openRoot = mountRoots();

function mount(element: React.ReactNode): HTMLDivElement {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  ({ root, container: host } = openRoot());
  act(() => {
    root?.render(element);
  });
  return host;
}

function render(
  overrides: InboxViewOverrides,
  onOpenThread = vi.fn(),
  onOpenCard = vi.fn(),
): HTMLDivElement {
  return mount(
    <WaitingStatus
      store={inboxStoreOf(overrides)}
      onOpenThread={onOpenThread}
      onOpenCard={onOpenCard}
    />,
  );
}

const button = (view: HTMLElement): HTMLButtonElement | null =>
  view.querySelector<HTMLButtonElement>(
    '[data-slot="waiting-status"] > button',
  );

const rows = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('[data-slot="waiting-row"]'),
];

const total = (view: HTMLElement): string | null | undefined =>
  view.querySelector('[data-slot="waiting-total"]')?.textContent;

const needs = (needsYou: number): InboxViewOverrides => ({
  counts: { needsYou, questions: needsYou },
});

const wait = (key: string, chatRunId: string | null): InboxWait => ({
  key,
  kind: chatRunId === null ? 'item' : 'question',
  chatRunId,
  title: key,
  line: `${key} line`,
  at: null,
  still: null,
});

const TWO: InboxViewOverrides = {
  ...needs(2),
  waits: [
    { ...wait('request:t1:q1', 't1'), startedFrom: 'slack' },
    wait('item:i1', null),
  ],
};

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

  it('lists what it counts on a press: a row opens its chat, or its card where no chat answers it, and the foot opens Needs you', () => {
    const onOpenThread = vi.fn();
    const onOpenCard = vi.fn();
    const view = render(TWO, onOpenThread, onOpenCard);
    expect(button(view)?.getAttribute('title')).toBeNull();

    act(() => button(view)?.click());
    expect(
      rows().map(
        (row) => row.querySelector('[data-slot="source-mark"]') !== null,
      ),
    ).toEqual([true, false]);
    act(() => rows()[0]!.click());
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('t1');
    expect(rows()).toHaveLength(0);

    act(() => button(view)?.click());
    act(() => rows()[1]!.click());
    expect(onOpenCard).toHaveBeenLastCalledWith('item:i1');

    act(() => button(view)?.click());
    act(() =>
      document
        .querySelector<HTMLButtonElement>('[data-slot="waiting-open-all"]')!
        .click(),
    );
    expect(onOpenCard).toHaveBeenLastCalledWith(null);
  });

  it('stays open as the keyboard moves into a row, and Escape closes it for good', () => {
    const view = render(TWO);
    const press = (key: string): void => {
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true }),
        );
      });
    };
    press('Tab');
    act(() => button(view)?.focus());
    press('Tab');
    act(() => rows()[0]!.focus());
    act(() => {
      vi.useFakeTimers();
      vi.runAllTimers();
      vi.useRealTimers();
    });
    expect(rows()).toHaveLength(2);

    press('Escape');
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(button(view));
  });

  it('jumps to the most urgent on a press in the phone header, which shows only the figure', () => {
    const onJump = vi.fn();
    const view = mount(
      <WaitingStatus
        compact
        store={inboxStoreOf({
          counts: {
            needsYou: 2,
            questions: 2,
            later: 3,
            finished: 1,
            reviews: 2,
          },
        })}
        onJump={onJump}
      />,
    );
    const phone = view.querySelector<HTMLButtonElement>(
      '[data-slot="waiting-status"]',
    )!;

    expect(total(view)).toBe('2');
    expect(phone.querySelector('kbd')).toBeNull();
    expect(phone.getAttribute('aria-label')).toBe(
      '2 need you: 2 questions · 3 can wait: 1 finished, 2 reviews. Open the most urgent',
    );
    act(() => phone.click());
    expect(onJump).toHaveBeenCalledTimes(1);
  });
});

describe('WaitingStatus on a thread that is still working', () => {
  it('says so before what is to be decided', () => {
    const view = render({
      ...needs(1),
      waits: [
        {
          ...wait('finished:t1', 't1'),
          kind: 'decision',
          line: 'Try the build.',
          still: {
            status: 'running',
            words: 'Still working',
            short: 'Still working',
          },
        },
      ],
    });

    act(() => button(view)?.click());

    expect(rows()[0]?.textContent).toContain('Still working · Try the build.');
  });
});
