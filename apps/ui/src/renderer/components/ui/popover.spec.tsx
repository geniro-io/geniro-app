// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubCssZoom } from '../../__tests__/stub-css-zoom';
import { stubFocusVisible } from '../../__tests__/stub-focus-visible';
import { stubTopLayer } from '../../__tests__/stub-top-layer';
import { Dialog } from './dialog';
import { Menu } from './menu';
import { Popover, POPOVER_PANEL_SELECTOR } from './popover';

/**
 * The `anchor` contract, and only that.
 *
 * The default `ancestor` mode is absolute placement inside the nearest
 * positioned ancestor — which is CUT when that ancestor scrolls, and no CSS
 * restores it: `overflow-x: visible` cannot coexist with `overflow-y: auto`.
 * `viewport` mode exists to escape that, and these pin the two things a reader
 * would otherwise have to infer from a screenshot.
 */

const roots: Root[] = [];

function render(node: React.ReactNode): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(node);
  });
  return container;
}

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });
  document.body.replaceChildren();
});

/**
 * Stub the PANEL's own box, which jsdom reports as zero like everything else.
 *
 * On the prototype rather than the node: the panel is created inside
 * `Popover`, so a test has no handle on it before the placement effect reads
 * it. The trigger keeps its own-property stub, which wins over this.
 */
function stubPanelBox(size: { height: number; width: number }): () => void {
  const real = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    if (this.getAttribute?.('role') === 'dialog') {
      return {
        top: 0,
        left: 0,
        bottom: size.height,
        right: size.width,
        ...size,
      } as DOMRect;
    }
    return real.call(this);
  };
  return () => {
    Element.prototype.getBoundingClientRect = real;
  };
}

/** A panel whose box is what its cap leaves, as a browser lays it out. */
function stubCappedPanelBox(natural: number): () => void {
  const real = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    if (this.getAttribute?.('role') === 'dialog') {
      const cap = Number.parseFloat((this as HTMLElement).style.maxHeight);
      const height = Number.isNaN(cap) ? natural : Math.min(natural, cap);
      return {
        top: 0,
        left: 0,
        bottom: height,
        right: 260,
        height,
        width: 260,
      } as DOMRect;
    }
    return real.call(this);
  };
  return () => {
    Element.prototype.getBoundingClientRect = real;
  };
}

const panelOf = (container: HTMLElement): HTMLElement | null =>
  container.querySelector('[role="dialog"]');

/** A trigger whose rect the panel is meant to be measured against. */
function Harness({
  anchor,
  rect,
  side = 'bottom',
}: {
  anchor?: 'ancestor' | 'viewport';
  rect?: Partial<DOMRect>;
  side?: 'top' | 'bottom';
}): React.JSX.Element {
  const ref = { current: null as HTMLButtonElement | null };
  const setRef = (node: HTMLButtonElement | null): void => {
    ref.current = node;
    if (node && rect) {
      // jsdom lays nothing out, so every rect is zero — the panel's placement
      // is a function of THIS rect, and stubbing it is what makes the arithmetic
      // observable at all.
      node.getBoundingClientRect = () =>
        ({ top: 0, left: 0, bottom: 0, right: 0, ...rect }) as DOMRect;
    }
  };
  return (
    <span className="relative">
      <button ref={setRef} type="button">
        trigger
      </button>
      <Popover
        open
        onClose={vi.fn()}
        triggerRef={ref}
        side={side}
        align="end"
        anchor={anchor}
        label="panel">
        body
      </Popover>
    </span>
  );
}

describe('the shared floating surface', () => {
  it('is the SAME surface under the menu and the popover', () => {
    // `popoverSurface` exists so elevation, radius and border cannot drift
    // between two things the user reads as one object — the claim its own doc
    // comment makes. Asserting the constant's text would only restate the
    // source; what this compares is two independently rendered components,
    // so a hand-rolled panel on either side breaks it.
    //
    // It has teeth because that drift is what was reported: the menu read as an
    // outlined wireframe rather than a lifted surface, and the fix was to move
    // the separation off the border and onto a real shadow — in ONE place, for
    // both.
    const popover = render(<Harness />).querySelector('[role="dialog"]')!;
    const menu = render(
      <Menu
        open
        groups={[{ items: [{ value: 'a', label: 'A' }] }]}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    ).querySelector('[data-slot="menu-panel"]')!;

    for (const surface of [popover, menu]) {
      const classes = surface.className.split(/\s+/);
      expect(classes).toContain('shadow-panel-lg');
      expect(classes).toContain('border-border');
      expect(classes).toContain('rounded-card');
      expect(classes).toContain('bg-card');
    }
  });

  it('resets the white-space it would inherit from its trigger’s row', () => {
    // The panel renders INSIDE the trigger's wrapper, so a `nowrap` row (a chip
    // strip, a `truncate`d label) handed it `white-space: nowrap`: its prose ran
    // on one line and the panel scrolled sideways — the reported context
    // readout. jsdom applies no stylesheet, so the class IS the mechanism.
    const container = render(
      <div className="whitespace-nowrap">
        <Harness
          anchor="viewport"
          rect={{ top: 10, bottom: 30, left: 10, right: 40 }}
        />
      </div>,
    );
    expect(panelOf(container)?.className.split(/\s+/)).toContain(
      'whitespace-normal',
    );
  });
});

