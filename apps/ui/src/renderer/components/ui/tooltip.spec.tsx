// @vitest-environment jsdom
import { act, useState } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { stubTopLayer } from '../../__tests__/stub-top-layer';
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

  it('puts the title back and closes when the pointer leaves', () => {
    const el = mount(<button title="Export">x</button>);
    const button = el.querySelector('button')!;
    pointer('pointerover', button);
    wait(TOOLTIP_OPEN_DELAY_MS);

    pointer('pointerout', button, { relatedTarget: el });

    expect(tooltip()).toBeNull();
    expect(button.getAttribute('title')).toBe('Export');
  });

  it('stays open while the pointer moves onto a child of the titled element', () => {
    const el = mount(
      <button title="Search">
        <svg data-testid="glyph" />
      </button>,
    );
    const button = el.querySelector('button')!;
    const glyph = el.querySelector('svg')!;
    pointer('pointerover', button);
    wait(TOOLTIP_OPEN_DELAY_MS);

    pointer('pointerout', button, { relatedTarget: glyph });
    pointer('pointerover', glyph);

    expect(tooltip()?.textContent).toBe('Search');
  });

  it('lands in the top layer over a panel shown there before it', () => {
    const topLayer = stubTopLayer();
    try {
      const el = mount(
        <>
          <button title="First">1</button>
          <button title="Second">2</button>
          <div data-slot="panel" />
        </>,
      );
      const [first, second] = [...el.querySelectorAll('button')];
      pointer('pointerover', first!);
      wait(TOOLTIP_OPEN_DELAY_MS);
      el.querySelector<HTMLElement>('[data-slot="panel"]')!.showPopover();
      pointer('pointerout', first!, { relatedTarget: second });
      pointer('pointerover', second!);
      wait(0);

      const tip = tooltip()!;
      expect(tip.textContent).toBe('Second');
      expect(tip.getAttribute('popover')).toBe('manual');
      expect(tip.matches(':popover-open')).toBe(true);
      expect(topLayer.shown.at(-1)).toBe(tip);
    } finally {
      topLayer.restore();
    }
  });

  it('opens the next tooltip at once while the reader moves along a row', () => {
    const el = mount(
      <>
        <button title="First">1</button>
        <button title="Second">2</button>
      </>,
    );
    const [first, second] = [...el.querySelectorAll('button')];
    pointer('pointerover', first!);
    wait(TOOLTIP_OPEN_DELAY_MS);
    pointer('pointerout', first!, { relatedTarget: second });
    pointer('pointerover', second!);
    wait(0);

    expect(tooltip()?.textContent).toBe('Second');
    expect(first!.getAttribute('title')).toBe('First');
  });

  it('follows a title React rewrites while it is shown', async () => {
    function Copy(): React.JSX.Element {
      const [copied, setCopied] = useState(false);
      return (
        <button
          type="button"
          title={copied ? 'Copied' : 'Copy'}
          onClick={() => setCopied(true)}>
          copy
        </button>
      );
    }
    const el = mount(<Copy />);
    const button = el.querySelector('button')!;
    pointer('pointerover', button);
    wait(TOOLTIP_OPEN_DELAY_MS);

    act(() => {
      button.click();
    });
    await act(async () => {});

    expect(button.hasAttribute('title')).toBe(false);
    expect(tooltip()?.textContent).toBe('Copied');
    pointer('pointerout', button, { relatedTarget: el });
    expect(button.getAttribute('title')).toBe('Copied');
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

  it('never opens for a touch, and leaves its title alone', () => {
    const el = mount(<button title="Archive">x</button>);
    const button = el.querySelector('button')!;

    pointer('pointerover', button, { pointerType: 'touch' });
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()).toBeNull();
    expect(button.getAttribute('title')).toBe('Archive');
  });

  it('draws the title of an element under a covering control, which hit testing skips', () => {
    const el = mount(
      <div data-testid="row">
        <time title="Last activity: Oct 27" style={{ pointerEvents: 'none' }}>
          5m
        </time>
        <button type="button" aria-label="Open the thread" />
      </div>,
    );
    const time = el.querySelector('time')!;
    const cover = el.querySelector('button')!;
    placeAt(time, { left: 200, top: 10, width: 30, height: 16 });
    placeAt(cover, { left: 0, top: 0, width: 260, height: 40 });

    pointer('pointerover', cover, { x: 20, y: 20 });
    pointer('pointermove', cover, { x: 210, y: 18 });
    wait(16);
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()?.textContent).toBe('Last activity: Oct 27');
    expect(time.hasAttribute('title')).toBe(false);

    pointer('pointermove', cover, { x: 20, y: 20 });
    wait(16);

    expect(tooltip()).toBeNull();
    expect(time.getAttribute('title')).toBe('Last activity: Oct 27');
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

  it('measures nothing and opens nothing while a held button drags across titled elements', () => {
    const el = mount(
      <section>
        <header data-testid="head">Manager</header>
        <time title="Last activity: Oct 27">5m</time>
      </section>,
    );
    const head = el.querySelector('header')!;
    const time = el.querySelector('time')!;
    placeAt(head, { left: 0, top: 0, width: 400, height: 40 });
    let measured = 0;
    time.getBoundingClientRect = () => {
      measured += 1;
      return new DOMRect(200, 10, 30, 16);
    };

    pointer('pointerdown', head, { x: 20, y: 20, buttons: 1 });
    pointer('pointermove', head, { x: 210, y: 18, buttons: 1 });
    wait(16);
    pointer('pointermove', head, { x: 212, y: 18, buttons: 1 });
    wait(16);
    pointer('pointerover', time, { x: 212, y: 18, buttons: 1 });
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(measured).toBe(0);
    expect(tooltip()).toBeNull();
    expect(time.getAttribute('title')).toBe('Last activity: Oct 27');
  });

  it('draws the title of a disabled button that takes no pointer events', () => {
    const el = mount(
      <span data-testid="wrapper">
        <button
          type="button"
          disabled
          title="Waiting for the upload to finish"
          style={{ pointerEvents: 'none' }}>
          Send
        </button>
      </span>,
    );
    const wrapper = el.querySelector('span')!;
    const button = el.querySelector('button')!;
    placeAt(button, { left: 100, top: 100, width: 60, height: 30 });

    pointer('pointerover', wrapper, { x: 120, y: 110 });
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()?.textContent).toBe('Waiting for the upload to finish');
  });

  it('draws nothing for a hidden element under the pointer', () => {
    const el = mount(
      <div>
        <button
          type="button"
          aria-hidden="true"
          title="Jump to the latest message"
          style={{ pointerEvents: 'none' }}
        />
        <p>text</p>
      </div>,
    );
    const hidden = el.querySelector('button')!;
    const text = el.querySelector('p')!;
    placeAt(hidden, { left: 0, top: 0, width: 100, height: 100 });

    pointer('pointerover', text, { x: 50, y: 50 });
    wait(TOOLTIP_OPEN_DELAY_MS);

    expect(tooltip()).toBeNull();
    expect(hidden.getAttribute('title')).toBe('Jump to the latest message');
  });

  it('closes when the element it belongs to goes away', () => {
    function Removable(): React.JSX.Element | null {
      const [shown, setShown] = useState(true);
      return shown ? (
        <button title="Delete" onClick={() => setShown(false)}>
          x
        </button>
      ) : null;
    }
    const el = mount(<Removable />);
    const button = el.querySelector('button')!;
    pointer('pointerover', button);
    wait(TOOLTIP_OPEN_DELAY_MS);
    expect(tooltip()).not.toBeNull();

    act(() => {
      root!.render(
        <>
          <span />
          <TooltipLayer />
        </>,
      );
    });
    wait(50);

    expect(tooltip()).toBeNull();
  });
});

