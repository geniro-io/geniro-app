// @vitest-environment jsdom
import { act } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { SideSheet } from './side-sheet';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();

const VIEW_BOTTOM = 600;
const CARD_HEIGHT = 56;
const CARD_TOP = VIEW_BOTTOM - 16 - CARD_HEIGHT;

const boxAt = (top: number, height: number): DOMRect =>
  new DOMRect(0, top, 320, height);

/** A phone's member panel over a 600px view: a field high up and a row at its end. */
function openSheet(): {
  show: (status: React.ReactNode) => void;
  body: HTMLElement;
  field: HTMLElement;
  row: HTMLElement;
  revealed: Mock<(control: string) => void>;
} {
  const { root, container } = openRoot();
  const resized: (() => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  const show = (status: React.ReactNode): void => {
    act(() => {
      root.render(
        <SideSheet open onClose={() => {}} title="Lead" status={status}>
          <input aria-label="Role" />
          <button type="button">Used by</button>
        </SideSheet>,
      );
    });
    const stack = container.querySelector<HTMLElement>(
      '[data-slot="floating-status"] > div',
    )!;
    const height = status === null ? 0 : CARD_HEIGHT;
    Object.defineProperty(stack, 'offsetHeight', {
      configurable: true,
      value: height,
    });
    stack.getBoundingClientRect = () =>
      boxAt(VIEW_BOTTOM - 16 - height, height);
    act(() => resized.forEach((notify) => notify()));
  };
  show(null);
  const body = container.querySelector<HTMLElement>(
    '[data-slot="side-sheet-body"]',
  )!;
  const field = body.querySelector('input')!;
  const row = body.querySelector('button')!;
  field.getBoundingClientRect = () => boxAt(200, 40);
  row.getBoundingClientRect = () => boxAt(CARD_TOP + 8, 52);
  const revealed = vi.fn<(control: string) => void>();
  field.scrollIntoView = () => revealed('field');
  row.scrollIntoView = () => revealed('row');
  return { show, body, field, row, revealed };
}

describe('FloatingStatus', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the room of its cards out of the focus’s way while one is shown', () => {
    const { show, body } = openSheet();
    const room = (): string =>
      body.style.getPropertyValue('--floating-status-room');
    expect(room()).toBe('');

    show('Not saved');
    expect(room()).toBe(`${CARD_HEIGHT + 16 + 8}px`);
    expect(body.className).toContain(
      'scroll-pb-[var(--floating-status-room,0px)]',
    );

    show(null);
    expect(room()).toBe('');
  });

  it('brings the focused row out from under a card that appears over it', () => {
    const { show, row, revealed } = openSheet();
    row.focus();
    show('Not saved');
    expect(revealed.mock.calls).toEqual([['row']]);
  });

  it('moves nothing when the focused field is clear of the card', () => {
    const { show, field, revealed } = openSheet();
    field.focus();
    show('Not saved');
    expect(revealed).not.toHaveBeenCalled();
  });
});
