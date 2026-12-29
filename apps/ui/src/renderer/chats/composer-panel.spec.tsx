// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { stubPhoneViewport } from '../__tests__/phone-viewport';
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
  vi.unstubAllGlobals();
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

  it('keeps a clicked submenu when a resize carries the panel from under the mouse', () => {
    vi.useFakeTimers();
    submenuBox();
    const el = renderPanel();
    const approval = rowOf(el, 'approval');
    const at = { x: 250, y: 100 };

    enter(approval, at);
    pointer('mousemove', approval, at);
    act(() => {
      approval.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          clientX: at.x,
          clientY: at.y,
        }),
      );
      approval.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    pointer('mouseout', approval, at, { related: document.body });
    act(() => {
      vi.advanceTimersByTime(POINTER_GRACE_MS * 2);
    });
    expect(openRows(el)).toEqual(['approval']);
    expect(submenuShown(el)).toBe(true);

    pointer('mousemove', document.body, { x: 20, y: 400 });
    act(() => {
      vi.advanceTimersByTime(POINTER_GRACE_MS);
    });
    expect(openRows(el)).toEqual([]);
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
  function Harness({
    onClose,
    failure = null,
  }: {
    onClose: () => void;
    failure?: string | null;
  }): React.JSX.Element {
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
          failure={failure}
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

  it('says inside the open panel why a pick was refused, closing the level whose row it moves', () => {
    const el = mount(vi.fn());
    click(rowOf(document.body, 'effort'));
    click(optionRow('high'));
    expect(submenuShown(el)).toBe(true);

    act(() => {
      root!.render(<Harness onClose={vi.fn()} failure="Couldn't save it" />);
    });

    expect(submenuShown(el)).toBe(false);
    expect(
      rowOf(document.body, 'effort')
        .closest('[data-slot="composer-panel-pane"]')
        ?.querySelector('[role="alert"]')?.textContent,
    ).toBe("Couldn't save it");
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

describe('ComposerPanel — a level on a phone', () => {
  it('opens on a press alone, and the next opening starts at the first level whatever was touched as the sheet left', () => {
    stubPhoneViewport();
    ({ root, container } = openRoot());
    const show = (open: boolean): void =>
      act(() => {
        root!.render(
          <ComposerPanel
            open={open}
            onClose={() => undefined}
            triggerRef={{ current: null }}
            label="Composer"
            panes={PANES}
          />,
        );
      });
    const title = (): string | null | undefined =>
      document.querySelector('[data-slot="bottom-sheet-title"]')?.textContent;
    const press = (): void => act(() => rowOf(document.body, 'effort').click());

    show(true);
    enter(rowOf(document.body, 'effort'), { x: 20, y: 20 });
    expect(title()).toBe('Composer');
    press();
    expect(title()).toBe('Effort');

    show(false);
    enter(rowOf(document.body, 'effort'), { x: 30, y: 30 });
    press();
    show(true);
    expect(title()).toBe('Composer');
  });
});