describe('placeTooltip', () => {
  const viewport = { width: 800, height: 600 };

  it('centres the tooltip under its element', () => {
    expect(
      placeTooltip(
        { left: 100, top: 100, bottom: 120, width: 40 },
        { width: 60, height: 20 },
        viewport,
      ),
    ).toEqual({ left: 90, top: 128, side: 'bottom', arrow: 30 });
  });

  it('keeps the arrow on the element’s centre when the window edge pushes the tooltip aside', () => {
    const placed = placeTooltip(
      { left: 750, top: 100, bottom: 120, width: 20 },
      { width: 120, height: 24 },
      viewport,
    );
    expect(placed.left).toBe(800 - 120 - 8);
    expect(placed.arrow).toBe(760 - placed.left);
  });

  it('stays inside the window over an element with no room on either side, without an arrow', () => {
    const placed = placeTooltip(
      { left: 300, top: 12, bottom: 598, width: 30 },
      { width: 200, height: 29 },
      viewport,
    );
    expect(placed.top).toBeGreaterThanOrEqual(8);
    expect(placed.top + 29).toBeLessThanOrEqual(600 - 8);
    expect(placed.arrow).toBeNull();
  });

  it('never puts the arrow into the tooltip’s rounded corner', () => {
    const placed = placeTooltip(
      { left: 790, top: 100, bottom: 120, width: 10 },
      { width: 120, height: 24 },
      viewport,
    );
    expect(placed.arrow).toBe(120 - 12);
  });

  it('goes above an element with no room below it', () => {
    const placed = placeTooltip(
      { left: 100, top: 570, bottom: 590, width: 40 },
      { width: 60, height: 20 },
      viewport,
    );
    expect(placed.side).toBe('top');
    expect(placed.top).toBe(570 - 8 - 20);
  });

  it('keeps inside the window at either edge', () => {
    expect(
      placeTooltip(
        { left: 0, top: 100, bottom: 120, width: 10 },
        { width: 200, height: 20 },
        viewport,
      ).left,
    ).toBe(8);
    expect(
      placeTooltip(
        { left: 790, top: 100, bottom: 120, width: 10 },
        { width: 200, height: 20 },
        viewport,
      ).left,
    ).toBe(800 - 200 - 8);
  });
});
