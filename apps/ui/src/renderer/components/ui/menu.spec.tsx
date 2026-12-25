// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { stubCssZoom } from '../../__tests__/stub-css-zoom';
import { stubTopLayer } from '../../__tests__/stub-top-layer';
import { POINTER_GRACE_MS } from '../use-pointer-grace';
import { Dialog } from './dialog';
import { Menu, type MenuGroup } from './menu';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

const rows = (el: HTMLElement): HTMLElement[] => [
  ...el.querySelectorAll<HTMLElement>('[role="option"]'),
];

const labels = (el: HTMLElement): (string | null)[] =>
  rows(el).map((r) => r.textContent);

const search = (el: HTMLElement): HTMLInputElement =>
  el.querySelector<HTMLInputElement>('input')!;

const type = (el: HTMLElement, text: string): void => {
  const input = search(el);
  act(() => {
    // React tracks the DOM value to dedupe change events; setting it through
    // the native setter is what makes onChange fire in a synthetic environment.
    // The descriptor comes off the element's OWN prototype — the element and
    // the test run in different realms, so the global HTMLInputElement is a
    // different constructor and its setter rejects this instance.
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input) as object,
      'value',
    )!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const hover = (el: HTMLElement, label: string): HTMLElement => {
  const row = rows(el).find((r) => r.textContent === label)!;
  act(() => {
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
  return row;
};

/** The highlighted row — the one painted with the accent background. */
const highlighted = (el: HTMLElement): (string | null)[] =>
  rows(el)
    .filter((r) => r.classList.contains('bg-accent'))
    .map((r) => r.textContent);

const press = (el: HTMLElement, key: string): void => {
  act(() => {
    el.querySelector('[role="listbox"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true }),
    );
  });
};

const BRANCHES: MenuGroup[] = [
  {
    items: [
      { value: 'main', label: 'main' },
      { value: 'feat/chips', label: 'feat/chips' },
      { value: 'fix/select', label: 'fix/select' },
    ],
  },
];

function open(
  groups: MenuGroup[] = BRANCHES,
  props: Partial<React.ComponentProps<typeof Menu>> = {},
): HTMLDivElement {
  return render(
    <Menu
      open
      groups={groups}
      value="main"
      onSelect={() => {}}
      onClose={() => {}}
      {...props}
    />,
  );
}

describe('Menu', () => {
  it('filters rows by the search query', () => {
    const el = open(BRANCHES, { searchPlaceholder: 'Search branches…' });

    type(el, 'fi');

    expect(labels(el)).toEqual(['fix/select']);
  });

  it('matches the full value behind an abbreviated label', () => {
    // A folder row's label is elided at the front (…/Projects/price-field), so
    // matching the label alone would find nothing for a search on the part
    // that was elided away — which is most of what the user can type.
    const el = open(
      [
        {
          items: [
            {
              value: '/Users/me/Desktop/Projects/price-field',
              label: '…/Desktop/Projects/price-field',
              title: '/Users/me/Desktop/Projects/price-field',
            },
          ],
        },
      ],
      { searchPlaceholder: 'Search folders…' },
    );

    type(el, 'users/me');

    expect(labels(el)).toEqual(['…/Desktop/Projects/price-field']);
  });

  it('keeps an action row visible through a filter that excludes it', () => {
    // "Choose folder…" is how the user escapes a search that matched nothing;
    // filtering it out by label would strand them in an empty menu.
    const el = open(
      [
        { label: 'Recents', items: [{ value: '/a/proj', label: '/a/proj' }] },
        {
          items: [{ value: 'browse', label: 'Choose folder…', action: true }],
        },
      ],
      { searchPlaceholder: 'Search folders…' },
    );

    type(el, 'zzz');

    expect(labels(el)).toEqual(['Choose folder…']);
  });

  it('highlights the row the cursor is over — not a different one', () => {
    // The regression pin for the hover handler's captured index. A counter
    // mutated across the render is a single binding every row's handler shares,
    // so each closure reads its FINAL value: hovering any row would highlight
    // the last one, and hovering the last would look like nothing happening.
    const el = open();

    expect(highlighted(el)).toEqual(['main']);

    hover(el, 'feat/chips');

    expect(highlighted(el)).toEqual(['feat/chips']);
  });

  it('moves the highlight with the arrow keys and commits with Enter', () => {
    const onSelect = vi.fn();
    const el = open(BRANCHES, { onSelect });

    press(el, 'ArrowDown');
    press(el, 'ArrowDown');
    press(el, 'Enter');

    expect(onSelect).toHaveBeenCalledWith('fix/select');
  });

  it('commits a row that survived the filter, not the one at that index before', () => {
    // The highlight indexes into the VISIBLE rows; if filtering did not reset
    // it, Enter after a search would fire whatever row now sat at the old
    // position — picking a branch the user never saw.
    const onSelect = vi.fn();
    const el = open(BRANCHES, {
      onSelect,
      searchPlaceholder: 'Search branches…',
    });

    press(el, 'ArrowDown');
    press(el, 'ArrowDown');
    type(el, 'main');
    press(el, 'Enter');

    expect(onSelect).toHaveBeenCalledWith('main');
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    const el = open(BRANCHES, { onClose });

    press(el, 'Escape');

    expect(onClose).toHaveBeenCalled();
  });

  it('closes on a click outside the panel', () => {
    const onClose = vi.fn();
    open(BRANCHES, { onClose });

    act(() => {
      document.body.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true }),
      );
    });

    expect(onClose).toHaveBeenCalled();
  });

  it('stays open for a click inside the panel', () => {
    const onClose = vi.fn();
    const el = open(BRANCHES, { onClose });

    act(() => {
      el.querySelector('[role="listbox"]')!.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true }),
      );
    });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes when focus enters a frame outside the panel', () => {
    const onClose = vi.fn();
    open(BRANCHES, { onClose });
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);

    act(() => {
      frame.focus();
      window.dispatchEvent(new Event('blur'));
    });

    expect(document.activeElement).toBe(frame);
    expect(onClose).toHaveBeenCalledTimes(1);
    frame.remove();
  });

  it('takes focus on open and draws NO ring around itself for it', () => {
    // REPORTED as a border to drop on the `+` menu, over a dark-theme
    // screenshot where a caramel outline traced the whole panel — measured in
    // the running app as `outline-color: --ring/50`, the base layer's
    // `outline-ring/50` applied because this panel is FOCUSED on every open so
    // the arrow keys have a listener. So it was a focus ring, drawn for a user
    // who had opened the menu by hovering.
    //
    // Both halves are asserted because either one alone is a false pin: the
    // focus is what SUMMONS the ring, so a spec that only read the class would
    // go on passing if the focus moved elsewhere and the class became
    // decoration. A CLASS assertion for the second half deliberately — jsdom
    // computes no layout and resolves no cascade, so the drawn outline is
    // unobservable here, and the declaration is the whole of the fix.
    const el = open();
    const panel = el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;

    expect(document.activeElement).toBe(panel);
    expect(panel.className).toContain('outline-none');
    // And the keyboard is not left without an indicator, which is the only
    // reason the ring could be dropped rather than retinted: the highlight sits
    // on row 0 from the moment the panel opens.
    expect(rows(el)[0]!.className).toContain('bg-accent');
  });
});

