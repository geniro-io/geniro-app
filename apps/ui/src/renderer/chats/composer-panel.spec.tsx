// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { contrast, rgbOf, THEMES } from '../__tests__/theme-contrast';
import { POINTER_GRACE_MS } from '../components/use-pointer-grace';
import { ComposerPanel, type PanelPane } from './composer-panel';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const submenu = (label: string) => ({
  groups: [{ items: [{ value: `${label}-one`, label: `${label} one` }] }],
  onSelect: () => undefined,
});

const PANES: PanelPane[] = [
  {
    width: 248,
    sections: [
      {
        items: [
          { key: 'model', label: 'Model', submenu: submenu('Model') },
          { key: 'effort', label: 'Effort', submenu: submenu('Effort') },
          { key: 'approval', label: 'Approval', submenu: submenu('Approval') },
          { key: 'plain', label: 'Plain' },
        ],
      },
    ],
  },
];

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function renderPanel(): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  const trigger = document.createElement('button');
  document.body.appendChild(trigger);
  root = openRoot(container).root;
  act(() => {
    root!.render(
      <ComposerPanel
        open
        onClose={() => undefined}
        triggerRef={{ current: trigger }}
        label="Composer"
        panes={PANES}
      />,
    );
  });
  return container;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const openRoot = mountRoots();

const rowOf = (el: HTMLElement, key: string): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>(
    `[data-slot="composer-panel-row"][data-key="${key}"]`,
  )!;

const openRows = (el: HTMLElement): string[] =>
  [...el.querySelectorAll<HTMLElement>('[data-slot="composer-panel-row"]')]
    .filter((row) => row.getAttribute('aria-expanded') === 'true')
    .map((row) => row.dataset.key ?? '');

const submenuShown = (el: HTMLElement): boolean =>
  el.querySelector('[data-slot="menu-panel"]') !== null;

interface Point {
  x: number;
  y: number;
}

/** A pointer event as the browser sends it: its type, target, related element and pointer type. */
function pointer(
  type: 'pointerover' | 'pointerout' | 'mouseover' | 'mouseout' | 'mousemove',
  target: EventTarget,
  at: Point,
  options: { related?: Element | null; pointerType?: string } = {},
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX: at.x,
    clientY: at.y,
    relatedTarget: options.related ?? null,
  });
  Object.defineProperty(event, 'pointerType', {
    value: options.pointerType ?? 'mouse',
  });
  act(() => {
    target.dispatchEvent(event);
  });
}

/** The pointer enters `el` from outside the list, as a browser reports it. */
function enter(el: Element, at: Point, pointerType = 'mouse'): void {
  pointer('pointerover', el, at, { pointerType });
  pointer('mouseover', el, at, { pointerType });
}

/**
 * The pointer leaves `from` and enters `to`, in the order a browser reports it:
 * the entered row's pointer event comes before the left row's mouse leave.
 */
function move(from: Element, to: Element, at: Point): void {
  pointer('pointerover', to, at, { related: from });
  pointer('pointerout', from, at, { related: to });
  pointer('mouseout', from, at, { related: to });
  pointer('mouseover', to, at, { related: from });
}

/** Holds the submenu's box still, so a diagonal move has a panel to aim at. */
function submenuBox(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element): DOMRect {
      const box =
        this.getAttribute('data-slot') === 'menu-panel'
          ? { top: 0, bottom: 300, left: 300, right: 500 }
          : { top: 0, bottom: 0, left: 0, right: 0 };
      return {
        ...box,
        height: box.bottom - box.top,
        width: box.right - box.left,
        toJSON: () => ({}),
      } as DOMRect;
    },
  );
}

describe('ComposerPanel rows on a phone', () => {
  it('stands every row 40px tall below sm and 30px from sm up', () => {
    const el = renderPanel();
    const panelRows = [
      ...el.querySelectorAll<HTMLElement>('[data-slot="composer-panel-row"]'),
    ];

    expect(panelRows.length).toBeGreaterThan(0);
    for (const row of panelRows) {
      const names = row.className.split(/\s+/);
      expect(names).toContain('min-h-menu-item');
      expect(names).toContain('max-sm:min-h-touch');
    }
  });
});

