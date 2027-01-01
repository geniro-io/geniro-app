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
  const PANELS = { height: 108, least: 44 };
  const queue = (height: number) => ({ height, kept: 110, least: 66 });
  const share = (wanted: Partial<Parameters<typeof shareRoom>[0]>) =>
    shareRoom({
      room: 303,
      draft: 24,
      line: LINE,
      panels: PANELS,
      messages: 40,
      blocks: [queue(313)],
      ...wanted,
    });

  it('cuts nothing while all of it fits', () => {
    expect(share({ blocks: [queue(49)] })).toEqual({
      draft: 24,
      panels: true,
      messages: true,
      blocks: [49],
    });
  });

  it('cuts the queue before it touches the draft or the panels', () => {
    expect(share({})).toEqual({
      draft: 24,
      panels: true,
      messages: true,
      blocks: [131],
    });
  });

  it("leaves of the panels the queue's chips for a long draft", () => {
    expect(share({ draft: 190 })).toEqual({
      draft: 120,
      panels: false,
      messages: true,
      blocks: [99],
    });
  });

  it('keeps a row and a half of the queue on a small phone, and most of the draft', () => {
    expect(share({ room: 225, draft: 190 })).toEqual({
      draft: 75,
      panels: false,
      messages: true,
      blocks: [66],
    });
  });

  it('takes the line of the messages before an editor open in the queue is cut', () => {
    const editor = { height: 262, kept: 176, least: 176 };
    expect(share({ room: 250, blocks: [editor] })).toEqual({
      draft: 24,
      panels: false,
      messages: false,
      blocks: [182],
    });
  });

  it.each([
    ['a small phone', 225],
    ['a phone on its side', 100],
  ])('never hands out more than there is on %s', (_, room) => {
    const shared = share({
      room,
      draft: 190,
      blocks: [queue(150), queue(313)],
    });

    expect(
      total(shared) +
        (shared.panels ? PANELS.height : PANELS.least) +
        (shared.messages ? 40 : 0),
    ).toBeLessThanOrEqual(room);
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
  if (slot === 'composer-lines' && box.hasAttribute('data-no-room')) {
    return box.querySelector('[data-slot="queue-pause"]') ? 44 : 0;
  }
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

function Pane({ cardOpen }: { cardOpen: boolean }) {
  const paneRef = useRef<HTMLElement>(null);
  useRoomOverKeyboard(paneRef);
  return (
    <section ref={paneRef} data-slot="pane">
      <header data-slot="header" />
      <div data-slot="thread-find-bar">
        <input />
      </div>
      <div data-slot="transcript" style={{ minHeight: '40px' }} />
      <div data-slot="composer-lines">
        <div data-slot="composer-line">
          <button data-slot="queue-pause" type="button">
            Pause
          </button>
        </div>
      </div>
      <div data-slot="pinned-request">
        <div
          data-slot="pinned-request-panel"
          data-open={cardOpen ? '' : undefined}
        />
      </div>
      <div data-slot="composer-dock">
        <div data-slot="composer-queue" data-gives-room="">
          <span />
        </div>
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

  const resized = new Set<() => void>();
  const paneBecomes = (height: number): void => {
    HEIGHTS['pane'] = height;
    resized.forEach((read) => read());
  };

  beforeEach(() => {
    HEIGHTS['pane'] = 447;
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
        private readonly read: () => void;
        constructor(read: (entries: unknown[]) => void) {
          this.read = () => read([{ target: slot('pane') }]);
        }
        observe(): void {
          resized.add(this.read);
        }
        disconnect(): void {
          resized.delete(this.read);
        }
      },
    );
    vi.stubGlobal('visualViewport', null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mount = ({ phone = true, cardOpen = false } = {}): void => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches:
        query === '(pointer: coarse)' ||
        (query === '(max-width: 639px)' && phone),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { root } = openRoot();
    act(() => root.render(<Pane cardOpen={cardOpen} />));
  };

  it("makes the queue scroll by itself over a phone's keyboard, with Pause in its place, and gives the room back after", () => {
    mount();

    expect(slot('composer-queue').hasAttribute('data-room-scrolls')).toBe(true);
    expect(
      Number.parseFloat(room()) +
        Number.parseFloat(
          slot('composer-dock').style.getPropertyValue('--keyboard-room'),
        ),
    ).toBeLessThanOrEqual(447 - 56 - 40 - 44 - DOCK_CHROME);
    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(true);

    paneBecomes(900);

    expect(room()).toBe('');
    expect(slot('composer-queue').hasAttribute('data-room-scrolls')).toBe(
      false,
    );
    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(false);
  });

  /** The transcript scrolled to its end, as a browser clamps it at each layout. */
  const scrolledToEnd = (): { top: () => number; measured: () => number } => {
    const end = 2000;
    const lines = slot('composer-lines');
    let top = end;
    const layOut = (): number => {
      top = Math.min(top, lines.hasAttribute('data-no-room') ? end - 58 : end);
      return top;
    };
    Object.defineProperty(slot('transcript'), 'scrollTop', {
      get: layOut,
      set: (to: number) => {
        top = to;
        layOut();
      },
    });
    let measured = 0;
    Object.defineProperty(lines, 'offsetHeight', {
      get: () => {
        measured += 1;
        layOut();
        return heightOf(lines);
      },
    });
    return { top: layOut, measured: () => measured };
  };

  it('keeps the last message in sight when a chip over the message box comes or goes', async () => {
    mount();
    paneBecomes(900);
    const transcript = scrolledToEnd();

    await act(async () => {
      slot('composer-lines').append(document.createElement('span'));
    });

    expect(transcript.measured()).toBeGreaterThan(0);
    expect(transcript.top()).toBe(2000);
  });

  it('measures nothing for a letter typed in the message box, which keeps the chat still and the letter quick', async () => {
    mount();
    paneBecomes(900);
    const transcript = scrolledToEnd();

    await act(async () => {
      slot('composer-field').textContent = 'h';
    });

    expect(transcript.measured()).toBe(0);
    expect(transcript.top()).toBe(2000);
  });

  it('leaves the room to a docked card that stands open', () => {
    mount({ cardOpen: true });

    expect(room()).toBe('');
    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(false);
  });

  it('leaves the message box alone while the conversation is searched, with only the chips of the queue over it', () => {
    mount();
    paneBecomes(900);

    act(() => slot('thread-find-bar').querySelector('input')!.focus());

    expect(room()).toBe('');
    expect(slot('pane').hasAttribute('data-searching')).toBe(true);
    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(true);

    act(() => slot('thread-find-bar').querySelector('input')!.blur());

    expect(slot('composer-lines').hasAttribute('data-no-room')).toBe(false);
  });

  it('cuts nothing on a tablet', () => {
    mount({ phone: false });

    expect(room()).toBe('');
  });
});
