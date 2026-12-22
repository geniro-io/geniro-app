// @vitest-environment jsdom
import { ReactFlowProvider, useStoreApi } from '@xyflow/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ThreadArchiveContext,
  type ThreadArchiveOf,
} from '../components/thread-archive';
import { bareThreadIdentity } from '../components/thread-head';
import type { PlacedBox } from './graph-layout';
import { CARD_Z, CORNER_Z } from './layers';
import type { CardSize } from './open-cards';
import {
  type CanvasCard,
  CARD_HEAD_HEIGHT,
  clampCard,
  largestCard,
  PhoneThreadCard,
  resizeCard,
  ThreadCardLayer,
  type ThreadCardLayerProps,
  ZOOM_SETTLE_MS,
} from './thread-card-layer';

const { usePhoneBackEntryMock } = vi.hoisted(() => ({
  usePhoneBackEntryMock: vi.fn(),
}));
vi.mock('../components/use-phone-back-entry', () => ({
  usePhoneBackEntry: usePhoneBackEntryMock,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const LARGEST: CardSize = { width: 900, height: 600 };
const ORIGIN: CardSize = { width: 400, height: 300 };

describe('resizeCard', () => {
  it('a drag from the bottom edge changes only the height', () => {
    expect(resizeCard(ORIGIN, 's', { dx: 200, dy: 50 }, LARGEST)).toEqual({
      width: 400,
      height: 350,
    });
  });

  it('never takes a card below the smallest it may be', () => {
    expect(resizeCard(ORIGIN, 'se', { dx: -1000, dy: -1000 }, LARGEST)).toEqual(
      { width: 320, height: 220 },
    );
  });
});

describe('largestCard', () => {
  it('is as big as the pane less its inset and the card head', () => {
    expect(largestCard({ width: 1000, height: 800 })).toEqual({
      width: 968,
      height: 702,
    });
  });
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  usePhoneBackEntryMock.mockImplementation(
    (_owner: string, _open: boolean, onBack: () => void) => () => onBack(),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  usePhoneBackEntryMock.mockReset();
});

function card(runId: string, width: number, height: number): CanvasCard {
  return {
    runId,
    identity: bareThreadIdentity(`Thread ${runId}`),
    attention: 'working',
    size: { width, height },
  };
}

function box(x: number, y: number): PlacedBox {
  return { id: 'thread:a', x, y, width: 460, height: 486 };
}

function layerProps(
  over: Partial<ThreadCardLayerProps> = {},
): ThreadCardLayerProps {
  return {
    cards: [card('a', 400, 300)],
    slots: new Map([['a', box(0, 0)]]),
    pane: { width: 1000, height: 800 },
    flashing: null,
    onClose: vi.fn(),
    onResize: vi.fn(),
    onMove: vi.fn(),
    onOpenInChats: vi.fn(),
    renderChat: (runId) => (
      <span data-slot="card-chat">{`chat of ${runId}`}</span>
    ),
    ...over,
  };
}

let flowStore: ReturnType<typeof useStoreApi> | null = null;

function StoreProbe(): null {
  flowStore = useStoreApi();
  return null;
}

function drawLayer(
  over: Partial<ThreadCardLayerProps> = {},
  archiveOf: ThreadArchiveOf | null = null,
): void {
  act(() => {
    root.render(
      <ThreadArchiveContext.Provider value={archiveOf}>
        <ReactFlowProvider>
          <StoreProbe />
          <ThreadCardLayer {...layerProps(over)} />
        </ReactFlowProvider>
      </ThreadArchiveContext.Provider>,
    );
  });
}

function placedOf(runId: string): HTMLElement {
  return container
    .querySelector<HTMLElement>(
      `[data-slot="thread-canvas-card"][data-run-id="${runId}"]`,
    )!
    .closest<HTMLElement>('[data-slot="thread-canvas-card-place"]')!;
}

function scalerOf(runId: string): HTMLElement {
  return container
    .querySelector<HTMLElement>(
      `[data-slot="thread-canvas-card"][data-run-id="${runId}"]`,
    )!
    .closest<HTMLElement>('[data-slot="thread-canvas-card-zoom"]')!;
}

function flashOf(runId: string): Element | null {
  return container.querySelector(
    `[data-slot="thread-canvas-card"][data-run-id="${runId}"] [data-slot="thread-canvas-card-flash"]`,
  );
}

function pointer(
  type: string,
  clientX: number,
  clientY: number,
  buttons = type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
): MouseEvent {
  return new MouseEvent(type, {
    bubbles: true,
    button: 0,
    buttons,
    clientX,
    clientY,
  });
}

function lostCapture(target: Element): void {
  act(() => {
    target.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));
  });
}

function windowBlurs(): void {
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
}

function handleOf(edge: 's' | 'e' | 'se'): HTMLElement {
  return container.querySelector<HTMLElement>(
    `[data-slot="thread-canvas-card-resize"][data-edge="${edge}"]`,
  )!;
}

function headOf(runId: string): HTMLElement {
  return container.querySelector<HTMLElement>(
    `[data-slot="thread-canvas-card"][data-run-id="${runId}"] [data-slot="thread-canvas-card-head"]`,
  )!;
}

describe('ThreadCardLayer — the cards over the canvas', () => {
  it('stands a card above the page corner, so the corner never covers its composer', () => {
    drawLayer();
    expect(Number(placedOf('a').style.zIndex)).toBeGreaterThan(CORNER_Z);
  });
  it('draws one card per open thread that has a slot, each with its chat, and none for one without', () => {
    drawLayer({
      cards: [card('a', 400, 300), card('b', 400, 300)],
      slots: new Map([['a', box(0, 0)]]),
    });

    const cards = Array.from(
      container.querySelectorAll<HTMLElement>(
        '[data-slot="thread-canvas-card"]',
      ),
    );
    expect(cards.map((el) => el.dataset.runId)).toEqual(['a']);
    expect(
      cards[0]!.querySelector('[data-slot="card-chat"]')!.textContent,
    ).toBe('chat of a');
  });

  it('cuts a long title with an ellipsis inside its own cell, before the head’s buttons', () => {
    drawLayer({
      cards: [card('a', 400, 300)],
      slots: new Map([['a', box(0, 0)]]),
    });

    const title = headOf('a').querySelector<HTMLElement>(
      '[data-slot="thread-canvas-card-title"]',
    )!;
    expect(title.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['block', 'max-w-full', 'truncate']),
    );
    expect(title.parentElement!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['min-w-0', 'flex-1']),
    );
    expect(title.parentElement!.nextElementSibling!.className).toContain(
      'shrink-0',
    );
  });

  it('resizes from the corner, handing the new size up once on release', () => {
    const onResize = vi.fn();
    drawLayer({ onResize });

    act(() => {
      handleOf('se').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      handleOf('se').dispatchEvent(pointer('pointermove', 160, 140));
    });
    expect(onResize).not.toHaveBeenCalled();
    act(() => {
      handleOf('se').dispatchEvent(pointer('pointerup', 160, 140));
    });

    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledWith('a', { width: 460, height: 340 });
  });

  it('hides the chat from its head icon, which closes the card of that thread', () => {
    const onClose = vi.fn();
    drawLayer({ onClose });

    const hide = container.querySelector<HTMLButtonElement>(
      '[data-slot="thread-head-hide-chat"]',
    )!;
    expect(
      hide.querySelector<SVGElement>('[data-slot="fold-chevron"]')?.dataset
        .state,
    ).toBe('open');
    act(() => {
      hide.click();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('a');
  });

  it('archives the thread of the card whose head icon is pressed, through the action of its run', () => {
    const archive = vi.fn<(runId: string) => void>();
    const archiveOf = vi.fn<ThreadArchiveOf>((runId) => () => archive(runId));
    drawLayer(
      {
        cards: [card('a', 400, 300), card('b', 400, 300)],
        slots: new Map([
          ['a', box(0, 0)],
          ['b', box(500, 0)],
        ]),
      },
      archiveOf,
    );

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-canvas-card"][data-run-id="b"] [data-slot="thread-head-archive"]',
        )!
        .click();
    });

    expect(archiveOf).toHaveBeenCalledWith('b');
    expect(archive).toHaveBeenCalledTimes(1);
    expect(archive).toHaveBeenCalledWith('b');
  });
});