describe('Menu — the second level', () => {
  const AXES: MenuGroup[] = [
    {
      items: [
        {
          value: 'axis:effort',
          label: 'Effort',
          hint: 'high',
          submenu: [
            {
              items: [
                { value: 'effort:low', label: 'low' },
                { value: 'effort:high', label: 'high' },
              ],
            },
          ],
        },
        { value: 'plain', label: 'Plain row' },
      ],
    },
  ];

  /** The parent's rows container, and the child's. */
  const listboxes = (el: HTMLElement): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>('[role="listbox"]'),
  ];

  const axisRow = (el: HTMLElement): HTMLElement =>
    rows(el).find((r) => r.querySelector('span')?.textContent === 'Effort')!;

  function openAxis(el: HTMLElement): void {
    act(() => {
      axisRow(el).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  }

  /** Press a key IN the second level, where the user's focus actually is. */
  function pressInSubmenu(el: HTMLElement, key: string): void {
    act(() => {
      listboxes(el)[1]!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      );
    });
  }

  it('commits exactly once when Enter is pressed in the second level', () => {
    // The wrong-value double commit the propagation above would cause: the
    // parent's own Enter handler would commit whatever ITS highlight had
    // reached, alongside the value the user actually chose.
    const onSelect = vi.fn();
    const el = open(AXES, { onSelect });
    openAxis(el);

    pressInSubmenu(el, 'ArrowDown');
    pressInSubmenu(el, 'Enter');

    expect(onSelect.mock.calls).toEqual([['effort:high']]);
  });

  it('ArrowLeft backs out of the second level, keeping the first open', () => {
    // Before this the only way out was Escape, which closes the whole picker —
    // so a keyboard user who opened the wrong axis had to reopen the panel and
    // navigate back to where they were.
    const onClose = vi.fn();
    const el = open(AXES, { onClose });
    openAxis(el);
    expect(listboxes(el)).toHaveLength(2);

    pressInSubmenu(el, 'ArrowLeft');

    expect(listboxes(el)).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(axisRow(el).getAttribute('aria-expanded')).toBe('false');
  });
});