describe('Popover — anchor="ancestor" (the default)', () => {
  it('places itself with absolute offsets and no inline box', () => {
    const panel = panelOf(render(<Harness />));

    // The utilities ARE the placement in this mode; an inline `position` here
    // would mean the fixed branch had leaked into every existing call site.
    expect(panel?.className).toContain('top-full');
    expect(panel?.className).toContain('right-0');
    expect(panel?.style.position).toBe('');
  });
});

describe('Popover — anchor="viewport"', () => {
  it('measures the trigger and pins the panel to the viewport instead', () => {
    // A trigger INSIDE the window — jsdom's is 1024 wide, and the earlier
    // fixture put the trigger's right edge at 1354, which is off-screen. That
    // was invisible while the offset was copied straight through; it is not
    // once the panel is kept inside the window, and an assertion computed from
    // the same formula the code uses could not have caught it either way.
    const panel = panelOf(
      render(<Harness anchor="viewport" rect={{ bottom: 140, right: 900 }} />),
    );

    // `fixed` is the ONLY thing that escapes a clipping ancestor. The measured
    // failure was a 390px panel cut at x=1121 by the scrolling thread list,
    // hiding the first 233px of every sentence it held — half of cursor's
    // "cannot reopen" reason, and half of claude's copyable `--resume` line.
    expect(panel?.style.position).toBe('fixed');
    expect(panel?.style.top).toBe('146px'); // rect.bottom + the 6px gap
    expect(panel?.style.right).toBe('124px'); // 1024 − 900, the trigger's edge
    // And the absolute utilities are GONE — left in place they would fight the
    // inline box (`right-0` resolving against the wrapper, not the viewport).
    expect(panel?.className).not.toContain('top-full');
    expect(panel?.className).not.toContain('right-0');
  });

  it('undoes a CSS zoom above its trigger, and adds none where nothing is zoomed', () => {
    const plain = panelOf(
      render(<Harness anchor="viewport" rect={{ bottom: 140, right: 900 }} />),
    );
    expect(plain?.style.zoom).toBe('');

    const restore = stubCssZoom(0.5);
    try {
      const zoomed = panelOf(
        render(
          <Harness anchor="viewport" rect={{ bottom: 140, right: 900 }} />,
        ),
      );
      expect(zoomed?.style.zoom).toBe('2');
      expect(zoomed?.style.top).toBe('146px');
    } finally {
      restore();
    }
  });

  it('FLIPS above the trigger when the panel would run off the bottom', () => {
    // REPORTED as "этот поповер иногда заезжает за пределы окна видимого",
    // against a group's options opened on the last row of the sidebar: the
    // panel is `fixed` precisely so no ancestor can clip it, which also means
    // no ancestor can stop it. jsdom lays nothing out, so the panel's own
    // height is stubbed — it is the measurement the decision is made from, and
    // without it there is nothing to decide.
    const restore = stubPanelBox({ height: 300, width: 260 });
    try {
      // jsdom's window is 768 tall: a trigger ending at 700 leaves 62px below
      // and 700 above, so a 300px panel fits only upward.
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 680, bottom: 700, right: 900 }}
          />,
        ),
      );

      expect(panel?.style.bottom).toBe('94px'); // 768 − 680 + the 6px gap
      expect(panel?.style.top).toBe('');
    } finally {
      restore();
    }
  });

  it('keeps the requested side when the panel FITS there', () => {
    // The flip is a last resort, not a preference: a panel with room must not
    // move, or every popover in the app would jump to whichever side happened
    // to be roomier.
    const restore = stubPanelBox({ height: 120, width: 260 });
    try {
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 80, bottom: 100, right: 900 }}
          />,
        ),
      );

      expect(panel?.style.top).toBe('106px');
      expect(panel?.style.bottom).toBe('');
    } finally {
      restore();
    }
  });

  it('holds a panel too tall for EITHER side inside the window, scrolling', () => {
    // Nothing can be flipped to when both sides are short. Overflowing is the
    // one outcome that is never acceptable, so it scrolls inside itself.
    const restore = stubPanelBox({ height: 900, width: 260 });
    try {
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 380, bottom: 400, right: 900 }}
          />,
        ),
      );

      // 768 − 400 − 6 − 8 = 354 below, against 366 above — so it flips, and
      // the cap is what stops the 900px panel reaching past the top edge.
      expect(panel?.style.maxHeight).toBe('366px');
      expect(panel?.style.overflowY).toBe('auto');
    } finally {
      restore();
    }
  });

  it('flips a panel whose first pass already cut it to the requested side', () => {
    // 254px below and 466px above: a 400px panel fits upward only, and once it
    // is capped below it measures as if it fitted there.
    const restore = stubCappedPanelBox(400);
    try {
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 480, bottom: 500, right: 900 }}
          />,
        ),
      );

      expect(panel?.style.bottom).toBe('294px'); // 768 − 480 + the 6px gap
      expect(panel?.style.top).toBe('');
      expect(panel?.style.maxHeight).toBe('466px');
    } finally {
      restore();
    }
  });

  it('follows its trigger on a scroll outside the panel, not one inside it', () => {
    const rect = { top: 80, bottom: 100, right: 900 };
    const panel = panelOf(render(<Harness anchor="viewport" rect={rect} />))!;

    rect.bottom = 200;
    act(() => {
      panel.dispatchEvent(new Event('scroll'));
    });
    expect(panel.style.top).toBe('106px');

    act(() => {
      document.body.dispatchEvent(new Event('scroll'));
    });
    expect(panel.style.top).toBe('206px');
  });

  it('never lets a wide panel cross the far edge of the window', () => {
    // The same rule across. A right-aligned panel overflows to the LEFT, which
    // no vertical fix would have caught.
    const restore = stubPanelBox({ height: 100, width: 900 });
    try {
      const panel = panelOf(
        render(
          <Harness anchor="viewport" rect={{ bottom: 140, right: 700 }} />,
        ),
      );

      // Pinning the trigger's own edge would be `right: 324px`, putting the
      // panel's LEFT edge at 1024 − 324 − 900 = −200. The ceiling is
      // 1024 − 900 − 8, which lands that edge on the 8px margin instead.
      expect(panel?.style.right).toBe('116px');
    } finally {
      restore();
    }
  });

  it('anchors to the trigger’s TOP edge for side="top"', () => {
    // Asserted because the fixed branch computes `bottom` from the WINDOW
    // height, which the absolute mode never had to do (`bottom-full` resolves
    // against the ancestor) — so getting it wrong is invisible in the other
    // mode and would put the panel off-screen only in this one.
    const panel = panelOf(
      render(
        <Harness
          anchor="viewport"
          side="top"
          rect={{ top: 300, right: 500 }}
        />,
      ),
    );

    expect(panel?.style.position).toBe('fixed');
    expect(panel?.style.bottom).toBe(`${window.innerHeight - 300 + 6}px`);
    expect(panel?.style.top).toBe('');
  });

  it('flips a panel up when its room below stops at the phone tab bar', () => {
    const bar = document.createElement('nav');
    bar.setAttribute('data-slot', 'bottom-tab-bar');
    bar.getBoundingClientRect = () =>
      ({ top: 700, bottom: 748, left: 0, right: 390, height: 48 }) as DOMRect;
    const restore = stubPanelBox({ height: 300, width: 260 });
    try {
      const rect = { top: 400, bottom: 440, right: 300 };
      const clear = panelOf(render(<Harness anchor="viewport" rect={rect} />));
      expect(clear?.style.top).toBe('446px');

      document.body.appendChild(bar);
      const placed = panelOf(render(<Harness anchor="viewport" rect={rect} />));

      expect(placed?.style.bottom).toBe(`${window.innerHeight - 400 + 6}px`);
      expect(placed?.style.top).toBe('');
    } finally {
      bar.remove();
      restore();
    }
  });

  it('renders nothing until the trigger has been measured', () => {
    // Painting anyway would put the panel at the ancestor-relative position for
    // a frame before it jumped. No ref = no panel, rather than a misplaced one.
    const container = render(
      <Popover
        open
        onClose={vi.fn()}
        side="bottom"
        align="end"
        anchor="viewport"
        label="panel">
        body
      </Popover>,
    );

    expect(panelOf(container)).toBeNull();
  });
});