describe('PhoneThreadCard — the open thread on a phone', () => {
  function drawPhone(
    over: {
      onClose?: () => void;
      onOpenInChats?: () => void;
    } = {},
  ): void {
    act(() => {
      root.render(
        <PhoneThreadCard
          card={card('a', 400, 300)}
          active
          onClose={over.onClose ?? vi.fn()}
          onOpenInChats={over.onOpenInChats ?? vi.fn()}
          chat={<span data-slot="card-chat">chat of a</span>}
        />,
      );
    });
  }

  it('the back button closes the card through the page’s back entry', () => {
    const onClose = vi.fn();
    drawPhone({ onClose });

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-phone-card-back"]',
        )!
        .click();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(usePhoneBackEntryMock).toHaveBeenCalledWith(
      'command-center-card',
      true,
      onClose,
    );
  });

  it('takes the thread to Chats from its head, and draws no hide icon', () => {
    const onOpenInChats = vi.fn();
    drawPhone({ onOpenInChats });

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-head-open-in-chats"]',
        )!
        .click();
    });

    expect(onOpenInChats).toHaveBeenCalledTimes(1);
    expect(
      container.querySelector('[data-slot="thread-head-hide-chat"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-slot="card-chat"]')!.textContent,
    ).toBe('chat of a');
  });
});

