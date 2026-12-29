// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDragOrder } from './use-drag-order';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ROW_HEIGHT = 40;

let container: HTMLDivElement;
let root: Root;
const onMove = vi.fn();
const onPress = vi.fn();

function List(): React.JSX.Element {
  const list = useRef<HTMLUListElement | null>(null);
  const drag = useDragOrder({ list, inRows: true, onMove });
  return (
    <ul ref={list}>
      {['a', 'b', 'c'].map((id) => (
        <li key={id} data-drag-id={id} data-dragging={drag.draggingId === id}>
          <button
            type="button"
            onPointerDown={(event) => drag.start(id, event)}
            onClick={() => {
              onPress(id);
            }}>
            {id}
          </button>
        </li>
      ))}
    </ul>
  );
}

function pointer(type: string, clientY: number, target: EventTarget): void {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, clientX: 0, clientY }),
    );
  });
}

const row = (id: string): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(`[data-drag-id="${id}"] button`)!;

beforeEach(() => {
  onMove.mockReset();
  onPress.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<List />));
  for (const [index, id] of ['a', 'b', 'c'].entries()) {
    container.querySelector(`[data-drag-id="${id}"]`)!.getBoundingClientRect =
      () => new DOMRect(0, index * ROW_HEIGHT, 200, ROW_HEIGHT);
  }
});

afterEach(async () => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  act(() => root.unmount());
  container.remove();
});

describe('useDragOrder', () => {
  it('hands on the place an item takes as it passes the others', () => {
    pointer('pointerdown', 10, row('a'));
    pointer('pointermove', 70, window);
    expect(onMove).toHaveBeenLastCalledWith('a', 1);
    pointer('pointermove', 110, window);
    expect(onMove).toHaveBeenLastCalledWith('a', 2);
    pointer('pointerup', 110, window);
    pointer('pointermove', 10, window);
    expect(onMove).toHaveBeenCalledTimes(2);
  });

  it('leaves a press that hardly moves a press, and takes the click that ends a drag', () => {
    pointer('pointerdown', 10, row('a'));
    pointer('pointermove', 12, window);
    pointer('pointerup', 12, window);
    act(() => row('a').click());
    expect(onMove).not.toHaveBeenCalled();
    expect(onPress).toHaveBeenCalledTimes(1);

    pointer('pointerdown', 10, row('a'));
    pointer('pointermove', 70, window);
    pointer('pointerup', 70, window);
    act(() => row('a').click());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('ends with the list: nothing is moved after it is gone', () => {
    pointer('pointerdown', 10, row('a'));
    pointer('pointermove', 70, window);
    act(() => root.render(null));
    pointer('pointermove', 110, window);
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(document.body.style.userSelect).toBe('');
  });
});
