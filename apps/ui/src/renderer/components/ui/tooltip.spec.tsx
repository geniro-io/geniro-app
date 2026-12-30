// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { placeTooltip, TOOLTIP_OPEN_DELAY_MS, TooltipLayer } from './tooltip';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(ui: React.ReactNode): HTMLDivElement {
  ({ root, container: host } = openRoot());
  act(() => {
    root!.render(
      <>
        {ui}
        <TooltipLayer />
      </>,
    );
  });
  return host;
}

function pointer(
  type: 'pointerover' | 'pointerout' | 'pointerdown' | 'pointermove',
  target: Element,
  init: {
    relatedTarget?: Element | null;
    pointerType?: string;
    x?: number;
    y?: number;
    buttons?: number;
  } = {},
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    relatedTarget: init.relatedTarget ?? null,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
    buttons: init.buttons ?? 0,
  });
  if (init.pointerType !== undefined) {
    Object.defineProperty(event, 'pointerType', { value: init.pointerType });
  }
  act(() => {
    target.dispatchEvent(event);
  });
}

const tooltip = (): HTMLElement | null =>
  document.querySelector('[role="tooltip"]');

function placeAt(
  element: Element,
  box: { left: number; top: number; width: number; height: number },
): void {
  element.getBoundingClientRect = () =>
    new DOMRect(box.left, box.top, box.width, box.height);
}

const wait = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const openRoot = mountRoots();