describe('Menu — reaching the second level with the pointer', () => {
  const GROUPS: MenuGroup[] = [
    {
      items: [
        {
          value: 'axis:colour',
          label: 'Change colour',
          submenu: [
            {
              items: [
                { value: 'colour:blue', label: 'Blue' },
                { value: 'colour:pink', label: 'Pink' },
              ],
            },
          ],
        },
        { value: 'analyze', label: 'Analyze thread…' },
      ],
    },
  ];

  const row = (el: HTMLElement, label: string): HTMLElement =>
    rows(el).find((r) => r.textContent === label)!;

  const parentHighlight = (el: HTMLElement): (string | null)[] =>
    highlighted(el.querySelector<HTMLElement>('[role="listbox"]')!);

  const submenuOpen = (el: HTMLElement): boolean =>
    el.querySelectorAll('[role="listbox"]').length === 2;

  const crossInto = (
    from: HTMLElement,
    to: HTMLElement,
    x: number,
    y: number,
  ): void => {
    act(() => {
      from.dispatchEvent(
        new MouseEvent('mouseout', {
          bubbles: true,
          relatedTarget: to,
          clientX: x,
          clientY: y,
        }),
      );
    });
  };

  const moveWithin = (target: HTMLElement, x: number, y: number): void => {
    act(() => {
      target.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }),
      );
    });
  };

  function withSubmenuAt(test: (el: HTMLElement) => void): void {
    vi.useFakeTimers();
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const box =
          this.getAttribute('data-slot') === 'menu-panel' && this.id !== ''
            ? { top: 0, bottom: 300, left: 300, right: 500 }
            : { top: 0, bottom: 0, left: 0, right: 0 };
        return {
          ...box,
          height: box.bottom - box.top,
          width: box.right - box.left,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      const el = open(GROUPS);
      act(() => {
        row(el, 'Change colour').dispatchEvent(
          new MouseEvent('mouseover', { bubbles: true }),
        );
      });
      expect(submenuOpen(el)).toBe(true);
      test(el);
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  }

  it('keeps the submenu while the pointer crosses another row toward it, then lets that row take over', () => {
    withSubmenuAt((el) => {
      crossInto(row(el, 'Change colour'), row(el, 'Analyze thread…'), 200, 20);

      expect(submenuOpen(el)).toBe(true);
      expect(parentHighlight(el)).toEqual(['Change colour']);

      act(() => {
        vi.advanceTimersByTime(POINTER_GRACE_MS - 1);
      });
      expect(submenuOpen(el)).toBe(true);

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(submenuOpen(el)).toBe(false);
      expect(parentHighlight(el)).toEqual(['Analyze thread…']);
    });
  });

  it('switches at once when the pointer moves away from the submenu', () => {
    withSubmenuAt((el) => {
      const analyze = row(el, 'Analyze thread…');
      crossInto(row(el, 'Change colour'), analyze, 200, 20);

      moveWithin(analyze, 150, 60);

      expect(submenuOpen(el)).toBe(false);
      expect(parentHighlight(el)).toEqual(['Analyze thread…']);
    });
  });

  it('keeps the submenu once the pointer reaches it across another row', () => {
    withSubmenuAt((el) => {
      const analyze = row(el, 'Analyze thread…');
      crossInto(row(el, 'Change colour'), analyze, 200, 20);
      crossInto(analyze, row(el, 'Pink'), 310, 40);

      act(() => {
        vi.advanceTimersByTime(POINTER_GRACE_MS);
      });

      expect(submenuOpen(el)).toBe(true);
      expect(row(el, 'Change colour').getAttribute('aria-expanded')).toBe(
        'true',
      );
    });
  });
});

describe('Menu — fitting the window', () => {
  /**
   * Open with the panel reporting a given rect.
   *
   * jsdom lays nothing out, so every `getBoundingClientRect` is zeroes and the
   * measurement under test can never fire on its own. The stub is scoped to the
   * PANEL and to the wrapper holding it (the ancestor mode's anchor), and
   * removed once the layout effect has run.
   */
  function openWithPanelRect(
    rect: { height: number },
    anchor: { top: number; bottom: number },
    props: Partial<React.ComponentProps<typeof Menu>> = {},
  ): HTMLDivElement {
    const zero = {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return this.querySelector(':scope > [data-slot="menu-panel"]')
            ? { ...zero, top: anchor.top, bottom: anchor.bottom }
            : zero;
        }
        return {
          ...zero,
          top: 0,
          bottom: rect.height,
          height: rect.height,
          // Comfortably inside the window, so the horizontal flip this shares
          // an effect with stays out of the way.
          left: 0,
          right: 200,
          width: 200,
        };
      });
    try {
      return open(BRANCHES, props);
    } finally {
      spy.mockRestore();
    }
  }

  const panel = (el: HTMLElement): HTMLElement =>
    el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;

  it('places a panel BELOW when the requested top has no room above', () => {
    // The reported Status select near the window top: 1px of room above, 120px
    // forced there, the panel cut off.
    const el = openWithPanelRect(
      { height: 341 },
      { top: 15, bottom: 55 },
      { side: 'top' },
    );

    expect(panel(el).className).toContain('top-full');
    expect(panel(el).className).not.toContain('bottom-full');
    expect(panel(el).style.maxHeight).toBe('');
  });
});