describe('ComposerPanel rows on hover', () => {
  it("opens each row's submenu as the pointer moves down the rows, with no click", () => {
    const el = renderPanel();
    const model = rowOf(el, 'model');
    const effort = rowOf(el, 'effort');
    const approval = rowOf(el, 'approval');

    enter(model, { x: 900, y: 570 });
    expect(openRows(el)).toEqual(['model']);

    move(model, effort, { x: 900, y: 600 });
    expect(openRows(el)).toEqual(['effort']);

    move(effort, approval, { x: 900, y: 630 });
    expect(openRows(el)).toEqual(['approval']);
  });

  it('a row without a submenu closes the open one when the pointer enters it', () => {
    const el = renderPanel();
    const model = rowOf(el, 'model');
    const plain = rowOf(el, 'plain');

    enter(model, { x: 900, y: 570 });
    move(model, plain, { x: 900, y: 660 });
    expect(openRows(el)).toEqual([]);
  });

  it('keeps an open submenu while a diagonal move crosses another row toward it', () => {
    vi.useFakeTimers();
    submenuBox();
    const el = renderPanel();
    const effort = rowOf(el, 'effort');
    const approval = rowOf(el, 'approval');
    const leaveAt = { x: 250, y: 100 };

    enter(effort, leaveAt);
    expect(openRows(el)).toEqual(['effort']);
    expect(submenuShown(el)).toBe(true);

    move(effort, approval, leaveAt);
    expect(openRows(el)).toEqual(['effort']);

    pointer('mousemove', document, { x: 400, y: 100 });
    expect(openRows(el)).toEqual(['effort']);
    expect(submenuShown(el)).toBe(true);
  });

  it('applies the row the pointer crossed once the grace lapses without it reaching the submenu', () => {
    vi.useFakeTimers();
    submenuBox();
    const el = renderPanel();
    const effort = rowOf(el, 'effort');
    const approval = rowOf(el, 'approval');
    const leaveAt = { x: 250, y: 100 };

    enter(effort, leaveAt);
    move(effort, approval, leaveAt);
    expect(openRows(el)).toEqual(['effort']);

    act(() => {
      vi.advanceTimersByTime(POINTER_GRACE_MS);
    });
    expect(openRows(el)).toEqual(['approval']);
  });

  it('closes the open submenu once the pointer has been out of it for the grace', () => {
    vi.useFakeTimers();
    submenuBox();
    const el = renderPanel();
    const effort = rowOf(el, 'effort');

    enter(effort, { x: 250, y: 100 });
    const option = el.querySelector(
      '[data-slot="menu-panel"] [role="option"]',
    )!;
    move(effort, option, { x: 400, y: 100 });
    pointer('mousemove', document, { x: 400, y: 100 });
    expect(openRows(el)).toEqual(['effort']);

    pointer('mouseout', option, { x: 600, y: 100 }, { related: document.body });
    act(() => {
      vi.advanceTimersByTime(POINTER_GRACE_MS - 1);
    });
    expect(submenuShown(el)).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(openRows(el)).toEqual([]);
    expect(submenuShown(el)).toBe(false);
  });

  it('a touch pointer opens nothing on enter, and a tap opens the row', () => {
    const el = renderPanel();
    const effort = rowOf(el, 'effort');

    enter(effort, { x: 900, y: 600 }, 'touch');
    expect(openRows(el)).toEqual([]);

    act(() => {
      effort.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(openRows(el)).toEqual(['effort']);
  });
});

describe('ComposerPanel — settings that stay open on a pick', () => {
  function Harness({ onClose }: { onClose: () => void }): React.JSX.Element {
    const [effort, setEffort] = React.useState('low');
    const trigger = React.useRef<HTMLButtonElement | null>(null);
    const panes: PanelPane[] = [
      {
        width: 248,
        sections: [
          {
            items: [
              { key: 'agent', label: 'Agent', onSelect: () => undefined },
              {
                key: 'effort',
                label: 'Effort',
                hint: effort,
                submenu: {
                  stayOpen: true,
                  onSelect: (value) => setEffort(value),
                  groups: [
                    {
                      items: ['low', 'high'].map((value) => ({
                        value,
                        label: value,
                        checked: value === effort,
                      })),
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ];
    return (
      <>
        <button ref={trigger} type="button" />
        <ComposerPanel
          open
          onClose={onClose}
          triggerRef={trigger}
          label="Composer"
          panes={panes}
        />
      </>
    );
  }

  function mount(onClose: () => void): HTMLDivElement {
    ({ root, container } = openRoot());
    act(() => {
      root!.render(<Harness onClose={onClose} />);
    });
    return container;
  }

  const click = (target: Element | null | undefined): void => {
    act(() => {
      (target as HTMLElement).click();
    });
  };

  const optionRow = (label: string): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (row) => row.textContent === label,
    );

  it('keeps the panel and the level open after a pick, showing the new value', () => {
    const onClose = vi.fn();
    const el = mount(onClose);

    click(rowOf(document.body, 'effort'));
    click(optionRow('high'));

    expect(onClose).not.toHaveBeenCalled();
    expect(submenuShown(el)).toBe(true);
    expect(optionRow('high')?.getAttribute('aria-selected')).toBe('true');
    expect(rowOf(document.body, 'effort').textContent).toContain('high');
  });

  it('keeps a level opened LEFT of the panel open through a press and a pick in it', () => {
    const { innerWidth } = window;
    Object.defineProperty(window, 'innerWidth', {
      value: 900,
      configurable: true,
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element): DOMRect {
        const slot = this.getAttribute('data-slot');
        const left =
          slot === 'popover-panel'
            ? 642
            : slot === 'menu-panel'
              ? Number.parseFloat((this as HTMLElement).style.left || '0')
              : 0;
        const width =
          slot === 'popover-panel' ? 250 : slot === 'menu-panel' ? 224 : 0;
        return {
          top: 0,
          bottom: slot === null ? 0 : 200,
          left,
          right: left + width,
          width,
          height: slot === null ? 0 : 200,
          x: left,
          y: 0,
          toJSON: () => ({}),
        };
      },
    );
    try {
      const onClose = vi.fn();
      const el = mount(onClose);

      click(rowOf(document.body, 'effort'));
      const level = el.querySelector<HTMLElement>('[data-slot="menu-panel"]')!;
      expect(Number.parseFloat(level.style.left)).toBe(642 - 6 - 224);

      const high = optionRow('high')!;
      act(() => {
        high.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      });
      click(high);

      expect(onClose).not.toHaveBeenCalled();
      expect(submenuShown(el)).toBe(true);
      expect(optionRow('high')?.getAttribute('aria-selected')).toBe('true');
      expect(rowOf(document.body, 'effort').textContent).toContain('high');
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: innerWidth,
        configurable: true,
      });
    }
  });

  it('closes on a row that commits directly', () => {
    const onClose = vi.fn();
    mount(onClose);

    click(rowOf(document.body, 'agent'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('on a phone, returns to the list after a pick and shows the new value there, the sheet still open', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: true,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      const onClose = vi.fn();
      mount(onClose);

      click(rowOf(document.body, 'effort'));
      click(rowOf(document.body, 'high'));

      expect(onClose).not.toHaveBeenCalled();
      expect(
        document.querySelector('[data-slot="composer-panel-back"]'),
      ).toBeNull();
      expect(rowOf(document.body, 'effort').textContent).toContain('high');

      click(rowOf(document.body, 'effort'));
      expect(rowOf(document.body, 'high').getAttribute('aria-checked')).toBe(
        'true',
      );
      expect(rowOf(document.body, 'low').getAttribute('aria-checked')).toBe(
        'false',
      );

      click(document.querySelector('[data-slot="bottom-sheet-done"]'));
      await vi.waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('on a phone, keeps focus in the sheet when the pressed row leaves for its level and back', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: true,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      mount(vi.fn());
      const sheet = document.querySelector('[data-slot="bottom-sheet"]')!;

      const effort = rowOf(document.body, 'effort');
      act(() => {
        effort.focus();
      });
      click(effort);
      expect(effort.isConnected).toBe(false);
      expect(sheet.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(document.body);

      const high = rowOf(document.body, 'high');
      act(() => {
        high.focus();
      });
      click(high);
      expect(high.isConnected).toBe(false);
      expect(sheet.contains(document.activeElement)).toBe(true);
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});

describe('ComposerPanel — a phone row that hands on to another control', () => {
  it('closes the sheet from a level that stays open on picks', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: true,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      const onClose = vi.fn();
      const onSelect = vi.fn();
      ({ root, container } = openRoot());
      act(() => {
        root!.render(
          <ComposerPanel
            open
            onClose={onClose}
            triggerRef={{ current: null }}
            label="Model and its settings"
            panes={[
              {
                width: 248,
                sections: [
                  {
                    items: [
                      {
                        key: 'model',
                        label: 'Model',
                        submenu: {
                          stayOpen: true,
                          onSelect,
                          groups: [
                            {
                              items: [
                                { value: 'opus', label: 'Opus' },
                                {
                                  value: 'custom',
                                  label: 'Custom…',
                                  closesMenu: true,
                                },
                              ],
                            },
                          ],
                        },
                      },
                    ],
                  },
                ],
              },
            ]}
          />,
        );
      });

      act(() => {
        rowOf(document.body, 'model').click();
      });
      act(() => {
        rowOf(document.body, 'custom').click();
      });

      expect(onSelect).toHaveBeenCalledWith('custom');
      await vi.waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});

describe('ComposerPanel — a phone level that closes on a pick', () => {
  it("checks the row matching the level's value, and closes the sheet on a pick", async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: true,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      const onClose = vi.fn();
      const onSelect = vi.fn();
      ({ root, container } = openRoot());
      act(() => {
        root!.render(
          <ComposerPanel
            open
            onClose={onClose}
            triggerRef={{ current: null }}
            label="Where"
            panes={[
              {
                width: 248,
                sections: [
                  {
                    items: [
                      {
                        key: 'project',
                        label: 'Project',
                        submenu: {
                          value: 'beta',
                          onSelect,
                          groups: [
                            {
                              items: [
                                { value: 'alpha', label: 'Alpha' },
                                { value: 'beta', label: 'Beta' },
                              ],
                            },
                          ],
                        },
                      },
                    ],
                  },
                ],
              },
            ]}
          />,
        );
      });

      act(() => {
        rowOf(document.body, 'project').click();
      });
      expect(rowOf(document.body, 'beta').getAttribute('aria-checked')).toBe(
        'true',
      );
      expect(rowOf(document.body, 'alpha').getAttribute('aria-checked')).toBe(
        'false',
      );

      act(() => {
        rowOf(document.body, 'alpha').click();
      });
      expect(onSelect).toHaveBeenCalledWith('alpha');
      await vi.waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});

describe('ComposerPanel — the hint of a withheld row', () => {
  const ROWS: PanelPane[] = [
    {
      width: 248,
      sections: [
        {
          items: [
            { key: 'live', label: 'Branch', hint: 'main' },
            {
              key: 'withheld',
              label: 'Choose config directory…',
              hint: 'On your Mac',
              disabled: true,
            },
          ],
        },
      ],
    },
  ];

  const hintOf = (key: string): HTMLElement =>
    rowOf(document.body, key).querySelector<HTMLElement>(
      '[data-slot="composer-panel-row-hint"]',
    )!;

  function renderRows(): void {
    ({ root, container } = openRoot());
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    act(() => {
      root!.render(
        <ComposerPanel
          open
          onClose={() => undefined}
          triggerRef={{ current: trigger }}
          label="Model"
          panes={ROWS}
        />,
      );
    });
  }

  it('reads in the muted ink, undimmed, while a live row keeps the hint ink', () => {
    renderRows();

    const withheld = hintOf('withheld').className.split(/\s+/);
    expect(withheld).toContain('text-muted-foreground');
    expect(withheld).not.toContain('text-hint');
    expect(hintOf('live').className.split(/\s+/)).toContain('text-hint');
    for (
      let node: HTMLElement | null = hintOf('withheld');
      node !== null && node !== document.body;
      node = node.parentElement
    ) {
      expect(node.className).not.toMatch(/(^|\s)(disabled:)?opacity-/);
    }
  });

  it.each(THEMES)(
    '%s: that ink reads at 4.5:1 or more on the panel and on the phone sheet',
    (theme) => {
      const ink = rgbOf(theme, '--muted-foreground');

      expect(contrast(ink, rgbOf(theme, '--popover'))).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(ink, rgbOf(theme, '--card'))).toBeGreaterThanOrEqual(4.5);
    },
  );
});