describe('Popover — anchor="viewport" on a phone-width window', () => {
  const realWidth = window.innerWidth;
  const setWidth = (width: number): void => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    });
  };

  beforeEach(() => {
    window.matchMedia = vi.fn((query: string) => {
      const max = /max-width: (\d+)px/.exec(query);
      return {
        matches: max !== null && window.innerWidth <= Number(max[1]),
      } as MediaQueryList;
    });
  });

  afterEach(() => {
    setWidth(realWidth);
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it.each([375, 390, 430, 620])(
    'spans a %ipx window between equal 12px margins, whatever width the caller asked for',
    (width) => {
      setWidth(width);
      const restore = stubPanelBox({ height: 200, width: 390 });
      try {
        const panel = panelOf(
          render(
            <Harness
              anchor="viewport"
              rect={{ bottom: 140, right: width - 10 }}
            />,
          ),
        );

        expect(panel?.style.left).toBe('12px');
        expect(panel?.style.right).toBe('12px');
        expect(panel?.style.width).toBe('auto');
        expect(panel?.style.maxWidth).toBe('none');
        expect(panel?.style.top).toBe('146px');
      } finally {
        restore();
      }
    },
  );

  it('still opens on its side of the trigger and flips when that side is short', () => {
    setWidth(390);
    const restore = stubPanelBox({ height: 300, width: 390 });
    try {
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 680, bottom: 700, right: 380 }}
          />,
        ),
      );

      expect(panel?.style.bottom).toBe('94px');
      expect(panel?.style.top).toBe('');
      expect(panel?.style.left).toBe('12px');
    } finally {
      restore();
    }
  });

  it('keeps the trigger-pinned placement from 40rem up', () => {
    setWidth(640);
    const restore = stubPanelBox({ height: 200, width: 390 });
    try {
      const panel = panelOf(
        render(
          <Harness anchor="viewport" rect={{ bottom: 140, right: 630 }} />,
        ),
      );

      expect(panel?.style.right).toBe('10px');
      expect(panel?.style.left).toBe('');
      expect(panel?.style.width).toBe('');
    } finally {
      restore();
    }
  });
});