describe('Menu — escaping a clipping container', () => {
  const panel = (el: HTMLElement): HTMLElement =>
    el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;

  /** A trigger whose measured box is not the origin, so placement is readable. */
  function triggerAt(rect: Partial<DOMRect>): {
    ref: React.RefObject<HTMLElement | null>;
    el: HTMLButtonElement;
  } {
    const el = document.createElement('button');
    el.getBoundingClientRect = () =>
      ({ top: 0, bottom: 0, left: 0, right: 0, ...rect }) as DOMRect;
    return { ref: { current: el }, el };
  }

  /** The panel a row's `submenu` opened — the one carrying an id. */
  const secondLevel = (el: HTMLElement): HTMLElement =>
    el.querySelector<HTMLElement>('[data-slot="menu-panel"][id]')!;

  const ONE_ROW = { value: 'only', label: 'only' };
  const EIGHT_ROWS = Array.from({ length: 8 }, (_, i) => ({
    value: `row-${i}`,
    label: `row ${i}`,
  }));

  it('undoes a CSS zoom above its trigger, so the fixed panel lands at the trigger in viewport pixels', () => {
    const restore = stubCssZoom(0.5);
    try {
      const { ref } = triggerAt({
        top: 300,
        bottom: 340,
        left: 120,
        right: 260,
      });
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={ref}
          side="bottom"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      expect(panel(el).style.zoom).toBe('2');
      expect(panel(el).style.top).toBe('346px');
      expect(panel(el).style.left).toBe('120px');
    } finally {
      restore();
    }
  });

  it('follows its trigger when a box around it moves it with no window resize', () => {
    const notify: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify.push(callback);
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    try {
      const rect = { top: 300, bottom: 340, left: 120, right: 260 };
      const trigger = document.createElement('button');
      trigger.getBoundingClientRect = () => ({ ...rect }) as DOMRect;
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={{ current: trigger }}
          side="bottom"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      rect.left = 400;
      act(() => {
        for (const callback of notify) {
          callback();
        }
      });

      expect(panel(el).style.left).toBe('400px');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('pulls a floating panel back inside the window AFTER it has been placed', () => {
    // The placement takes two commits — one effect measures the trigger and
    // sets the offset, and only the render after that moves the panel — so a
    // correction that measured in the first commit was reading the panel where
    // it had not been placed yet. Reported as "окошко заходит за края
    // аппликэйшена, оно срезается": the landing card's branch picker, newly
    // anchored to the viewport, sat at `right: 1036` in a 1000px window.
    //
    // The stub tracks the panel's OWN offset rather than returning a fixed
    // rect, which is the whole point: a static rect overflows in both commits
    // and would pass with the defect in place.
    const { ref } = triggerAt({ top: 300, bottom: 340, left: 700, right: 840 });
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        }
        const left = Number.parseFloat((this as HTMLElement).style.left || '0');
        return {
          top: 346,
          bottom: 646,
          height: 300,
          left,
          right: left + 400,
          width: 400,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={ref}
          side="bottom"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      // 700 + 400 runs 76px past a 1024px window, so it comes back by that
      // much plus the margin — and stops there rather than oscillating.
      expect(panel(el).style.left).toBe(
        `${700 - (1100 - window.innerWidth) - 8}px`,
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('does not cap a floating panel from the commit BEFORE it is placed', () => {
    // The root cause of the reported "popover is cut", and it is upstream of
    // the placement itself. A floating panel is positioned in TWO commits — one
    // effect reads the trigger and sets the offset, and only the render after
    // that moves the panel — so in the first commit it is still sitting where
    // the ancestor classes put it. The horizontal correction survives that (it
    // re-runs and settles); the HEIGHT clamp does not, because nothing lowers
    // `maxHeight` again until the menu closes. A cap taken at the wrong
    // position was therefore frozen for the life of the open.
    //
    // Measured in the running app on the composer's Profile submenu: an
    // eight-row panel came out `maxHeight: 120px` — the FLOOR — while sitting
    // at `top: 715` in a 900px window, with over 170px of room and no need for
    // a cap at all.
    //
    // The stub reports an OVERFLOWING rect until the panel has been placed,
    // which is what the real first commit does; a static rect would overflow in
    // both commits and could not tell the two apart.
    const { ref } = triggerAt({ top: 100, bottom: 140, left: 120, right: 260 });
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        }
        const placed = (this as HTMLElement).style.top !== '';
        const top = placed
          ? Number.parseFloat((this as HTMLElement).style.top)
          : 700;
        return {
          top,
          bottom: top + 200,
          height: 200,
          left: 0,
          right: 200,
          width: 200,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={ref}
          side="bottom"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      // Placed under a trigger ending at 140, a 200px panel ends at 346 —
      // comfortably inside a 768px window. The unplaced first commit's 700+200
      // must not have left a cap behind.
      expect(panel(el).style.maxHeight).toBe('');
    } finally {
      spy.mockRestore();
    }
  });

  it('MOVES a submenu up when it would run off the bottom, rather than shortening it', () => {
    // REPORTED as "popover is cut", against the composer's Profile submenu:
    // `side='right'` pins the panel's top to the row that opened it and grows
    // DOWN, and that parent menu opens upward from a control at the foot of the
    // window — so a row low on screen put the submenu's tail off the bottom.
    //
    // Shortening is not the first answer here: a shortened submenu drops rows
    // from view, while a shifted one still sits beside its row — which is all
    // this placement ever promised.
    //
    // The stub tracks the panel's OWN top rather than returning a fixed rect,
    // for the reason the horizontal test above states: a static rect overflows
    // in both commits and would pass with the defect in place.
    const { ref } = triggerAt({ top: 900, bottom: 940, left: 120, right: 260 });
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        }
        const top = Number.parseFloat((this as HTMLElement).style.top || '0');
        return {
          top,
          bottom: top + 300,
          height: 300,
          left: 0,
          right: 200,
          width: 200,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={ref}
          side="right"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      // Placed at the row's top less the 5px nudge (895), a 300px panel ends at
      // 1195 — 435px past a 768px window's safe edge. It comes back by exactly
      // that, and STAYS the full height rather than being cut to the floor.
      const expected = 895 - (1195 - (window.innerHeight - 8));
      expect(panel(el).style.top).toBe(`${expected}px`);
      expect(panel(el).style.maxHeight).toBe('');
    } finally {
      spy.mockRestore();
    }
  });

  it('RE-PLACES the second level when the pointer moves to another row', () => {
    // REPORTED as "popover is cut", a second time and from the other end: the
    // shift above is only ever computed when the placement effects RUN, and
    // moving from one submenu row to the next runs none of them. React
    // reconciles the same element at the same position, so the panel keeps its
    // `box` while its content is swapped — and the effects are keyed on
    // `open`/`side`/`box` and on a trigger held in a mutable REF, none of which
    // changes when only `groups` does.
    //
    // Measured in the running app at 1440×920 on the composer's model-settings
    // menu: Model's submenu placed at `top: 714`, then Effort's taller panel
    // drawn at that same 714 and ending 30px past the window's edge — where
    // opening Effort FIRST places it correctly at 684.
    //
    // The stub sizes the second-level panel from its OWN rows, so the two
    // submenus genuinely differ in height; a fixed height could not tell a
    // re-measurement from a stale one.
    const TWO_LEVELS: MenuGroup[] = [
      {
        items: [
          { value: 'short', label: 'short', submenu: [{ items: [ONE_ROW] }] },
          { value: 'tall', label: 'tall', submenu: [{ items: EIGHT_ROWS }] },
        ],
      },
    ];
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const zero = { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        // The two rows that open a level, low in the window and 30px apart.
        if (this.getAttribute('role') === 'option') {
          const top =
            this.textContent === 'short'
              ? 600
              : this.textContent === 'tall'
                ? 630
                : null;
          return top === null
            ? zero
            : ({ top, bottom: top + 30, left: 120, right: 260 } as DOMRect);
        }
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return zero;
        }
        // The FIRST level is not floating here, so its own measurement only has
        // to stay clear of the flip and the clamp.
        if (this.id === '') {
          return {
            top: 500,
            bottom: 640,
            height: 140,
            left: 0,
            right: 200,
            width: 200,
            toJSON: () => ({}),
          } as DOMRect;
        }
        const height = this.querySelectorAll('[role="option"]').length * 40 + 8;
        const top = Number.parseFloat((this as HTMLElement).style.top || '0');
        return {
          top,
          bottom: top + height,
          height,
          left: 0,
          right: 200,
          width: 200,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      const el = render(
        <Menu
          open
          groups={TWO_LEVELS}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      // One row, 48px tall, hung off a row at 600: it fits where it is put.
      hover(el, 'short');
      expect(secondLevel(el).style.top).toBe('595px');

      // Eight rows are 328px, which from 625 would end at 953 — 193px past a
      // 768px window's safe edge. It comes back by exactly that, as it does
      // when it is the first level opened.
      hover(el, 'tall');
      expect(secondLevel(el).style.top).toBe('432px');
    } finally {
      spy.mockRestore();
    }
  });

  /** A fixed panel of a given natural height that honours its own inline cap. */
  function stubPanelHeight(natural: number): { restore: () => void } {
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        }
        const style = (this as HTMLElement).style;
        const cap = Number.parseFloat(style.maxHeight || '');
        const height = Number.isNaN(cap) ? natural : Math.min(natural, cap);
        const top = Number.parseFloat(style.top || '0');
        return {
          top,
          bottom: top + height,
          height,
          left: 0,
          right: 200,
          width: 200,
          toJSON: () => ({}),
        } as DOMRect;
      });
    return { restore: () => spy.mockRestore() };
  }

  const renderViewport = (
    ref: React.RefObject<HTMLElement | null>,
    side: 'top' | 'bottom' | 'right',
  ): HTMLDivElement =>
    render(
      <Menu
        open
        anchor="viewport"
        triggerRef={ref}
        side={side}
        groups={BRANCHES}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

  describe('above the phone tab bar', () => {
    const TAB_BAR_TOP = 700;

    function standTabBar(): () => void {
      const bar = document.createElement('nav');
      bar.setAttribute('data-slot', 'bottom-tab-bar');
      bar.getBoundingClientRect = () =>
        ({
          top: TAB_BAR_TOP,
          bottom: TAB_BAR_TOP + 48,
          left: 0,
          right: 390,
          height: 48,
          width: 390,
        }) as DOMRect;
      document.body.appendChild(bar);
      return () => bar.remove();
    }

    it('flips a panel up when its room below stops at the bar', () => {
      const { ref } = triggerAt({
        top: 400,
        bottom: 440,
        left: 120,
        right: 260,
      });
      const stub = stubPanelHeight(300);
      try {
        const below = renderViewport(ref, 'bottom');
        expect(panel(below).style.top).toBe('446px');
        expect(panel(below).style.bottom).toBe('');

        const removeBar = standTabBar();
        try {
          const el = renderViewport(ref, 'bottom');
          const placed = el.querySelectorAll<HTMLElement>(
            '[data-slot="menu-panel"]',
          );
          expect(placed[placed.length - 1]?.style.bottom).toBe(
            `${window.innerHeight - 400 + 6}px`,
          );
          expect(placed[placed.length - 1]?.style.top).toBe('');
        } finally {
          removeBar();
        }
      } finally {
        stub.restore();
      }
    });
  });

  describe('in the top layer', () => {
    let topLayer: ReturnType<typeof stubTopLayer>;
    beforeEach(() => {
      topLayer = stubTopLayer();
    });
    afterEach(() => {
      topLayer.restore();
    });

    const renderFloating = (
      wrap: (menu: React.ReactElement) => React.ReactElement,
    ): HTMLDivElement => {
      const { ref } = triggerAt({ top: 300, bottom: 340, left: 120 });
      return render(
        wrap(
          <Menu
            open
            anchor="viewport"
            triggerRef={ref}
            side="bottom"
            groups={BRANCHES}
            onSelect={() => {}}
            onClose={() => {}}
          />,
        ),
      );
    };

    it('lands over the dialog it was opened from', () => {
      renderFloating((menu) => (
        <Dialog open onClose={vi.fn()} title="Above">
          {menu}
        </Dialog>
      ));
      const floating = panel(document.body);

      expect(topLayer.shown).toHaveLength(2);
      expect(topLayer.shown.at(-1)).toBe(floating);
    });
  });
});

describe('Menu — a submenu beside the panel it came from', () => {
  const PANEL_W = 200;
  const PANEL_H = 300;
  const NESTED: MenuGroup[] = [
    {
      items: [
        {
          value: 'axis',
          label: 'Axis',
          submenu: [
            {
              items: [
                {
                  value: 'inner',
                  label: 'Inner',
                  submenu: [{ items: [{ value: 'leaf', label: 'leaf' }] }],
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  let wrappers: HTMLElement[] = [];
  afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.remove());
    wrappers = [];
  });

  /** A menu panel is PANEL_W × PANEL_H where its inline offsets put it; nothing else measures anything. */
  function withPanelGeometry(test: () => void): void {
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const isPanel = this.getAttribute('data-slot') === 'menu-panel';
        const style = (this as HTMLElement).style;
        const left = isPanel ? Number.parseFloat(style.left || '0') : 0;
        const top = isPanel ? Number.parseFloat(style.top || '0') : 0;
        const width = isPanel ? PANEL_W : 0;
        const height = isPanel ? PANEL_H : 0;
        return {
          top,
          bottom: top + height,
          left,
          right: left + width,
          width,
          height,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      test();
    } finally {
      spy.mockRestore();
    }
  }

  /** A trigger at a fixed box, as a menu's own trigger row would measure. */
  function anchorAt(
    rect: Partial<DOMRect>,
  ): React.RefObject<HTMLElement | null> {
    const el = document.createElement('button');
    el.getBoundingClientRect = () =>
      ({ top: 0, bottom: 0, left: 0, right: 0, ...rect }) as DOMRect;
    return { current: el };
  }

  const leftOf = (panel: HTMLElement): number =>
    Number.parseFloat(panel.style.left);

  const clickRow = (el: HTMLElement, label: string): void => {
    const row = rows(el).find(
      (r) => r.querySelector('span')?.textContent === label,
    )!;
    act(() => {
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };

  const levels = (el: HTMLElement): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>('[data-slot="menu-panel"]'),
  ];

  it('moves a second level with its parent panel when that panel moves with no window resize', async () => {
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const panel = this.closest<HTMLElement>('[data-slot="menu-panel"]');
        const left = Number.parseFloat(panel?.style.left || '0');
        const top = Number.parseFloat(panel?.style.top || '0');
        const width = panel ? PANEL_W : 0;
        const height = panel ? PANEL_H : 0;
        return {
          top,
          bottom: top + height,
          left,
          right: left + width,
          width,
          height,
          toJSON: () => ({}),
        } as DOMRect;
      });
    try {
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={anchorAt({
            top: 100,
            bottom: 140,
            left: 100,
            right: 200,
          })}
          side="bottom"
          groups={NESTED}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );
      clickRow(el, 'Axis');
      const [first, second] = levels(el);
      const before = leftOf(second!);

      await act(async () => {
        first!.style.left = '500px';
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      });

      expect(leftOf(second!)).toBe(before + 400);
    } finally {
      spy.mockRestore();
    }
  });

  it('lays a second level OVER the first, hiding it behind a back row, when neither side has room', () => {
    const { innerWidth } = window;
    Object.defineProperty(window, 'innerWidth', {
      value: 390,
      configurable: true,
    });
    try {
      withPanelGeometry(() => {
        const el = render(
          <Menu
            open
            anchor="viewport"
            triggerRef={anchorAt({
              top: 100,
              bottom: 140,
              left: 100,
              right: 200,
            })}
            side="bottom"
            groups={NESTED}
            onSelect={() => {}}
            onClose={() => {}}
          />,
        );
        clickRow(el, 'Axis');
        const [first, second] = levels(el);
        expect(leftOf(second!)).toBe(leftOf(first!));
        expect(second!.style.top).toBe(first!.style.top);
        expect(first!.className.split(/\s+/)).toContain('invisible');
        expect(second!.className.split(/\s+/)).toContain('visible');

        const back = second!.querySelector<HTMLButtonElement>(
          '[data-slot="menu-back"]',
        )!;
        expect(back.textContent).toBe('Axis');
        act(() => {
          back.click();
        });
        expect(levels(el)).toHaveLength(1);
        expect(levels(el)[0]!.className.split(/\s+/)).not.toContain(
          'invisible',
        );
      });
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: innerWidth,
        configurable: true,
      });
    }
  });

  function atPhoneWidth(test: () => void): void {
    const { innerWidth } = window;
    Object.defineProperty(window, 'innerWidth', {
      value: 390,
      configurable: true,
    });
    try {
      withPanelGeometry(test);
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: innerWidth,
        configurable: true,
      });
    }
  }

  const phoneMenu = (): HTMLElement =>
    render(
      <Menu
        open
        anchor="viewport"
        triggerRef={anchorAt({ top: 100, bottom: 140, left: 100, right: 200 })}
        side="bottom"
        groups={NESTED}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

  it('opens a level that would lie over its parent on a press only, never on the hover a tap brings', () => {
    atPhoneWidth(() => {
      const el = phoneMenu();
      const axis = rows(el).find(
        (r) => r.querySelector('span')?.textContent === 'Axis',
      )!;
      act(() => {
        axis.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      });
      expect(levels(el)).toHaveLength(1);

      clickRow(el, 'Axis');
      const [first, second] = levels(el);
      expect(leftOf(second!)).toBe(leftOf(first!));
    });
  });
});

describe('Menu — a dialog opened above it', () => {
  function pressOn(target: Element | null): void {
    act(() => {
      target?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
  }

  function renderUnderDialog(onClose: () => void): void {
    render(
      <>
        <button type="button">elsewhere</button>
        <Menu
          open
          groups={[{ items: [{ value: 'a', label: 'A' }] }]}
          onSelect={vi.fn()}
          onClose={onClose}
        />
        <Dialog open onClose={vi.fn()} title="Above">
          <input aria-label="Field above" />
        </Dialog>
      </>,
    );
  }

  it('stays open on a press inside that dialog', () => {
    const onClose = vi.fn();
    renderUnderDialog(onClose);

    pressOn(document.querySelector('[aria-label="Field above"]'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('still closes on a press outside both', () => {
    const onClose = vi.fn();
    renderUnderDialog(onClose);

    pressOn(container!.querySelector('button'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Menu — a third level beside every panel above it', () => {
  const GROUPS: MenuGroup[] = [
    {
      items: [
        {
          value: 'more',
          label: 'More settings',
          submenu: [
            {
              items: [
                {
                  value: 'compact',
                  label: 'Auto-compact',
                  submenu: [
                    {
                      items: [
                        { value: 'compact:50', label: '50%' },
                        { value: 'compact:80', label: '80%' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  /** The rows a panel draws itself, not the ones of the panels nested in it. */
  const ownRows = (panel: Element): string[] =>
    [...panel.querySelectorAll<HTMLElement>('[role="option"]')]
      .filter((row) => row.closest('[data-slot="menu-panel"]') === panel)
      .map((row) => row.textContent ?? '');

  const boxOf = (
    left: number,
    right: number,
    top: number,
    bottom: number,
  ): DOMRect => ({
    left,
    right,
    top,
    bottom,
    width: right - left,
    height: bottom - top,
    x: left,
    y: top,
    toJSON: () => ({}),
  });

  it('opens left of its holder, over the panel above, when the right is off the window', () => {
    const { innerWidth } = window;
    Object.defineProperty(window, 'innerWidth', {
      value: 800,
      configurable: true,
    });
    // The picker panel, the More settings panel that holds the row, and the
    // Auto-compact list (180 wide, 150 tall) that needs a place beside them.
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const own =
          this.getAttribute('data-slot') === 'menu-panel' ? ownRows(this) : [];
        if (own.includes('More settings')) {
          return boxOf(200, 440, 0, 300);
        }
        if (own.includes('Auto-compact')) {
          return boxOf(440, 640, 0, 300);
        }
        if (own.includes('50%')) {
          return boxOf(0, 180, 0, 150);
        }
        return boxOf(0, 0, 0, 0);
      });
    try {
      const el = open(GROUPS);
      hover(el, 'More settings');
      hover(el, 'Auto-compact');
      const list = el.querySelectorAll<HTMLElement>(
        '[data-slot="menu-panel"]',
      )[2]!;
      expect(ownRows(list)).toEqual(['50%', '80%']);

      // Right of the holder is off the window, so the list sits right against
      // its left edge, over the More settings panel, never across the stack.
      const left = Number.parseFloat(list.style.left);
      expect(left).toBe(440 - 6 - 180);
      const holder = boxOf(440, 640, 0, 300);
      expect(left + 180 <= holder.left).toBe(true);
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, 'innerWidth', {
        value: innerWidth,
        configurable: true,
      });
    }
  });
});

describe('Menu — stayOpenOnPick', () => {
  const NESTED: MenuGroup[] = [
    {
      items: [
        {
          value: 'axis:effort',
          label: 'Effort',
          submenu: [
            {
              items: [
                { value: 'effort:low', label: 'low' },
                { value: 'effort:high', label: 'high' },
                { value: 'effort:browse', label: 'Choose…', action: true },
              ],
            },
          ],
        },
      ],
    },
  ];

  const pick = (el: HTMLElement, label: string): void => {
    act(() => {
      rows(el)
        .find((r) => r.textContent === label)!
        .click();
    });
  };

  it('reports a pick two levels down and closes nothing', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const el = open(NESTED, { onSelect, onClose, stayOpenOnPick: true });

    pick(el, 'Effort');
    pick(el, 'high');

    expect(onSelect).toHaveBeenCalledWith('effort:high');
    expect(onClose).not.toHaveBeenCalled();
    expect(labels(el)).toContain('low');
  });
});

describe('Menu — giving focus back', () => {
  /** A ⋯ button and its menu, the way a page draws one. */
  function MenuButton({
    onPick,
  }: {
    onPick?: (value: string) => void;
  }): React.JSX.Element {
    const [isOpen, setOpen] = React.useState(false);
    const trigger = React.useRef<HTMLButtonElement | null>(null);
    return (
      <span className="relative">
        <button
          ref={trigger}
          type="button"
          data-menu-trigger
          onClick={() => setOpen((was) => !was)}>
          More
        </button>
        <Menu
          open={isOpen}
          groups={BRANCHES}
          triggerRef={trigger}
          onSelect={(value) => {
            setOpen(false);
            onPick?.(value);
          }}
          onClose={() => setOpen(false)}
        />
      </span>
    );
  }

  const trigger = (el: HTMLElement): HTMLButtonElement =>
    el.querySelector<HTMLButtonElement>('[data-menu-trigger]')!;

  function openFromTrigger(el: HTMLElement): void {
    trigger(el).focus();
    act(() => {
      trigger(el).click();
    });
    expect(document.activeElement?.getAttribute('data-slot')).toBe(
      'menu-panel',
    );
  }

  it('puts focus back on its trigger when Escape closes it', () => {
    const el = render(<MenuButton />);
    openFromTrigger(el);

    press(el, 'Escape');

    expect(rows(el)).toHaveLength(0);
    expect(document.activeElement).toBe(trigger(el));
  });
});

describe('Menu — a panel that would not land at its trigger', () => {
  const box = (
    top: number,
    right: number,
    bottom: number,
    left: number,
  ): DOMRect => ({
    top,
    right,
    bottom,
    left,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    toJSON: () => ({}),
  });

  /**
   * Opens a menu whose positioned ancestor is `page`, with the trigger at
   * `trigger`. jsdom lays nothing out and has no `offsetParent`, so both are
   * stubbed for the open's layout effects only.
   */
  function openInside(
    page: DOMRect,
    at: DOMRect,
    align: 'start' | 'end' = 'end',
  ): HTMLDivElement {
    const holder = document.createElement('div');
    document.body.appendChild(holder);
    const real = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetParent',
    );
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement) {
        return this.getAttribute('data-slot') === 'menu-panel' ? holder : null;
      },
    });
    const rect = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this === holder) {
          return page;
        }
        if (this.hasAttribute('data-menu-trigger')) {
          return at;
        }
        return box(0, 0, 0, 0);
      });
    try {
      return render(
        <span>
          <button type="button" data-menu-trigger>
            More
          </button>
          <Menu
            open
            groups={BRANCHES}
            side="bottom"
            align={align}
            onSelect={() => {}}
            onClose={() => {}}
          />
        </span>,
      );
    } finally {
      rect.mockRestore();
      if (real) {
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', real);
      } else {
        delete (HTMLElement.prototype as { offsetParent?: unknown })
          .offsetParent;
      }
      holder.remove();
    }
  }

  const panelOf = (el: HTMLElement): HTMLElement =>
    el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;

  it('places itself fixed under the trigger when its ancestor reaches far past it', () => {
    const el = openInside(box(38, 1440, 920, 64), box(176, 1288, 204, 1260));

    expect(panelOf(el).style.position).toBe('fixed');
    expect(panelOf(el).style.top).toBe('210px');
  });
});
