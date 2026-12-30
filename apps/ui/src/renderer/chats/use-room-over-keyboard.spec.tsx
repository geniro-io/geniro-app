// @vitest-environment jsdom
import { act, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { shareRoom, useRoomOverKeyboard } from './use-room-over-keyboard';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const total = ({ draft, blocks }: { draft: number; blocks: number[] }) =>
  draft + blocks.reduce((sum, height) => sum + height, 0);

describe('shareRoom', () => {
  const LINE = 24;
  const queue = (height: number) => ({ height, kept: 110 });

  it('cuts nothing while all of it fits', () => {
    expect(
      shareRoom({
        room: 263,
        draft: 24,
        line: LINE,
        panels: 58,
        blocks: [queue(49)],
      }),
    ).toEqual({ draft: 24, panels: true, blocks: [49] });
  });

  it('cuts the queue before it touches the draft or the panels', () => {
    expect(
      shareRoom({
        room: 263,
        draft: 24,
        line: LINE,
        panels: 108,
        blocks: [queue(313)],
      }),
    ).toEqual({ draft: 24, panels: true, blocks: [131] });
  });

  it('takes the panels away for a long draft and gives the queue what they leave', () => {
    expect(
      shareRoom({
        room: 263,
        draft: 190,
        line: LINE,
        panels: 108,
        blocks: [queue(313)],
      }),
    ).toEqual({ draft: 120, panels: false, blocks: [143] });
  });

  it.each([
    ['a small phone', 185],
    ['a phone on its side', 60],
  ])('never hands out more than there is on %s', (_, room) => {
    const shared = shareRoom({
      room,
      draft: 190,
      line: LINE,
      panels: 58,
      blocks: [queue(150), queue(313)],
    });

    expect(total(shared)).toBeLessThanOrEqual(room);
    expect(shared.draft).toBeGreaterThanOrEqual(2 * LINE);
  });
});

const HEIGHTS: Record<string, number> = {
  pane: 447,
  header: 56,
  'composer-lines': 58,
  'composer-field': 190,
  'composer-queue': 313,
};
/** The message box around its field and its queue. */
const DOCK_CHROME = 89;

const heightOf = (box: HTMLElement): number => {
  const slot = box.dataset.slot ?? '';
  if (slot === 'composer-dock') {
    return (
      DOCK_CHROME +
      HEIGHTS['composer-field']! +
      (box.querySelector('[data-slot="composer-queue"]')
        ? HEIGHTS['composer-queue']!
        : 0)
    );
  }
  return HEIGHTS[slot] ?? 0;
};

function Pane({ queued }: { queued: boolean }) {
  const paneRef = useRef<HTMLElement>(null);
  useRoomOverKeyboard(paneRef);
  return (
    <section ref={paneRef} data-slot="pane">
      <header data-slot="header" />
      <div data-slot="thread-find-bar">
        <input />
      </div>
      <div data-slot="transcript" style={{ minHeight: '40px' }} />
      <div data-slot="composer-lines" />
      <div data-slot="composer-dock">
        {queued ? (
          <div data-slot="composer-queue" data-gives-room="">
            <span />
          </div>
        ) : null}
        <textarea data-slot="composer-field" style={{ lineHeight: '24px' }} />
      </div>
    </section>
  );
}

describe('useRoomOverKeyboard', () => {
  const openRoot = mountRoots();
  const slot = (name: string): HTMLElement =>
    document.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
  const room = (): string =>
    slot('composer-queue').style.getPropertyValue('--block-room');

  beforeEach(() => {
    for (const side of ['offsetHeight', 'clientHeight', 'scrollHeight']) {
      vi.spyOn(
        HTMLElement.prototype,
        side as 'offsetHeight',
        'get',
      ).mockImplementation(function (this: HTMLElement) {
        return heightOf(this);
      });
    }
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal('visualViewport', null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mount = (phone: boolean): void => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches:
        query === '(pointer: coarse)' ||
        (query === '(max-width: 639px)' && phone),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { root } = openRoot();
    act(() => root.render(<Pane queued />));
  };

  it('makes the queue scroll by itself while a message is typed, and gives its room back after', () => {
    mount(true);
    expect(room()).toBe('');

    act(() => slot('composer-field').focus());

    expect(slot('composer-queue').hasAttribute('data-room-scrolls')).toBe(true);
    expect(
      Number.parseFloat(room()) +
        Number.parseFloat(
          slot('composer-dock').style.getPropertyValue('--keyboard-room'),
        ),
    ).toBeLessThanOrEqual(447 - 56 - 40 - DOCK_CHROME);
    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(true);

    act(() => slot('composer-field').blur());

    expect(room()).toBe('');
    expect(slot('composer-queue').hasAttribute('data-room-scrolls')).toBe(
      false,
    );
    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(false);
  });

  it('leaves the message box alone while the conversation is searched', () => {
    mount(true);

    act(() => slot('thread-find-bar').querySelector('input')!.focus());

    expect(room()).toBe('');
  });

  it('cuts nothing on a tablet', () => {
    mount(false);

    act(() => slot('composer-field').focus());

    expect(room()).toBe('');
  });
});