describe('ThreadCardLayer — following the flow’s pan and zoom', () => {
  it('places each card on its slot at the flow’s zoom and pan, and moves it with each pan or zoom', () => {
    drawLayer({ slots: new Map([['a', box(100, 50)]]) });
    const wrapper = placedOf('a');

    act(() => {
      flowStore!.setState({ transform: [20, 10, 2] });
    });
    expect(wrapper.style.left).toBe('220px');
    expect(wrapper.style.top).toBe('110px');

    act(() => {
      flowStore!.setState({ transform: [30, 5, 0.5] });
    });
    expect(wrapper.style.left).toBe('80px');
    expect(wrapper.style.top).toBe('30px');
  });

  it('scales a card by a transform while a zoom is moving, and lays its chat out at the new zoom only once the zoom rests', () => {
    vi.useFakeTimers();
    try {
      drawLayer({ slots: new Map([['a', box(0, 0)]]) });
      expect(scalerOf('a').style.zoom).toBe('1');

      act(() => {
        flowStore!.setState({ transform: [0, 0, 1.5] });
      });
      act(() => {
        flowStore!.setState({ transform: [0, 0, 2] });
      });
      expect(scalerOf('a').style.zoom).toBe('1');
      expect(scalerOf('a').style.transform).toBe('scale(2)');

      act(() => {
        vi.advanceTimersByTime(ZOOM_SETTLE_MS - 1);
      });
      expect(scalerOf('a').style.zoom).toBe('1');

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(scalerOf('a').style.zoom).toBe('2');
      expect(scalerOf('a').style.transform).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});


describe('ThreadCardLayer — the flash', () => {
  it('flashes only the card it is given, and replays it for a new seq', () => {
    drawLayer({
      cards: [card('a', 400, 300), card('b', 400, 300)],
      slots: new Map([
        ['a', box(0, 0)],
        ['b', box(500, 0)],
      ]),
      flashing: { runId: 'a', seq: 1 },
    });
    const first = flashOf('a');

    expect(first).not.toBeNull();
    expect(flashOf('b')).toBeNull();

    drawLayer({
      cards: [card('a', 400, 300), card('b', 400, 300)],
      slots: new Map([
        ['a', box(0, 0)],
        ['b', box(500, 0)],
      ]),
      flashing: { runId: 'a', seq: 2 },
    });
    expect(flashOf('a')).not.toBeNull();
    expect(flashOf('a')).not.toBe(first);
  });
});

describe('ThreadCardLayer — dragging a card by its head', () => {
  it('a press that travels less than the drag threshold is a click, and moves nothing', () => {
    const onMove = vi.fn();
    drawLayer({ onMove, slots: new Map([['a', box(100, 40)]]) });

    act(() => {
      headOf('a').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 103, 102));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointerup', 103, 102));
    });

    expect(onMove).not.toHaveBeenCalled();
  });

  it('moves the card with the pointer past the threshold, and hands its place up once on release', () => {
    const onMove = vi.fn();
    drawLayer({ onMove, slots: new Map([['a', box(100, 40)]]) });
    act(() => {
      flowStore!.setState({ transform: [0, 0, 1] });
    });

    act(() => {
      headOf('a').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 150, 130));
    });
    expect(onMove).toHaveBeenNthCalledWith(1, 'a', { x: 150, y: 70 }, false);

    act(() => {
      headOf('a').dispatchEvent(pointer('pointerup', 150, 130));
    });
    expect(onMove).toHaveBeenCalledTimes(2);
    expect(onMove).toHaveBeenNthCalledWith(2, 'a', { x: 150, y: 70 }, true);
  });

  it('measures the drag in flow units, so at zoom 2 the same screen move carries the card half as far', () => {
    const onMove = vi.fn();
    drawLayer({ onMove, slots: new Map([['a', box(100, 40)]]) });
    act(() => {
      flowStore!.setState({ transform: [0, 0, 2] });
    });

    act(() => {
      headOf('a').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 150, 130));
    });

    expect(onMove).toHaveBeenNthCalledWith(1, 'a', { x: 125, y: 55 }, false);
  });
});


