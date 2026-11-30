// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type GesturePoint,
  type GesturePress,
  type PointerGestureHandlers,
  usePointerGesture,
} from './use-pointer-gesture';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Begin = (press: GesturePress, data: string, threshold?: number) => boolean;

let root: Root;
let container: HTMLDivElement;
let pad: HTMLDivElement;
let begin: Begin;

function Probe({
  handlers,
  threshold,
}: {
  handlers: PointerGestureHandlers<string>;
  threshold?: number;
}): React.JSX.Element {
  begin = usePointerGesture<string>(handlers);
  return (
    <div
      data-slot="pad"
      onPointerDown={(event) => {
        begin(event, 'drag', threshold);
      }}
    />
  );
}

function press(
  x: number,
  y: number,
  options: { button?: number; pointerId?: number } = {},
): void {
  act(() => {
    pad.dispatchEvent(
      pointerEvent('pointerdown', x, y, 1, options.pointerId, options.button),
    );
  });
}

function pointerEvent(
  type: string,
  x: number,
  y: number,
  buttons: number,
  pointerId = 1,
  button = 0,
): Event {
  return Object.assign(
    new MouseEvent(type, {
      bubbles: true,
      button,
      buttons,
      clientX: x,
      clientY: y,
    }),
    { pointerId },
  );
}

function fire(event: Event): void {
  act(() => {
    window.dispatchEvent(event);
  });
}

function move(x: number, y: number, buttons = 1): void {
  fire(pointerEvent('pointermove', x, y, buttons));
}

function up(x: number, y: number): void {
  fire(pointerEvent('pointerup', x, y, 0));
}

function mount(
  handlers: PointerGestureHandlers<string>,
  threshold?: number,
): void {
  act(() => {
    root.render(<Probe handlers={handlers} threshold={threshold} />);
  });
}

let follow: ReturnType<typeof vi.fn<(g: unknown, p: GesturePoint) => void>>;
let end: ReturnType<
  typeof vi.fn<(g: unknown, last: GesturePoint | null) => void>
>;

beforeEach(() => {
  follow = vi.fn<(g: unknown, p: GesturePoint) => void>();
  end = vi.fn<(g: unknown, last: GesturePoint | null) => void>();
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mount({ onFollow: follow, onEnd: end });
  pad = container.querySelector<HTMLDivElement>('[data-slot="pad"]')!;
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe('usePointerGesture — following and ending', () => {
  it('follows the moves that carry a button, and ends on the release with the place it reached', () => {
    press(10, 10);
    move(20, 20);
    move(30, 25);
    up(40, 45);

    expect(follow).toHaveBeenCalledTimes(2);
    expect(follow).toHaveBeenLastCalledWith(
      { data: 'drag', start: { x: 10, y: 10 } },
      { x: 30, y: 25 },
    );
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 40, y: 45 });
  });

  it('ends on a move with no button held, with the last place followed, and follows nothing after it', () => {
    press(10, 10);
    move(20, 20);
    move(90, 90, 0);
    move(120, 120);
    up(130, 130);

    expect(follow).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 20, y: 20 });
  });

  it('ends on a cancel with the last place followed, not the place the cancel carries', () => {
    press(10, 10);
    move(20, 20);
    fire(pointerEvent('pointercancel', 99, 99, 0));
    move(120, 120);

    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 20, y: 20 });
    expect(follow).toHaveBeenCalledTimes(1);
  });

  it('ends when the pointer capture is lost, with the last place followed', () => {
    press(10, 10);
    move(20, 20);
    fire(pointerEvent('lostpointercapture', 20, 20, 0));
    move(120, 120);

    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 20, y: 20 });
  });

  it('ends when the window loses focus, with the last place followed', () => {
    press(10, 10);
    move(20, 20);
    fire(new Event('blur'));
    move(120, 120);

    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 20, y: 20 });
  });

  it('ends when the page is hidden, and not when it is shown', () => {
    press(10, 10);
    move(20, 20);
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(end).not.toHaveBeenCalled();

    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    move(120, 120);

    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 20, y: 20 });
  });

  it('ends a press that never followed a move with no place, and follows nothing', () => {
    press(10, 10);
    up(10, 10);

    expect(follow).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), null);
  });

  it('ends exactly once, whichever of the endings comes first', () => {
    press(10, 10);
    move(20, 20);
    up(20, 20);
    fire(pointerEvent('lostpointercapture', 20, 20, 0));
    fire(pointerEvent('pointercancel', 20, 20, 0));
    fire(new Event('blur'));

    expect(end).toHaveBeenCalledTimes(1);
  });

  it('releases the pointer capture it took when it ends', () => {
    press(10, 10);
    move(20, 20);
    move(30, 30, 0);

    expect(Element.prototype.releasePointerCapture).toHaveBeenCalledTimes(1);
  });

  it('follows nothing and ends nothing after the component unmounts', () => {
    press(10, 10);
    move(20, 20);
    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    move(120, 120);
    up(120, 120);

    expect(follow).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  });
});

describe('usePointerGesture — the threshold and the capture', () => {
  beforeEach(() => {
    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    mount({ onFollow: follow, onEnd: end }, 5);
    pad = container.querySelector<HTMLDivElement>('[data-slot="pad"]')!;
  });

  it('follows nothing and captures nothing until the pointer travels the threshold', () => {
    press(100, 100);
    move(102, 102);

    expect(follow).not.toHaveBeenCalled();
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();

    move(105, 100);
    expect(follow).toHaveBeenCalledTimes(1);
    expect(Element.prototype.setPointerCapture).toHaveBeenCalledTimes(1);
  });

  it('ends a press that travelled less than the threshold with no place, as a click', () => {
    press(100, 100);
    move(102, 103);
    up(102, 103);

    expect(follow).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledWith(expect.anything(), null);
  });

  it('captures a press at once when it has no threshold', () => {
    mount({ onFollow: follow, onEnd: end });
    pad = container.querySelector<HTMLDivElement>('[data-slot="pad"]')!;
    press(100, 100);

    expect(Element.prototype.setPointerCapture).toHaveBeenCalledTimes(1);
  });
});

describe('usePointerGesture — which press starts a gesture', () => {
  it('starts nothing for a button other than the primary one', () => {
    press(10, 10, { button: 2 });
    move(20, 20);

    expect(follow).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });

  it('starts afresh from a new press after a release that never came, with the place last followed committed', () => {
    press(10, 10);
    move(20, 20);
    press(50, 50);

    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), { x: 20, y: 20 });

    move(60, 70);
    expect(follow).toHaveBeenLastCalledWith(
      { data: 'drag', start: { x: 50, y: 50 } },
      { x: 60, y: 70 },
    );
  });

  it('refuses a press from another pointer while a gesture is live, and keeps following the first', () => {
    press(10, 10, { pointerId: 1 });
    move(20, 20);
    let accepted = true;
    act(() => {
      accepted = begin(
        {
          button: 0,
          pointerId: 2,
          clientX: 50,
          clientY: 50,
          currentTarget: pad,
        },
        'other',
      );
    });

    expect(accepted).toBe(false);
    expect(end).not.toHaveBeenCalled();
    move(30, 30);
    expect(follow).toHaveBeenCalledTimes(2);
    expect(follow).toHaveBeenLastCalledWith(
      { data: 'drag', start: { x: 10, y: 10 } },
      { x: 30, y: 30 },
    );
  });
});