describe('TooltipLayer', () => {
  it('opens a mark’s tip when the keyboard reaches the control it stands in, not on a click', () => {
    const el = mount(
      <button>
        General
        <span data-focus-tip="" title="Needs a model">
          !
        </span>
      </button>,
    );
    const button = el.querySelector('button')!;
    const key = (): void => {
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
        );
      });
    };

    key();
    act(() => button.focus());
    wait(0);
    expect(tooltip()?.textContent).toBe('Needs a model');
    act(() => button.blur());
    expect(tooltip()).toBeNull();

    pointer('pointerdown', button);
    act(() => button.focus());
    wait(TOOLTIP_OPEN_DELAY_MS);
    expect(tooltip()).toBeNull();
  });

  it('draws an element’s title itself after a rest, and keeps the system’s away', () => {
    const el = mount(<button title="Add thread notes">notes</button>);
    const button = el.querySelector('button')!;

    pointer('pointerover', button);
    expect(button.hasAttribute('title')).toBe(false);
    wait(TOOLTIP_OPEN_DELAY_MS - 1);
    expect(tooltip()).toBeNull();
    wait(1);

    expect(tooltip()?.textContent).toBe('Add thread notes');
  });

  it('hides on a press and stays hidden until the pointer leaves', () => {
    const el = mount(<button title="Stop">x</button>);
    const button = el.querySelector('button')!;
    pointer('pointerover', button);
    wait(TOOLTIP_OPEN_DELAY_MS);

    pointer('pointerdown', button);
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()).toBeNull();
  });

  it('opens no tip for what a press slides under a still pointer, until the pointer moves away', () => {
    const el = mount(
      <>
        <button title="Hide the chat list">x</button>
        <h2 title="Refunds on the order page">Refunds</h2>
      </>,
    );
    const button = el.querySelector('button')!;
    const heading = el.querySelector('h2')!;
    pointer('pointerover', button, { x: 276, y: 61 });
    wait(TOOLTIP_OPEN_DELAY_MS);
    pointer('pointerdown', button, { x: 276, y: 61 });

    pointer('pointerout', button, { relatedTarget: heading, x: 276, y: 61 });
    pointer('pointerover', heading, { x: 276, y: 61 });
    pointer('pointermove', heading, { x: 278, y: 61 });
    wait(TOOLTIP_OPEN_DELAY_MS * 2);
    expect(tooltip()).toBeNull();

    pointer('pointermove', heading, { x: 300, y: 61 });
    wait(TOOLTIP_OPEN_DELAY_MS * 2);
    expect(tooltip()?.textContent).toBe('Refunds on the order page');
  });

  it('draws no tip that repeats the words on screen, unless they are cut or only a screen reader has them', () => {
    const el = mount(
      <>
        <button title="Permissions">
          <span>Permissions</span> <span>Ask</span>
        </button>
        <button title="Close">
          <span className="sr-only">Close</span>×
        </button>
        <span
          title="A long folder name"
          style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          A long folder name
        </span>
      </>,
    );
    const [row, icon] = el.querySelectorAll('button');
    const cut = el.querySelector<HTMLElement>('span[title]')!;
    const rest = (target: Element): string | null => {
      pointer('pointerover', target);
      wait(TOOLTIP_OPEN_DELAY_MS);
      const text = tooltip()?.textContent ?? null;
      pointer('pointerout', target);
      return text;
    };

    expect(rest(row!)).toBeNull();
    expect(rest(icon!)).toBe('Close');
    expect(rest(cut)).toBeNull();

    Object.defineProperties(cut, {
      scrollWidth: { value: 200 },
      clientWidth: { value: 80 },
    });
    expect(rest(cut)).toBe('A long folder name');
  });

  it('never opens for a touch, and leaves its title alone', () => {
    const el = mount(<button title="Archive">x</button>);
    const button = el.querySelector('button')!;

    pointer('pointerover', button, { pointerType: 'touch' });
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()).toBeNull();
    expect(button.getAttribute('title')).toBe('Archive');
  });

  it('draws no title of the page under a sheet the pointer is over', () => {
    const el = mount(
      <>
        <div data-testid="row" title="claude -p --output-format stream-json">
          claude
        </div>
        <div popover="manual" data-testid="sheet">
          <p>Agent or team</p>
        </div>
      </>,
    );
    const row = el.querySelector('[data-testid="row"]')!;
    const sheetText = el.querySelector('[data-testid="sheet"] p')!;
    placeAt(row, { left: 0, top: 100, width: 390, height: 40 });
    placeAt(sheetText, { left: 0, top: 90, width: 390, height: 60 });

    pointer('pointerover', sheetText, { x: 100, y: 120 });
    pointer('pointermove', sheetText, { x: 100, y: 120 });
    wait(16);
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()).toBeNull();
    expect(row.getAttribute('title')).toBe(
      'claude -p --output-format stream-json',
    );
  });

  it.each(['popover-panel', 'menu-panel'])(
    'draws no tip over a %s that covers the middle of the row it names',
    (slot) => {
      const el = mount(
        <>
          <button title="Show the full reasoning">Thought</button>
          <div data-slot={slot}>
            <a href="https://example.com">A row of the list</a>
          </div>
        </>,
      );
      const row = el.querySelector('button')!;
      const covering = el.querySelector('a')!;
      placeAt(row, { left: 0, top: 100, width: 600, height: 20 });
      let above: Element = row;
      const hitTest = vi.fn(() => above);
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: hitTest,
      });
      try {
        pointer('pointerover', row, { x: 10, y: 110 });
        wait(TOOLTIP_OPEN_DELAY_MS);
        expect(tooltip()?.textContent).toBe('Show the full reasoning');
        expect(hitTest).toHaveBeenLastCalledWith(300, 110);

        above = covering;
        wait(16);
        expect(tooltip()).toBeNull();
      } finally {
        Reflect.deleteProperty(document, 'elementFromPoint');
      }
    },
  );

  it('shows a title drawn under the pointer without measuring the ones in rows that are not drawn', () => {
    const el = mount(
      <div data-testid="thread">
        <p title="far above">skipped</p>
        <p title="Read src/reader.ts">drawn</p>
      </div>,
    );
    const [skipped, drawn] = el.querySelectorAll<HTMLElement>('p');
    skipped!.checkVisibility = (options) =>
      options?.contentVisibilityAuto !== true;
    drawn!.checkVisibility = () => true;
    const measured = vi.spyOn(skipped!, 'getBoundingClientRect');
    placeAt(drawn!, { left: 0, top: 100, width: 200, height: 20 });

    pointer('pointerover', el.querySelector('[data-testid="thread"]')!, {
      x: 50,
      y: 110,
    });
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()?.textContent).toBe('Read src/reader.ts');
    expect(measured).not.toHaveBeenCalled();
  });
});

describe('placeTooltip', () => {
  const viewport = { width: 800, height: 600 };

  it('keeps the arrow on the element’s centre when the window edge pushes the tooltip aside', () => {
    const placed = placeTooltip(
      { left: 750, right: 770, top: 100, bottom: 120, width: 20, height: 20 },
      { width: 120, height: 24 },
      viewport,
    );
    expect(placed.left).toBe(800 - 120 - 8);
    expect(placed.arrow).toBe(760 - placed.left);
  });

  it('stays inside the window over an element with no room on either side, without an arrow', () => {
    const placed = placeTooltip(
      { left: 300, right: 330, top: 12, bottom: 598, width: 30, height: 586 },
      { width: 200, height: 29 },
      viewport,
    );
    expect(placed.top).toBeGreaterThanOrEqual(8);
    expect(placed.top + 29).toBeLessThanOrEqual(600 - 8);
    expect(placed.arrow).toBeNull();
  });
});