describe('ThreadCardLayer — a resize or drag ends when its release is lost', () => {
  it('ends a corner resize on a move with no button held, committing the last size followed once', () => {
    const onResize = vi.fn();
    drawLayer({ onResize });

    act(() => {
      handleOf('se').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      handleOf('se').dispatchEvent(pointer('pointermove', 160, 140));
    });
    act(() => {
      handleOf('se').dispatchEvent(pointer('pointermove', 400, 400, 0));
    });
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledWith('a', { width: 460, height: 340 });

    act(() => {
      handleOf('se').dispatchEvent(pointer('pointermove', 500, 500));
    });
    expect(onResize).toHaveBeenCalledTimes(1);
  });

  it('ends a head drag on a move with no button held, committing the last place followed once', () => {
    const onMove = vi.fn();
    drawLayer({ onMove, slots: new Map([['a', box(100, 40)]]) });
    act(() => {
      flowStore!.setState({ transform: [0, 0, 1] });
    });

    act(() => {
      headOf('a').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 150, 130));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 300, 300, 0));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 320, 320));
    });

    expect(onMove).toHaveBeenCalledTimes(2);
    expect(onMove).toHaveBeenLastCalledWith('a', { x: 150, y: 70 }, true);
  });

  it('keeps a card not opened from the manager’s window under it through a press, a drag and a resize', () => {
    drawLayer({ slots: new Map([['a', box(100, 40)]]) });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointermove', 150, 130));
    });
    act(() => {
      headOf('a').dispatchEvent(pointer('pointerup', 150, 130));
    });
    act(() => {
      handleOf('se').dispatchEvent(pointer('pointerdown', 100, 100));
    });
    act(() => {
      handleOf('se').dispatchEvent(pointer('pointerup', 120, 120));
    });

    expect(placedOf('a').style.zIndex).toBe(String(CARD_Z + 1));
  });
});