describe('Popover — the top layer', () => {
  let topLayer: ReturnType<typeof stubTopLayer>;
  beforeEach(() => {
    topLayer = stubTopLayer();
  });
  afterEach(() => {
    topLayer.restore();
  });

  it('shows a viewport panel in the top layer once, over any stacking context above its trigger', () => {
    const container = render(
      <div style={{ position: 'absolute', zIndex: 30 }}>
        <Harness anchor="viewport" rect={{ bottom: 140, right: 900 }} />
      </div>,
    );
    const panel = panelOf(container)!;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    expect(panel.getAttribute('popover')).toBe('manual');
    expect(panel.matches(':popover-open')).toBe(true);
    expect(topLayer.shown).toEqual([panel]);
  });

  it('gives a viewport panel the height of its content, not the browser’s fit-content popover box', () => {
    const panel = panelOf(
      render(<Harness anchor="viewport" rect={{ bottom: 140, right: 900 }} />),
    )!;

    expect(panel.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['inset-auto', 'm-0', 'p-0', 'h-auto']),
    );
  });

  it('leaves an ancestor-anchored panel in its ancestor’s layer', () => {
    const panel = panelOf(render(<Harness />))!;

    expect(panel.hasAttribute('popover')).toBe(false);
    expect(topLayer.shown).toEqual([]);
  });
});

/**
 * A picker opened from INSIDE a floating panel.
 *
 * REPORTED as "вот здесь у нас сломан UI… я не скроллить не могу, не выбрать
 * ничего", against the board's Run settings: the popover's own box carries
 * `overflowY: auto` — how a panel too tall for the window scrolls rather than
 * overflowing — and CSS forces the other axis non-visible with it, so the
 * agent picker's `absolute` menu was cut on every side by the panel it opened
 * inside. The rows the user aimed at were outside the scroll box, so the
 * presses landed on nothing.
 */
describe('Popover — a menu opened inside it', () => {
  /** A popover holding a picker, both measured off stubbed rects. */
  function Nested({
    anchor,
  }: {
    anchor?: 'ancestor' | 'viewport';
  }): React.JSX.Element {
    const trigger = { current: null as HTMLButtonElement | null };
    const inner = { current: null as HTMLButtonElement | null };
    const stub =
      (ref: { current: HTMLButtonElement | null }, rect: Partial<DOMRect>) =>
      (node: HTMLButtonElement | null): void => {
        ref.current = node;
        if (node) {
          node.getBoundingClientRect = () =>
            ({ top: 0, left: 0, bottom: 0, right: 0, ...rect }) as DOMRect;
        }
      };
    return (
      <span className="relative">
        <button ref={stub(trigger, { bottom: 40, right: 300 })} type="button">
          settings
        </button>
        <Popover
          open
          onClose={vi.fn()}
          triggerRef={trigger}
          side="bottom"
          align="start"
          anchor={anchor}
          label="panel">
          <button
            ref={stub(inner, { top: 120, left: 60, bottom: 148, right: 220 })}
            type="button">
            pick
          </button>
          <Menu
            open
            side="bottom"
            triggerRef={inner}
            groups={[{ items: [{ value: 'a', label: 'A' }] }]}
            onSelect={vi.fn()}
            onClose={vi.fn()}
          />
        </Popover>
      </span>
    );
  }

  const menuOf = (container: HTMLElement): HTMLElement | null =>
    container.querySelector('[data-slot="menu-panel"]');

  it('lets it escape the panel, measured off its own trigger', () => {
    const container = render(<Nested anchor="viewport" />);
    const menu = menuOf(container);

    // `fixed` is what leaves the scroll box; the offsets are the inner
    // trigger's own rect, so the menu hangs off the control that opened it
    // rather than off the popover.
    expect(menu?.style.position).toBe('fixed');
    expect(menu?.style.top).toBe('154px'); // 148 + the 6px gap
    expect(menu?.style.left).toBe('60px');
  });

  it('keeps it INSIDE the popover’s DOM while it escapes visually', () => {
    // The two are not in tension and both are required: the popover closes on
    // a press it does not contain, so a menu portalled out of the panel would
    // close the popover under itself on the way to choosing a row. Escaping is
    // a matter of `position`, never of where the node lives.
    const container = render(<Nested anchor="viewport" />);

    expect(panelOf(container)?.contains(menuOf(container))).toBe(true);
  });

  it('leaves an ANCESTOR-anchored popover’s menus alone', () => {
    // That mode sets no overflow of its own, so it clips nothing and the
    // menus inside it keep the placement they already had.
    expect(menuOf(render(<Nested />))?.style.position).toBe('');
  });
});

