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
  it('renders nothing while closed', () => {
    const el = render(
      <Menu
        open={false}
        groups={BRANCHES}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    expect(el.querySelector('[role="listbox"]')).toBeNull();
  });

  it('stands each row 40px tall on a phone and keeps the 30px row from sm up', () => {
    const el = open();

    expect(rows(el)).toHaveLength(3);
    for (const row of rows(el)) {
      const names = row.className.split(/\s+/);
      expect(names).toContain('min-h-menu-item');
      expect(names).toContain('max-sm:min-h-touch');
    }
  });

  it('keeps the phone menu room for as many rows as the 320px desktop cap holds', () => {
    const list = open().querySelector('[role="listbox"]')!;
    const names = list.className.split(/\s+/);
    const phoneCap = names.find((name) => name.startsWith('max-sm:max-h-'));
    const phoneRows = Number(
      /\(var\(--touch-height\)\*(\d+)\)/.exec(phoneCap ?? '')?.[1],
    );

    expect(names).toContain('max-h-[320px]');
    expect(phoneRows).toBeGreaterThanOrEqual(Math.ceil(320 / 30));
  });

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

  it('stacks a sub-label under its label, and leaves a row without one alone', () => {
    const el = open([
      {
        items: [
          {
            value: '/w/.claude',
            label: 'Work account',
            subLabel: '/Users/me/acme/.claude',
          },
          { value: '/p/.claude', label: '…/personal/.claude' },
        ],
      },
    ]);

    const rows = [...el.querySelectorAll('[role="option"]')];

    expect(rows[0]?.textContent).toContain('Work account');
    expect(
      rows[0]?.querySelector('[data-slot="menu-item-sublabel"]')?.textContent,
    ).toBe('/Users/me/acme/.claude');
    // Most rows in most menus carry none, and they must stay exactly one line:
    // an empty second line would add height to every menu in the app.
    expect(
      rows[1]?.querySelector('[data-slot="menu-item-sublabel"]'),
    ).toBeNull();
  });

  it('finds a row by its sub-label', () => {
    // The sub-label is on the row in plain sight, so a filter blind to it hides
    // rows whose visible text matches what was typed. Neither LABEL here
    // contains the needle.
    const el = open(
      [
        {
          items: [
            {
              value: '/w',
              label: 'Work account',
              subLabel: '/Users/me/acme/.claude',
            },
            {
              value: '/p',
              label: 'Personal account',
              subLabel: '/Users/me/home/.claude',
            },
          ],
        },
      ],
      { searchPlaceholder: 'Search config directories…' },
    );

    type(el, 'acme');

    // Read the rows rather than `labels`, which joins a row's whole text and
    // would pass on the sub-label alone even with the label arm deleted.
    const rows = [...el.querySelectorAll('[role="option"]')];
    expect(rows).toHaveLength(1);
    expect(
      rows[0]?.querySelector('[data-slot="menu-item-sublabel"]')?.textContent,
    ).toBe('/Users/me/acme/.claude');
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

  it('numbers rows continuously across groups when hovering', () => {
    // A group's rows are offset by every row above it. Numbering per group
    // instead would make a hover in the second group highlight a row in the
    // first — and the offset is exactly what the removed counter used to do.
    // The second row of EACH group, so numbering per group would light up both.
    const el = open([
      {
        label: 'Agents',
        items: [
          { value: 'claude', label: 'claude' },
          { value: 'cursor', label: 'cursor' },
        ],
      },
      {
        label: 'Teams',
        items: [
          { value: 'team:review', label: 'Review team' },
          { value: 'team:ship', label: 'Ship team' },
        ],
      },
    ]);

    hover(el, 'Ship team');

    expect(highlighted(el)).toEqual(['Ship team']);
  });

  it('commits the hovered row on Enter', () => {
    // Hover and the arrow keys drive ONE highlight, so a mis-set hover index
    // silently redirects the keyboard commit too.
    const onSelect = vi.fn();
    const el = open(BRANCHES, { onSelect });

    hover(el, 'feat/chips');
    press(el, 'Enter');

    expect(onSelect).toHaveBeenCalledWith('feat/chips');
  });

  it('moves the highlight with the arrow keys and commits with Enter', () => {
    const onSelect = vi.fn();
    const el = open(BRANCHES, { onSelect });

    press(el, 'ArrowDown');
    press(el, 'ArrowDown');
    press(el, 'Enter');

    expect(onSelect).toHaveBeenCalledWith('fix/select');
  });

  it('wraps the highlight around the ends of the list', () => {
    const onSelect = vi.fn();
    const el = open(BRANCHES, { onSelect });

    // From the first row, Up wraps to the last rather than sticking.
    press(el, 'ArrowUp');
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

  it('stays open when the window loses focus with no frame focused', () => {
    const onClose = vi.fn();
    open(BRANCHES, { onClose });

    act(() => {
      (document.activeElement as HTMLElement).blur();
      window.dispatchEvent(new Event('blur'));
    });

    expect(document.activeElement).toBe(document.body);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says so when nothing matches', () => {
    const el = open(BRANCHES, { searchPlaceholder: 'Search branches…' });

    type(el, 'nothing-here');

    expect(rows(el)).toHaveLength(0);
    expect(el.textContent).toContain('No matches');
  });

  it('sizes the panel to its longest row, between a floor and a ceiling', () => {
    // The panel used to take its shrink-to-fit width and land exactly on
    // `min-w-[224px]` whatever its rows said, so every label truncated inside a
    // panel with room to spare — measured in the running app as the composer's
    // model-settings panel at 210px with `Approval` clipped to `Appro…`, and
    // 216px with nothing clipped once the panel asks for its content.
    //
    // A CLASS assertion deliberately: jsdom computes no layout, so the width
    // itself is unobservable here — but WHICH sizing the panel declares is the
    // DOM fact that decides it, and it is the half that regressed.
    const el = open();
    const panel = el.querySelector('[data-slot="menu-panel"]')!;

    expect(panel.className).toContain('w-max');
    // The bounds stay: never narrower than the floor, never past the cap, and
    // a row longer than the cap still truncates the way it always did.
    expect(panel.className).toContain('min-w-[224px]');
    expect(panel.className.split(/\s+/)).toContain(
      'max-w-[min(384px,calc(100vw-16px))]',
    );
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

  it('moves focus into the panel on open without scrolling any ancestor', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      const el = open();

      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      expect(document.activeElement).toBe(
        el.querySelector('[data-slot="menu-panel"]'),
      );
    } finally {
      focus.mockRestore();
    }
  });

  it('lets a caller in a narrow container pin the width instead', () => {
    // The chat sidebar's own override — measured at 260px, a menu sized by its
    // longest row came out 257px inside a 235px slot and was clipped by the
    // list's scroll container. That caller passes `w-52`, and it has to WIN
    // over the sizing above or the fix for one surface breaks the other.
    const el = open(BRANCHES, { className: 'min-w-0 w-52' });
    const panel = el.querySelector('[data-slot="menu-panel"]')!;

    expect(panel.className).toContain('w-52');
    expect(panel.className).not.toContain('w-max');
  });

  it('draws no block for a group with no rows, so the group after it carries no stray hairline', () => {
    // A caller composes groups from data, so an empty block is ordinary — the
    // context-window chip's sizes group is empty on a model that offers one
    // fixed window. Rendered, it was a blank band with the next group's
    // separator beneath it, which is what "it didnt load contexts for cursor"
    // was actually looking at. The search path already dropped empty groups;
    // the unfiltered path did not.
    const el = open([
      { items: [] },
      { items: [{ value: 'default', label: 'model default' }] },
    ]);

    expect(el.querySelectorAll('[data-slot="menu-group"]')).toHaveLength(1);
    expect(
      el.querySelector('[data-slot="menu-group"]')!.className,
    ).not.toContain('border-t');
    expect(labels(el)).toEqual(['model default']);
  });

  it('renders a group NOTE as prose beneath its rows’ block, distinct from a heading', () => {
    const el = open([
      {
        label: 'Sizes',
        note: 'kimi-k3 runs at one fixed context window.',
        items: [{ value: 'default', label: 'model default' }],
      },
    ]);

    const note = el.querySelector('[data-slot="menu-group-note"]')!;
    expect(note.textContent).toBe('kimi-k3 runs at one fixed context window.');
    // Not folded into the heading: the heading is an 11px uppercase
    // micro-label, and a sentence set that way outweighs every row under it.
    expect(
      el.querySelector('[data-slot="menu-group-heading"]')!.textContent,
    ).toBe('Sizes');
    expect(note.className).not.toContain('uppercase');
  });

  it('renders a group heading at full token contrast, no opacity modifier', () => {
    // Regression pin: an opacity modifier on this token (`/75`) would lower
    // the heading's contrast against the popover background — jsdom computes
    // no layout, so this cannot measure the resulting ratio, only that the
    // class list carries the bare token and never a suffixed variant.
    const el = open([
      { label: 'Agents', items: [{ value: 'claude', label: 'claude' }] },
    ]);

    const heading = el.querySelector('[data-slot="menu-group-heading"]')!;
    expect(heading.textContent).toBe('Agents');
    // Exact-token match on the split class list — `toContain` on the whole
    // string would also match a suffixed variant like
    // `text-muted-foreground/75`, which is exactly what this pins the absence
    // of.
    const classes = heading.className.split(/\s+/);
    expect(classes).toContain('text-hint');
    expect(classes.some((c) => c.startsWith('text-hint/'))).toBe(false);
  });

  it('rounds a row at the 8px menu item radius', () => {
    const el = open([{ items: [{ value: 'rename', label: 'Rename' }] }]);

    const classes = el.querySelector('[role="option"]')!.className.split(/\s+/);
    expect(classes).toContain('rounded-lg');
    expect(classes).not.toContain('rounded-md');
  });

  it('draws a shortcut as a keycap and a hint as plain text', () => {
    const el = open([
      {
        items: [
          { value: 'rename', label: 'Rename', shortcut: 'F2' },
          { value: 'cursor', label: 'Cursor', hint: 'ACP' },
        ],
      },
    ]);

    const keycap = el.querySelector('[data-slot="menu-item-shortcut"]')!;
    expect(keycap.tagName).toBe('KBD');
    expect(keycap.textContent).toBe('F2');
    expect(el.querySelectorAll('kbd')).toHaveLength(1);
    expect(el.querySelector('[data-slot="menu-item-hint"]')!.textContent).toBe(
      'ACP',
    );
  });

  it('keeps a greyed row’s hint in the muted ink, and a live row’s in the hint ink', () => {
    const el = open([
      {
        items: [
          { value: 'cursor', label: 'Cursor', hint: 'ACP' },
          {
            value: 'browse',
            label: 'Choose a folder…',
            hint: 'On your Mac',
            disabled: true,
          },
        ],
      },
    ]);

    const [live, greyed] = [
      ...el.querySelectorAll('[data-slot="menu-item-hint"]'),
    ].map((hint) => hint.className.split(/\s+/));
    expect(live).toContain('text-hint');
    expect(live).not.toContain('text-muted-foreground');
    expect(greyed).toContain('text-muted-foreground');
    expect(greyed).not.toContain('text-hint');
    expect(greyed!.some((name) => name.includes('opacity'))).toBe(false);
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

  it('moves focus back to the panel without scrolling when its second level closes', () => {
    const el = open(AXES);
    openAxis(el);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      pressInSubmenu(el, 'ArrowLeft');

      expect(listboxes(el)).toHaveLength(1);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    } finally {
      focus.mockRestore();
    }
  });

  it('advertises the panel behind an axis row instead of marking it chosen', () => {
    // A row that OPENS a level is a heading with a value on it, not a choice —
    // so it must not claim `aria-selected`, and it must say what it controls.
    const el = open(AXES);
    const row = axisRow(el);

    expect(row.getAttribute('aria-haspopup')).toBe('listbox');
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(row.hasAttribute('aria-selected')).toBe(false);
    // …and a plain row keeps it, so this is a distinction rather than a
    // blanket removal.
    expect(
      rows(el)
        .find((r) => r.querySelector('span')?.textContent === 'Plain row')
        ?.hasAttribute('aria-selected'),
    ).toBe(true);

    openAxis(el);
    expect(axisRow(el).getAttribute('aria-expanded')).toBe('true');
    const controls = axisRow(el).getAttribute('aria-controls');
    expect(controls).not.toBeNull();
    // By id rather than a selector: `useId` mints `:r0:`-shaped ids, which need
    // escaping in a selector and none in `getElementById`.
    expect(document.getElementById(controls!)).toBe(
      listboxes(el)[1]!.closest('[data-slot="menu-panel"]'),
    );
  });

  it('keeps the second level OUT of the first one’s listbox, and inside its panel', () => {
    // Two rules at once, and they pull in opposite directions: a `listbox` may
    // own only `option`/`group` children, so a nested one makes a screen reader
    // compute the wrong set size for the outer list — while the outside-click
    // guard asks `panel.contains(target)`, so a click two levels down must
    // still be a descendant or choosing a value would close the menu under
    // itself.
    const el = open(AXES);
    openAxis(el);

    const [parentList, childList] = listboxes(el);
    expect(childList).toBeDefined();
    expect(parentList!.contains(childList!)).toBe(false);

    const parentPanel = el.querySelector<HTMLElement>(
      '[data-slot="menu-panel"]',
    )!;
    expect(parentPanel.contains(childList!)).toBe(true);
  });

  it('does not drive the FIRST level with a key pressed in the second', () => {
    // The child is rendered inside the parent's DOM, so without
    // `stopPropagation` every arrow press moved BOTH highlights and the parent
    // painted its accent on a row that was not the one whose submenu is open.
    const el = open(AXES);
    openAxis(el);
    const before = highlighted(listboxes(el)[0]!);

    pressInSubmenu(el, 'ArrowDown');

    expect(highlighted(listboxes(el)[0]!)).toEqual(before);
    // …and the press DID reach the level it was pressed in.
    expect(highlighted(listboxes(el)[1]!)).toEqual(['high']);
  });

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

  it('lets a key it does NOT handle reach the ancestors', () => {
    // `Menu` backs every picker in the app and renders inside whatever opened
    // it. `Dialog` traps Tab on its card and closes on Escape from a `document`
    // listener; `App` binds ⌥⌘L on `window`. React's stopPropagation stops the
    // NATIVE event at its root container, below all three — so stopping every
    // key let Tab escape the modal focus trap for as long as a picker was open.
    const el = open(AXES);
    openAxis(el);
    const seen: string[] = [];
    const onWindowKey = (event: KeyboardEvent): void => {
      seen.push(event.key);
    };
    window.addEventListener('keydown', onWindowKey);
    try {
      pressInSubmenu(el, 'Tab');
      pressInSubmenu(el, 'l');
      // …and the ones it DOES consume are still stopped, or the second level
      // would go back to driving the first.
      pressInSubmenu(el, 'ArrowDown');
    } finally {
      window.removeEventListener('keydown', onWindowKey);
    }

    expect(seen).toEqual(['Tab', 'l']);
  });

  it('ArrowLeft in the SEARCH field moves the caret rather than closing the level', () => {
    // The model list is the one submenu with a search field, and it is focused
    // the moment the level opens — so backing out on ArrowLeft would discard a
    // half-typed query over the very list the field exists for.
    const el = open([
      {
        items: [
          {
            value: 'axis:model',
            label: 'Model',
            submenuSearchPlaceholder: 'Search models…',
            submenu: [{ items: [{ value: 'model:opus', label: 'opus' }] }],
          },
        ],
      },
    ]);
    act(() => {
      rows(el)[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const field = [...el.querySelectorAll('input')].at(-1)!;
    expect(field.getAttribute('placeholder')).toBe('Search models…');

    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
    });

    // Still open: two panels, the child among them.
    expect(el.querySelectorAll('[role="listbox"]')).toHaveLength(2);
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

describe('Menu — a row that carries a colour', () => {
  const row = (el: HTMLElement, label: string): HTMLElement =>
    [...el.querySelectorAll<HTMLElement>('[role="option"]')].find((node) =>
      node.textContent?.includes(label),
    )!;

  it('draws the colour as a LEFT BORDER, from the palette', () => {
    // Asked for in those words — "там должен быть просто левый бордер вот этого
    // же цвета". A border rather than a second glyph: the row already leads
    // with an icon saying what KIND of thing it is, and an edge stripe is read
    // by position while costing the label no width. It is also how the sidebar
    // already draws a group's colour, so a named agent configuration and a chat
    // group wear theirs the same way.
    //
    // Asserted on the class, because jsdom loads no stylesheet — and on the
    // PALETTE's class specifically, since a raw colour here is an eslint error.
    const el = render(
      <Menu
        open
        groups={[
          {
            items: [
              { value: 'a', label: 'work', accent: 'teal' as const },
              { value: 'b', label: 'plain' },
            ],
          },
        ]}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    expect(row(el, 'work').className).toContain('border-l-group-teal');
    expect(row(el, 'work').className).toContain('border-l-2');
  });

  it('leaves an uncoloured row exactly as it was', () => {
    // Most rows in most menus have no colour. A transparent placeholder border
    // would shift every label by its width for the sake of the few that do.
    const el = render(
      <Menu
        open
        groups={[
          {
            items: [
              { value: 'a', label: 'work', accent: 'teal' as const },
              { value: 'b', label: 'plain' },
            ],
          },
        ]}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    expect(row(el, 'plain').className).not.toContain('border-l-2');
    expect(row(el, 'plain').className).not.toMatch(/border-l-group-/);
  });

  it('pulls the left padding back by the border, so labels stay on one line', () => {
    // Otherwise a coloured row's label sits 2px right of its uncoloured
    // neighbours', which on a list where only some directories are named reads
    // as two indents rather than as one list.
    const el = render(
      <Menu
        open
        groups={[
          {
            items: [
              { value: 'a', label: 'work', accent: 'blue' as const },
              { value: 'b', label: 'plain' },
            ],
          },
        ]}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    // `px-[9px]` on a plain row; the coloured row takes 7px plus a 2px border.
    expect(row(el, 'work').className).toContain('pl-[7px]');
    expect(row(el, 'work').className).not.toMatch(/(^| )pl-2\.5( |$)/);
    expect(row(el, 'plain').className).toContain('px-[9px]');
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

  it('places a panel ABOVE when the requested bottom has no room below', () => {
    const el = openWithPanelRect(
      { height: 341 },
      { top: 600, bottom: 640 },
      { side: 'bottom' },
    );

    expect(panel(el).className).toContain('bottom-full');
    expect(panel(el).className).not.toContain('top-full');
    expect(panel(el).style.maxHeight).toBe('');
  });

  it('keeps the requested side when the panel fits there', () => {
    // Room above 386, below 300: a 300px panel fits above, where it was asked.
    const el = openWithPanelRect(
      { height: 300 },
      { top: 400, bottom: 454 },
      { side: 'top' },
    );

    expect(panel(el).className).toContain('bottom-full');
    expect(panel(el).style.maxHeight).toBe('');
  });

  it('keeps the requested side, capped, when the other side has no more room', () => {
    // 600px panel: above 386, below 314 — neither fits, the requested top is
    // kept and capped to its room.
    const el = openWithPanelRect(
      { height: 600 },
      { top: 400, bottom: 440 },
      { side: 'top' },
    );

    expect(panel(el).className).toContain('bottom-full');
    expect(panel(el).style.maxHeight).toBe('386px');
  });

  it('caps a panel that fits on neither side to the larger room, below the old 120px floor too', () => {
    // 900px panel, trigger 300-340: above 286, below 414. It goes where there
    // is more room and takes exactly that room, so it stays inside the window.
    const el = openWithPanelRect(
      { height: 900 },
      { top: 300, bottom: 340 },
      { side: 'top' },
    );

    expect(panel(el).className).toContain('top-full');
    expect(panel(el).style.maxHeight).toBe(
      `${window.innerHeight - 340 - 6 - 8}px`,
    );
  });

  it('never caps below zero when the trigger leaves no room on either side', () => {
    const el = openWithPanelRect(
      { height: 900 },
      { top: 8, bottom: window.innerHeight - 8 },
      { side: 'bottom' },
    );

    expect(panel(el).style.maxHeight).toBe('0px');
  });

  it('leaves a panel that FITS at its natural height', () => {
    const el = openWithPanelRect(
      { height: 341 },
      { top: 400, bottom: 440 },
      { side: 'top' },
    );

    expect(panel(el).style.maxHeight).toBe('');
  });

  it('drops the cap when the menu closes, so the next open re-measures', () => {
    const el = openWithPanelRect(
      { height: 900 },
      { top: 300, bottom: 340 },
      { side: 'top' },
    );
    expect(panel(el).style.maxHeight).not.toBe('');
    expect(panel(el).className).toContain('top-full');

    act(() => {
      root!.render(
        <Menu
          open={false}
          groups={BRANCHES}
          value="main"
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );
    });
    act(() => {
      root!.render(
        <Menu
          open
          groups={BRANCHES}
          value="main"
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );
    });

    // Re-opened with jsdom's zeroed rects — a zero-height panel needs no cap.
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

  it('positions from the VIEWPORT when asked, not from its ancestor', () => {
    // The whole point of the mode: an absolute panel is cut by any ancestor
    // that scrolls, and `overflow-x: visible` cannot be restored on a box that
    // scrolls vertically. Only a fixed panel leaves the clip.
    const { ref } = triggerAt({ top: 300, bottom: 340, left: 120, right: 260 });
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

    expect(panel(el).style.position).toBe('fixed');
    // Below the trigger's bottom edge, measured — not `top-full`, which is an
    // offset inside the clipping ancestor.
    expect(panel(el).style.top).toBe('346px');
    expect(panel(el).style.left).toBe('120px');
    expect(panel(el).className).not.toContain('top-full');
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

  it("pushes an end-aligned floating panel back inside the window's left edge", () => {
    const { ref } = triggerAt({ top: 300, bottom: 340, left: 280, right: 340 });
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        }
        const right =
          window.innerWidth -
          Number.parseFloat((this as HTMLElement).style.right || '0');
        return {
          top: 346,
          bottom: 446,
          height: 100,
          left: right - 380,
          right,
          width: 380,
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
          align="end"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      expect(panel(el).style.right).toBe(`${window.innerWidth - 8 - 380}px`);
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

  it('still SHORTENS a submenu taller than the window, once it can move no further', () => {
    // Moving is the first answer, not the only one. A panel that overhangs even
    // with its top against the margin has nowhere left to go, and the clamp
    // below is what catches it — which is the genuinely taller-than-the-window
    // case, and only that.
    const { ref } = triggerAt({ top: 20, bottom: 60, left: 120, right: 260 });
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        if (this.getAttribute('data-slot') !== 'menu-panel') {
          return { top: 0, bottom: 0, left: 0, right: 0 } as DOMRect;
        }
        const top = Number.parseFloat((this as HTMLElement).style.top || '0');
        const height = window.innerHeight + 200;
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
          anchor="viewport"
          triggerRef={ref}
          side="right"
          groups={BRANCHES}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );

      // Against the top margin, and shortened from there.
      expect(panel(el).style.top).toBe('8px');
      expect(panel(el).style.maxHeight).toBe(`${window.innerHeight - 16}px`);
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

  it('does not filter the next submenu by the previous one’s search', () => {
    // The same staleness wearing a different face, and the half that is visible
    // without measuring anything: the query survived the swap, so a search that
    // matched nothing in the list it was typed into went on hiding every row of
    // the list that replaced it. Measured in the running app — `zzz` typed into
    // Model's submenu left Effort's reading `No matches`, with no search field
    // on screen to explain it or clear it.
    const el = render(
      <Menu
        open
        groups={[
          {
            items: [
              {
                value: 'short',
                label: 'short',
                submenuSearchPlaceholder: 'Search…',
                submenu: [{ items: [ONE_ROW] }],
              },
              {
                value: 'tall',
                label: 'tall',
                submenu: [{ items: EIGHT_ROWS }],
              },
            ],
          },
        ]}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    hover(el, 'short');
    type(el, 'zzz');
    expect(secondLevel(el).textContent).toContain('No matches');

    hover(el, 'tall');
    expect(
      [...secondLevel(el).querySelectorAll('[role="option"]')].map(
        (r) => r.textContent,
      ),
    ).toEqual(EIGHT_ROWS.map((item) => item.label));
  });

  it('opens UPWARD from the trigger when the side says so', () => {
    const { ref } = triggerAt({ top: 300, bottom: 340, left: 120, right: 260 });
    const el = render(
      <Menu
        open
        anchor="viewport"
        triggerRef={ref}
        side="top"
        groups={BRANCHES}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    // Pinned to the window's bottom minus the trigger's top — the panel grows
    // up from there, which is what a branch chip low in a dialog needs.
    expect(panel(el).style.bottom).toBe(`${window.innerHeight - 300 + 6}px`);
    expect(panel(el).style.top).toBe('');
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

  it('places a viewport panel BELOW its trigger when the requested top has no room above', () => {
    const { ref } = triggerAt({ top: 15, bottom: 55, left: 120, right: 260 });
    const stub = stubPanelHeight(341);
    try {
      const el = renderViewport(ref, 'top');

      expect(panel(el).style.top).toBe('61px');
      expect(panel(el).style.bottom).toBe('');
      expect(panel(el).style.maxHeight).toBe('');
    } finally {
      stub.restore();
    }
  });

  it('places a viewport panel ABOVE its trigger when the requested bottom has no room below', () => {
    const { ref } = triggerAt({ top: 700, bottom: 740, left: 120, right: 260 });
    const stub = stubPanelHeight(341);
    try {
      const el = renderViewport(ref, 'bottom');

      expect(panel(el).style.bottom).toBe(`${window.innerHeight - 700 + 6}px`);
      expect(panel(el).style.top).toBe('');
    } finally {
      stub.restore();
    }
  });

  it('keeps the requested viewport side when the panel fits there', () => {
    const { ref } = triggerAt({ top: 400, bottom: 440, left: 120, right: 260 });
    const stub = stubPanelHeight(300);
    try {
      const el = renderViewport(ref, 'top');

      expect(panel(el).style.bottom).toBe(`${window.innerHeight - 400 + 6}px`);
      expect(panel(el).style.top).toBe('');
    } finally {
      stub.restore();
    }
  });

  it('caps a viewport panel that fits on neither side to the larger room and keeps it through a re-measure', () => {
    // Above 286, below 414: it goes below and takes exactly 414, below which
    // the panel's bottom edge is the window's margin. A resize re-measures the
    // trigger, and the panel — now reporting its capped height — must stay
    // capped rather than read itself as fitting.
    const { ref } = triggerAt({ top: 300, bottom: 340, left: 120, right: 260 });
    const stub = stubPanelHeight(900);
    try {
      const el = renderViewport(ref, 'top');
      const room = window.innerHeight - 340 - 6 - 8;

      expect(panel(el).style.top).toBe('346px');
      expect(panel(el).style.maxHeight).toBe(`${room}px`);

      act(() => {
        window.dispatchEvent(new Event('resize'));
      });

      expect(panel(el).style.maxHeight).toBe(`${room}px`);
      expect(346 + room).toBeLessThanOrEqual(window.innerHeight - 8);
    } finally {
      stub.restore();
    }
  });

  it('bounds a submenu taller than the window by the window, whatever row opened it', () => {
    const { ref } = triggerAt({ top: 500, bottom: 540, left: 120, right: 260 });
    const stub = stubPanelHeight(window.innerHeight + 600);
    try {
      const el = renderViewport(ref, 'right');
      const top = Number.parseFloat(panel(el).style.top);
      const cap = Number.parseFloat(panel(el).style.maxHeight);

      expect(top).toBe(8);
      expect(top + cap).toBeLessThanOrEqual(window.innerHeight - 8);
    } finally {
      stub.restore();
    }
  });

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

    it('caps a panel that fits on neither side to the room above the bar', () => {
      const removeBar = standTabBar();
      const { ref } = triggerAt({
        top: 300,
        bottom: 340,
        left: 120,
        right: 260,
      });
      const stub = stubPanelHeight(900);
      try {
        const el = renderViewport(ref, 'bottom');

        expect(panel(el).style.maxHeight).toBe(
          `${TAB_BAR_TOP - 340 - 6 - 8}px`,
        );
      } finally {
        stub.restore();
        removeBar();
      }
    });

    it('moves a submenu up until its tail clears the bar', () => {
      const removeBar = standTabBar();
      const { ref } = triggerAt({
        top: 500,
        bottom: 540,
        left: 120,
        right: 260,
      });
      const stub = stubPanelHeight(300);
      try {
        const el = renderViewport(ref, 'right');
        const top = Number.parseFloat(panel(el).style.top);

        expect(top + 300).toBe(TAB_BAR_TOP - 8);
        expect(panel(el).style.maxHeight).toBe('');
      } finally {
        stub.restore();
        removeBar();
      }
    });
  });

  it('falls back to the ancestor placement when it has nothing to measure', () => {
    // A viewport anchor with no trigger ref cannot be honoured; rendering at
    // the window's origin would be worse than the placement it replaced.
    const el = render(
      <Menu
        open
        anchor="viewport"
        side="bottom"
        groups={BRANCHES}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );

    expect(panel(el).style.position).toBe('');
    expect(panel(el).className).toContain('top-full');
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

    it('shows a floating panel there, so no transform above its trigger can move or cover it', () => {
      const el = renderFloating((menu) => (
        <div style={{ transform: 'translateY(200px)' }}>{menu}</div>
      ));
      const floating = panel(el);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });

      expect(floating.getAttribute('popover')).toBe('manual');
      expect(floating.matches(':popover-open')).toBe(true);
      expect(topLayer.shown).toEqual([floating]);
      // Against the browser's own popover box: a centred panel with padding.
      expect(floating.className.split(/\s+/)).toEqual(
        expect.arrayContaining(['inset-auto', 'm-0', 'p-0']),
      );
    });

    it('carries h-auto against the browser’s fit-content popover height', () => {
      const floating = panel(renderFloating((menu) => menu));

      expect(floating.className.split(/\s+/)).toContain('h-auto');
    });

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

    it('shows a second level after the panel it came from, so it lands over it', () => {
      const { ref } = triggerAt({ top: 100, bottom: 140, left: 120 });
      const el = render(
        <Menu
          open
          anchor="viewport"
          triggerRef={ref}
          side="bottom"
          groups={[
            {
              items: [
                {
                  value: 'axis',
                  label: 'Effort',
                  submenu: [{ items: [ONE_ROW] }],
                },
              ],
            },
          ]}
          onSelect={() => {}}
          onClose={() => {}}
        />,
      );
      act(() => {
        rows(el)[0]!.click();
      });

      expect(topLayer.shown).toEqual([panel(el), secondLevel(el)]);
    });

    it('leaves an ancestor-placed panel in its ancestor’s layer', () => {
      const el = render(
        <Menu open groups={BRANCHES} onSelect={() => {}} onClose={() => {}} />,
      );

      expect(panel(el).hasAttribute('popover')).toBe(false);
      expect(topLayer.shown).toEqual([]);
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

  /** A row inside a popover's panel spanning left…right — the composer's popover. */
  function rowInPopover(
    left: number,
    right: number,
  ): React.RefObject<HTMLElement | null> {
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-slot', 'popover-panel');
    wrapper.getBoundingClientRect = () =>
      ({
        top: 100,
        bottom: 400,
        left,
        right,
        width: right - left,
        height: 300,
      }) as DOMRect;
    const row = document.createElement('button');
    row.getBoundingClientRect = () =>
      ({
        top: 150,
        bottom: 190,
        left: left + 20,
        right: right - 20,
        width: right - left - 40,
        height: 40,
      }) as DOMRect;
    wrapper.appendChild(row);
    document.body.appendChild(wrapper);
    wrappers.push(wrapper);
    return { current: row };
  }

  const sideMenu = (
    ref: React.RefObject<HTMLElement | null>,
    groups: MenuGroup[],
  ) => (
    <Menu
      open
      anchor="viewport"
      triggerRef={ref}
      side="right"
      groups={groups}
      onSelect={() => {}}
      onClose={() => {}}
    />
  );

  const leftOf = (panel: HTMLElement): number =>
    Number.parseFloat(panel.style.left);

  it('opens right of the popover panel when the window has room there', () => {
    withPanelGeometry(() => {
      const el = render(
        sideMenu(rowInPopover(300, 500), [
          { items: [{ value: 'only', label: 'only' }] },
        ]),
      );
      const panel = el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;
      expect(leftOf(panel)).toBe(506);
    });
  });

  it('opens left of the popover panel, not over it, when the right has no room', () => {
    withPanelGeometry(() => {
      const el = render(
        sideMenu(rowInPopover(700, 900), [
          { items: [{ value: 'only', label: 'only' }] },
        ]),
      );
      const panel = el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;
      expect(leftOf(panel)).toBe(494);
      expect(leftOf(panel) + PANEL_W).toBeLessThanOrEqual(700);
    });
  });

  it('takes the right, pulled into the window, when it is the roomier side', () => {
    withPanelGeometry(() => {
      const el = render(
        sideMenu(rowInPopover(20, 1000), [
          { items: [{ value: 'only', label: 'only' }] },
        ]),
      );
      const panel = el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;
      expect(leftOf(panel)).toBe(window.innerWidth - 8 - PANEL_W);
    });
  });

  it('takes the left, pulled into the window, when it is the roomier side', () => {
    withPanelGeometry(() => {
      const el = render(
        sideMenu(rowInPopover(200, 1000), [
          { items: [{ value: 'only', label: 'only' }] },
        ]),
      );
      const panel = el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;
      expect(leftOf(panel)).toBe(8);
    });
  });

  /** Axis opens its level; Inner, in that level, opens the third. Level 1 sits at 700–900. */
  function openNested(): HTMLElement {
    const el = render(
      <Menu
        open
        anchor="viewport"
        triggerRef={anchorAt({ top: 100, bottom: 140, left: 700, right: 800 })}
        side="bottom"
        groups={NESTED}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    clickRow(el, 'Axis');
    return el;
  }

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

  it('opens a second level left of the panel it came from, not over it', () => {
    withPanelGeometry(() => {
      const el = openNested();
      const [first, second] = levels(el);
      expect(leftOf(second!)).toBe(494);
      expect(leftOf(second!) + PANEL_W).toBeLessThanOrEqual(leftOf(first!));
    });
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

  it('stands the back row of a laid-over level 40px tall on a phone', () => {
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
        const back = levels(el)[1]!.querySelector<HTMLButtonElement>(
          '[data-slot="menu-back"]',
        )!;
        const names = back.className.split(/\s+/);
        expect(names).toContain('min-h-menu-item');
        expect(names).toContain('max-sm:min-h-touch');
      });
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: innerWidth,
        configurable: true,
      });
    }
  });

  it('gives focus back to the parent panel when ArrowLeft closes its submenu', () => {
    withPanelGeometry(() => {
      const el = openNested();
      const [, second] = levels(el);
      act(() => {
        second!
          .querySelector('[role="listbox"]')!
          .dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
          );
      });

      expect(levels(el)).toHaveLength(1);
      expect(document.activeElement).toBe(levels(el)[0]);
    });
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

  it('gives focus back to the level its back row returns to, once that level shows again', () => {
    atPhoneWidth(() => {
      const el = phoneMenu();
      clickRow(el, 'Axis');
      const back = levels(el)[1]!.querySelector<HTMLButtonElement>(
        '[data-slot="menu-back"]',
      )!;
      back.focus();
      act(() => {
        back.click();
      });

      expect(levels(el)).toHaveLength(1);
      expect(document.activeElement).toBe(levels(el)[0]);
    });
  });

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

  it('lays the level Enter opens over its parent too, measured off the highlighted row', () => {
    atPhoneWidth(() => {
      const el = phoneMenu();
      const [first] = levels(el);
      act(() => {
        first!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      const [, second] = levels(el);
      expect(second).toBeDefined();
      expect(leftOf(second!)).toBe(leftOf(first!));
      expect(first!.className.split(/\s+/)).toContain('invisible');
    });
  });

  it('keeps the first level in view and shows no back row when the second fits beside it', () => {
    withPanelGeometry(() => {
      const el = openNested();
      const [first, second] = levels(el);
      expect(first!.className.split(/\s+/)).not.toContain('invisible');
      expect(second!.querySelector('[data-slot="menu-back"]')).toBeNull();
    });
  });

  it('opens a third level clear of both panels above it, not over the first', () => {
    withPanelGeometry(() => {
      const el = openNested();
      clickRow(el, 'Inner');
      const [first, second, third] = levels(el);
      expect(leftOf(third!)).toBe(288);
      expect(leftOf(third!) + PANEL_W).toBeLessThanOrEqual(leftOf(second!));
      expect(leftOf(first!)).toBeGreaterThanOrEqual(leftOf(third!) + PANEL_W);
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

  it('lays a level with no side free over its holder, grown left so it stays off the panel above', () => {
    const { innerWidth } = window;
    Object.defineProperty(window, 'innerWidth', {
      value: 760,
      configurable: true,
    });
    // The picker panel at the right, the More settings panel left of it, and an
    // Auto-compact list too wide for either side of that panel.
    const spy = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element): DOMRect {
        const own =
          this.getAttribute('data-slot') === 'menu-panel' ? ownRows(this) : [];
        if (own.includes('More settings')) {
          return boxOf(502, 752, 0, 300);
        }
        if (own.includes('Auto-compact')) {
          return boxOf(272, 496, 0, 300);
        }
        if (own.includes('50%')) {
          return boxOf(0, 382, 0, 150);
        }
        return boxOf(0, 0, 0, 0);
      });
    try {
      const el = open(GROUPS);
      hover(el, 'More settings');
      act(() => {
        rows(el)
          .find((row) => row.textContent === 'Auto-compact')!
          .click();
      });
      const panels = el.querySelectorAll<HTMLElement>(
        '[data-slot="menu-panel"]',
      );
      const list = panels[2]!;
      expect(ownRows(list)).toEqual(['50%', '80%']);
      expect(panels[1]!.className.split(/\s+/)).toContain('invisible');

      const left = Number.parseFloat(list.style.left);
      expect(left).toBe(496 - 382);
      expect(left + 382 <= 502).toBe(true);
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

  it('still closes on an action row', () => {
    const onClose = vi.fn();
    const el = open(NESTED, { onClose, stayOpenOnPick: true });

    pick(el, 'Effort');
    pick(el, 'Choose…');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a pick without it', () => {
    const onClose = vi.fn();
    const el = open(NESTED, { onClose });

    pick(el, 'Effort');
    pick(el, 'high');

    expect(onClose).toHaveBeenCalledTimes(1);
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

  it('puts focus back on its trigger once a row is picked', () => {
    const onPick = vi.fn();
    const el = render(<MenuButton onPick={onPick} />);
    openFromTrigger(el);

    act(() => {
      rows(el)[1]!.click();
    });

    expect(onPick).toHaveBeenCalledWith('feat/chips');
    expect(document.activeElement).toBe(trigger(el));
  });

  it('leaves focus where the pick moved it', () => {
    const field = document.createElement('input');
    document.body.appendChild(field);
    try {
      const el = render(<MenuButton onPick={() => field.focus()} />);
      openFromTrigger(el);

      act(() => {
        rows(el)[0]!.click();
      });

      expect(document.activeElement).toBe(field);
    } finally {
      field.remove();
    }
  });

  it('hands the trigger to a dialog the pick opens, so closing that dialog returns there', () => {
    function MenuOpeningDialog(): React.JSX.Element {
      const [dialog, setDialog] = React.useState(false);
      return (
        <>
          <MenuButton onPick={() => setDialog(true)} />
          <Dialog open={dialog} onClose={() => setDialog(false)} title="Rename">
            <input aria-label="Name" />
          </Dialog>
        </>
      );
    }
    const el = render(<MenuOpeningDialog />);
    openFromTrigger(el);

    act(() => {
      rows(el)[0]!.click();
    });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Name');
    act(() => {
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
        .click();
    });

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

  it('keeps a split button’s menu under the whole button, where its chevron sits at the right of the wrapper', () => {
    const el = openInside(
      box(176, 420, 204, 300),
      box(176, 420, 204, 396),
      'start',
    );

    expect(panelOf(el).style.position).toBe('');
    expect(panelOf(el).className).toContain('top-full');
  });

  it('keeps the ancestor placement when the ancestor wraps the trigger', () => {
    const el = openInside(box(176, 1288, 204, 1260), box(176, 1288, 204, 1260));

    expect(panelOf(el).style.position).toBe('');
    expect(panelOf(el).className).toContain('top-full');
  });
});