describe('Popover — focus entering a frame', () => {
  function blurInto(frame: HTMLIFrameElement | null): void {
    act(() => {
      frame?.focus();
      window.dispatchEvent(new Event('blur'));
    });
  }

  it('closes on a frame outside the panel', () => {
    const onClose = vi.fn();
    const container = render(
      <>
        <iframe title="page" />
        <Popover open onClose={onClose} label="Panel">
          Body
        </Popover>
      </>,
    );

    blurInto(container.querySelector('iframe'));

    expect(document.activeElement?.tagName).toBe('IFRAME');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open on a frame inside the panel', () => {
    const onClose = vi.fn();
    const container = render(
      <Popover open onClose={onClose} label="Panel">
        <iframe title="page" />
      </Popover>,
    );

    blurInto(container.querySelector('iframe'));

    expect(document.activeElement?.tagName).toBe('IFRAME');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open when the window loses focus with no frame focused', () => {
    const onClose = vi.fn();
    render(
      <Popover open onClose={onClose} label="Panel">
        Body
      </Popover>,
    );

    blurInto(null);

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Popover — a dialog opened from inside it', () => {
  function press(target: Element | null): void {
    act(() => {
      target?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
  }

  function Hosting({ onClose }: { onClose: () => void }): React.JSX.Element {
    return (
      <>
        <button type="button">elsewhere</button>
        <Popover open onClose={onClose} label="Panel">
          <Dialog open onClose={vi.fn()} title="Page">
            <input aria-label="Field in the dialog" />
            <iframe title="page" />
          </Dialog>
        </Popover>
      </>
    );
  }

  it('stays open on a press inside that dialog, which lives in the body', () => {
    const onClose = vi.fn();
    render(<Hosting onClose={onClose} />);
    const field = document.querySelector('[aria-label="Field in the dialog"]');

    expect(field?.closest(POPOVER_PANEL_SELECTOR)).toBeNull();
    press(field);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open when focus enters a frame in that dialog', () => {
    const onClose = vi.fn();
    render(<Hosting onClose={onClose} />);

    act(() => {
      document.querySelector<HTMLIFrameElement>('iframe')?.focus();
      window.dispatchEvent(new Event('blur'));
    });

    expect(document.activeElement?.tagName).toBe('IFRAME');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('still closes on a press outside both', () => {
    const onClose = vi.fn();
    const container = render(<Hosting onClose={onClose} />);

    press(container.querySelector('button'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('still closes on a press elsewhere in a dialog that holds the popover', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={vi.fn()} title="Outer">
        <input aria-label="Outer field" />
        <Popover open onClose={onClose} label="Panel">
          Body
        </Popover>
      </Dialog>,
    );

    press(document.querySelector('[aria-label="Outer field"]'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Popover — Escape', () => {
  function press(key: string): void {
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    });
  }

  function mountInDialog(
    closeDialog: () => void,
    closePopover: () => void,
  ): (popoverOpen: boolean) => void {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    return (popoverOpen) => {
      act(() => {
        root.render(
          <Dialog open onClose={closeDialog} title="Outer">
            <div className="relative">
              <Popover open={popoverOpen} onClose={closePopover} label="Inner">
                panel
              </Popover>
            </div>
          </Dialog>,
        );
      });
    };
  }

  it('closes only the popover when it is opened inside a dialog', () => {
    const closeDialog = vi.fn();
    const closePopover = vi.fn();
    const draw = mountInDialog(closeDialog, closePopover);
    draw(false);
    draw(true);

    press('Escape');

    expect(closePopover).toHaveBeenCalledTimes(1);
    expect(closeDialog).not.toHaveBeenCalled();
  });

  it('hands Escape back to the dialog once the popover has closed', () => {
    const closeDialog = vi.fn();
    const draw = mountInDialog(closeDialog, () => {});
    draw(false);
    draw(true);
    draw(false);

    press('Escape');

    expect(closeDialog).toHaveBeenCalledTimes(1);
  });
});

describe('Popover — giving focus back', () => {
  function PopoverButton(): React.JSX.Element {
    const [isOpen, setOpen] = React.useState(false);
    const trigger = React.useRef<HTMLButtonElement | null>(null);
    return (
      <span className="relative">
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen((was) => !was)}>
          3 need setup
        </button>
        <Popover
          open={isOpen}
          onClose={() => setOpen(false)}
          triggerRef={trigger}
          label="Problems">
          <button type="button">Open MCP</button>
        </Popover>
      </span>
    );
  }

  it('puts focus back on its trigger when Escape closes it with focus inside', () => {
    const el = render(<PopoverButton />);
    const trigger = el.querySelector<HTMLButtonElement>('button')!;
    trigger.focus();
    act(() => {
      trigger.click();
    });
    const inside = document.querySelector<HTMLButtonElement>(
      `${POPOVER_PANEL_SELECTOR} button`,
    )!;
    inside.focus();

    act(() => {
      inside.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Popover — focus into the panel', () => {
  let focusVisible: ReturnType<typeof stubFocusVisible>;
  let topLayer: ReturnType<typeof stubTopLayer>;

  beforeEach(() => {
    focusVisible = stubFocusVisible();
    topLayer = stubTopLayer();
  });

  afterEach(() => {
    focusVisible.restore();
    topLayer.restore();
  });

  function Panel({
    focusInside,
    anchor,
    stops = ['First', 'Second'],
  }: {
    focusInside?: boolean;
    anchor?: 'ancestor' | 'viewport';
    stops?: string[];
  }): React.JSX.Element {
    const [isOpen, setOpen] = React.useState(false);
    const trigger = React.useRef<HTMLButtonElement | null>(null);
    return (
      <span className="relative">
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen((was) => !was)}>
          Settings
        </button>
        <button type="button" onClick={() => setOpen(true)}>
          Tag
        </button>
        <Popover
          open={isOpen}
          onClose={() => setOpen(false)}
          triggerRef={trigger}
          label="Settings panel"
          {...(focusInside === undefined ? {} : { focusInside })}
          {...(anchor === undefined ? {} : { anchor })}>
          <p>Some words</p>
          {stops.map((name) => (
            <button key={name} type="button">
              {name}
            </button>
          ))}
        </Popover>
      </span>
    );
  }

  const button = (name: string): HTMLButtonElement =>
    [...document.querySelectorAll('button')].find(
      (node) => node.textContent === name,
    )!;

  const openWith = (name: string, afterKey: boolean): void => {
    const opener = button(name);
    opener.focus();
    focusVisible.afterKey(afterKey);
    act(() => {
      opener.dispatchEvent(
        afterKey
          ? new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
          : new PointerEvent('pointerdown', { bubbles: true }),
      );
      opener.click();
    });
  };

  /** A mouse click or a tap on the control, which Chrome still reports as focus-visible after a key put focus there. */
  const pressOn = (name: string): void => {
    const target = button(name);
    act(() => {
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      target.click();
    });
  };

  const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    act(() => {
      document.activeElement?.dispatchEvent(event);
    });
    return event;
  };

  it('moves focus onto the first control when the keyboard opened it', () => {
    render(<Panel focusInside />);

    openWith('Settings', true);

    expect(document.activeElement).toBe(button('First'));
  });

  it('does the same when the panel is placed against the window and mounts a frame later', () => {
    render(<Panel focusInside anchor="viewport" />);

    openWith('Settings', true);

    expect(document.activeElement).toBe(button('First'));
  });

  it('leaves focus on the opener when a press or a tap opened it', () => {
    render(<Panel focusInside />);

    openWith('Settings', false);

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(button('Settings'));
  });

  it('leaves focus on the trigger of a panel that did not ask for it, whatever opened it', () => {
    render(<Panel />);

    openWith('Settings', true);

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(button('Settings'));
  });

  it('leaves focus where the user put it when they moved it before the panel mounted', () => {
    function Mover(): React.JSX.Element {
      const [isOpen, setOpen] = React.useState(false);
      const trigger = React.useRef<HTMLButtonElement | null>(null);
      React.useEffect(() => {
        if (isOpen) {
          button('Elsewhere').focus();
        }
      }, [isOpen]);
      return (
        <span className="relative">
          <button
            ref={trigger}
            type="button"
            onClick={() => setOpen((was) => !was)}>
            Settings
          </button>
          <button type="button">Elsewhere</button>
          <Popover
            open={isOpen}
            onClose={() => setOpen(false)}
            triggerRef={trigger}
            anchor="viewport"
            focusInside
            label="Settings panel">
            <button type="button">First</button>
          </Popover>
        </span>
      );
    }
    render(<Mover />);

    openWith('Settings', true);

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(button('Elsewhere'));
  });

  it('leaves focus alone when the panel has no control to take it', () => {
    render(<Panel focusInside stops={[]} />);

    openWith('Settings', true);

    expect(document.activeElement).toBe(button('Settings'));
  });

  it('gives focus back to the trigger when Escape closes it', () => {
    render(<Panel focusInside />);
    openWith('Settings', true);

    press('Escape');

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(button('Settings'));
  });

  it('gives focus back to the control that opened it, when that was not the trigger', () => {
    render(<Panel focusInside />);
    openWith('Tag', true);
    expect(document.activeElement).toBe(button('First'));

    press('Escape');

    expect(document.activeElement).toBe(button('Tag'));
  });

  it('leaves focus on the trigger when a press opens it after the keyboard opened and closed it', () => {
    render(<Panel focusInside />);
    openWith('Settings', true);
    expect(document.activeElement).toBe(button('First'));
    press('Escape');
    expect(document.activeElement).toBe(button('Settings'));

    pressOn('Settings');

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(button('Settings'));
  });

  it('takes focus again when the keyboard opens it after a press did', () => {
    render(<Panel focusInside />);
    pressOn('Settings');
    pressOn('Settings');
    expect(document.activeElement).toBe(button('Settings'));

    openWith('Settings', true);

    expect(document.activeElement).toBe(button('First'));
  });

  it('takes focus again each time the keyboard opens it', () => {
    render(<Panel focusInside />);
    openWith('Settings', true);
    press('Escape');

    openWith('Settings', true);

    expect(document.activeElement).toBe(button('First'));
  });

  describe('the key that opened it, still held', () => {
    it('does not repeat onto the control that took focus', () => {
      render(<Panel focusInside />);
      openWith('Settings', true);

      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
    });

    it('presses it again once the key is released', () => {
      render(<Panel focusInside />);
      openWith('Settings', true);
      press('Enter', { repeat: true });
      act(() => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }),
        );
      });

      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(false);
    });

    it('keeps guarding when only a modifier of the chord is released', () => {
      render(<Panel focusInside />);
      openWith('Settings', true);
      act(() => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }),
        );
      });

      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
    });

    it('lets a new key through, and its repeats', () => {
      render(<Panel focusInside />);
      openWith('Settings', true);

      expect(press('Space').defaultPrevented).toBe(false);
      expect(press('Space', { repeat: true }).defaultPrevented).toBe(false);
    });

    it('stops guarding once the panel closes', () => {
      render(<Panel focusInside />);
      openWith('Settings', true);
      act(() => {
        button('Settings').click();
      });
      expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
      button('Settings').focus();

      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(false);
    });

    it('guards nothing when a press opened it', () => {
      render(<Panel focusInside />);
      openWith('Settings', false);

      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(false);
    });
  });
});

describe('Popover — the row holding focus leaves', () => {
  function Shells({
    count,
    onReady,
  }: {
    count: number;
    onReady?: (finish: () => void) => void;
  }): React.JSX.Element | null {
    const trigger = React.useRef<HTMLButtonElement>(null);
    const [open, setOpen] = React.useState(false);
    const [rows, setRows] = React.useState(() =>
      Array.from({ length: count }, (_, at) => at + 1),
    );
    React.useEffect(() => {
      onReady?.(() => setRows([]));
    }, [onReady]);
    return (
      <>
        <main data-focus-home />
        {rows.length === 0 ? null : (
          <span className="relative">
            <button
              ref={trigger}
              type="button"
              onClick={() => setOpen((was) => !was)}>
              {rows.length} running
            </button>
            <Popover
              open={open}
              onClose={() => setOpen(false)}
              triggerRef={trigger}
              label="Shells">
              {rows.map((row) => (
                <button
                  key={row}
                  type="button"
                  onClick={() =>
                    setRows((was) => was.filter((each) => each !== row))
                  }>
                  Stop {row}
                </button>
              ))}
            </Popover>
          </span>
        )}
      </>
    );
  }

  async function stopFocused(count: number): Promise<HTMLButtonElement> {
    const el = render(<Shells count={count} />);
    const trigger = el.querySelector<HTMLButtonElement>('button')!;
    act(() => {
      trigger.click();
    });
    const stop = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === 'Stop 1',
    )!;
    stop.focus();
    await act(async () => {
      stop.click();
    });
    return trigger;
  }

  it('gives focus to the content region once the last row and its trigger are gone', async () => {
    await stopFocused(1);

    expect(document.activeElement).toBe(
      document.querySelector('[data-focus-home]'),
    );
  });

  it('gives focus to the content region when the trigger holding it leaves with the popover', async () => {
    let finish = (): void => undefined;
    const el = render(
      <Shells
        count={1}
        onReady={(end) => {
          finish = end;
        }}
      />,
    );
    const trigger = el.querySelector<HTMLButtonElement>('button')!;
    act(() => {
      trigger.click();
    });
    trigger.focus();

    await act(async () => {
      finish();
    });

    expect(document.activeElement).toBe(
      document.querySelector('[data-focus-home]'),
    );
  });

  it('gives focus to the trigger when another row keeps the popover on the page', async () => {
    const trigger = await stopFocused(2);

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Popover — focus the user moved elsewhere is left alone', () => {
  interface Handles {
    dropOther: () => void;
    close: () => void;
    unmount: () => void;
  }

  function HandsFocusOnLeaving({
    to,
  }: {
    to: React.RefObject<HTMLElement | null>;
  }): null {
    React.useLayoutEffect(
      () => () => {
        to.current?.focus();
      },
      [to],
    );
    return null;
  }

  function WithOther({
    onReady,
    handsOver = false,
  }: {
    onReady: (handles: Handles) => void;
    handsOver?: boolean;
  }): React.JSX.Element {
    const trigger = React.useRef<HTMLButtonElement>(null);
    const otherRef = React.useRef<HTMLButtonElement>(null);
    const [open, setOpen] = React.useState(true);
    const [other, setOther] = React.useState(true);
    const [rows, setRows] = React.useState([1, 2]);
    const [mounted, setMounted] = React.useState(true);
    React.useEffect(() => {
      onReady({
        dropOther: () => setOther(false),
        close: () => setOpen(false),
        unmount: () => setMounted(false),
      });
    }, [onReady]);
    return (
      <>
        <span className="relative">
          <button
            ref={trigger}
            type="button"
            onClick={() => setOpen((was) => !was)}>
            Shells
          </button>
          {mounted ? (
            <Popover
              open={open}
              onClose={() => setOpen(false)}
              triggerRef={trigger}
              label="Shells">
              {rows.map((row) => (
                <button
                  key={row}
                  type="button"
                  onClick={() =>
                    setRows((was) => was.filter((each) => each !== row))
                  }>
                  Stop {row}
                </button>
              ))}
            </Popover>
          ) : null}
        </span>
        {other ? (
          <button ref={otherRef} type="button">
            Other
          </button>
        ) : null}
        <iframe title="Artifact page" />
        {handsOver && open ? <HandsFocusOnLeaving to={otherRef} /> : null}
      </>
    );
  }

  function mount(handsOver = false): {
    handles: () => Handles;
    button: (label: string) => HTMLButtonElement;
  } {
    let handles: Handles | null = null;
    render(
      <WithOther
        handsOver={handsOver}
        onReady={(each) => {
          handles = each;
        }}
      />,
    );
    return {
      handles: () => handles!,
      button: (label) =>
        Array.from(document.querySelectorAll('button')).find(
          (each) => each.textContent === label,
        )!,
    };
  }

  it('does not pull focus to the trigger when an element outside the panel that held it leaves', async () => {
    const view = mount();
    view.button('Stop 1').focus();
    view.button('Other').focus();

    await act(async () => {
      view.handles().dropOther();
    });

    expect(document.activeElement).toBe(document.body);
  });

  it('keeps focus on the control it moved to when the row it left behind goes', async () => {
    const view = mount();
    const other = view.button('Other');
    view.button('Stop 1').focus();
    other.focus();

    await act(async () => {
      view.button('Stop 1').click();
    });

    expect(document.activeElement).toBe(other);
  });

  it('leaves focus in a frame the app gets no focus event from when the popover closes', async () => {
    const view = mount();
    const frame = document.querySelector('iframe')!;
    frame.contentDocument!.body.innerHTML = '<input />';
    view.button('Stop 1').focus();
    frame.contentDocument!.querySelector('input')!.focus();
    expect(document.activeElement).toBe(frame);

    await act(async () => {
      view.handles().close();
    });

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(frame);
  });

  it('gives focus to the trigger when focus is on nothing as it closes', async () => {
    const view = mount();
    view.button('Stop 1').focus();
    view.button('Stop 1').blur();

    await act(async () => {
      view.handles().close();
    });

    expect(document.activeElement).toBe(view.button('Shells'));
  });

  it('gives focus to the trigger when the popover unmounts while holding it', async () => {
    const view = mount();
    view.button('Stop 1').focus();

    await act(async () => {
      view.handles().unmount();
    });

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(view.button('Shells'));
  });

  it('does not take focus back from a control that took it in the same commit as it closed', async () => {
    const view = mount(true);
    const other = view.button('Other');
    view.button('Stop 1').focus();

    await act(async () => {
      view.handles().close();
    });

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(other);
  });
});

describe('Popover — the trigger leaves before the popover', () => {
  interface Handles {
    dropTrigger: () => void;
    dropRow: () => void;
  }

  function Anchored({
    onReady,
  }: {
    onReady: (handles: Handles) => void;
  }): React.JSX.Element {
    const trigger = React.useRef<HTMLButtonElement>(null);
    const [anchored, setAnchored] = React.useState(true);
    const [row, setRow] = React.useState(true);
    React.useEffect(() => {
      onReady({
        dropTrigger: () => setAnchored(false),
        dropRow: () => setRow(false),
      });
    }, [onReady]);
    return (
      <>
        <main data-focus-home />
        {anchored ? (
          <button ref={trigger} type="button">
            Answer
          </button>
        ) : null}
        <Popover
          open
          onClose={() => undefined}
          triggerRef={trigger}
          label="Answer">
          {row ? <button type="button">Send</button> : null}
        </Popover>
      </>
    );
  }

  it('gives focus to the content region when the row that held it goes and the trigger is already gone', async () => {
    let handles: Handles | null = null;
    render(
      <Anchored
        onReady={(each) => {
          handles = each;
        }}
      />,
    );
    const send = Array.from(document.querySelectorAll('button')).find(
      (each) => each.textContent === 'Send',
    )!;
    send.focus();
    await act(async () => {
      handles!.dropTrigger();
    });
    expect(document.activeElement).toBe(send);

    await act(async () => {
      handles!.dropRow();
    });

    expect(document.activeElement).toBe(
      document.querySelector('[data-focus-home]'),
    );
  });
});

describe('Popover — a dialog opened from one of its rows', () => {
  function RowOpeningDialog({
    chipLeaves = false,
  }: {
    chipLeaves?: boolean;
  }): React.JSX.Element {
    const trigger = React.useRef<HTMLButtonElement>(null);
    const [open, setOpen] = React.useState(false);
    const [dialog, setDialog] = React.useState(false);
    const [listed, setListed] = React.useState(true);
    return (
      <>
        <main data-focus-home />
        {chipLeaves && !listed ? null : (
          <span className="relative">
            <button
              ref={trigger}
              type="button"
              onClick={() => setOpen((was) => !was)}>
              2 running
            </button>
            <Popover
              open={open}
              onClose={() => setOpen(false)}
              triggerRef={trigger}
              label="Shells">
              {listed ? (
                <button type="button" onClick={() => setDialog(true)}>
                  Output
                </button>
              ) : null}
              <button type="button">Other</button>
            </Popover>
          </span>
        )}
        <Dialog open={dialog} onClose={() => setDialog(false)} title="Output">
          <button type="button" onClick={() => setListed(false)}>
            Stop
          </button>
        </Dialog>
      </>
    );
  }

  function openFromRow(chipLeaves = false): {
    trigger: HTMLButtonElement;
    row: HTMLElement;
  } {
    const el = render(<RowOpeningDialog chipLeaves={chipLeaves} />);
    const trigger = el.querySelector<HTMLButtonElement>('button')!;
    trigger.focus();
    act(() => {
      trigger.click();
    });
    const row = Array.from(
      document.querySelectorAll<HTMLElement>(
        `${POPOVER_PANEL_SELECTOR} button`,
      ),
    ).find((button) => button.textContent === 'Output')!;
    row.focus();
    act(() => {
      row.click();
    });
    return { trigger, row };
  }

  function press(label: string): void {
    const button = Array.from(
      document.querySelectorAll<HTMLElement>('button'),
    ).find((each) => each.textContent === label || each.ariaLabel === label)!;
    act(() => {
      button.click();
    });
  }

  it('gives focus back to the row once the dialog closes', () => {
    const { row } = openFromRow();

    press('Close');

    expect(document.activeElement).toBe(row);
  });

  it('gives focus back to the popover’s trigger once the dialog closes and the row has left the list', () => {
    const { trigger } = openFromRow();
    press('Stop');

    press('Close');

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('gives focus to the content region when the trigger left with the row', () => {
    openFromRow(true);
    press('Stop');
    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();

    press('Close');

    expect(document.activeElement).toBe(
      document.querySelector('[data-focus-home]'),
    );
  });
});
