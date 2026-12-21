// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { contrast, rgbOf, THEMES } from '../../__tests__/theme-contrast';
import { closeOverlays } from '../overlay-closers';
import { usePhoneBackEntry } from '../use-phone-back-entry';
import { BottomSheet, BottomSheetOptions } from './bottom-sheet';
import { Dialog } from './dialog';
import { PANEL_EXIT_MS } from './use-presence';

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

const OPTIONS = [
  { value: 'forever', label: 'Keep for ever' },
  { value: 'week', label: 'Delete after a week' },
  { value: 'month', label: 'Delete after 30 days' },
];

describe('BottomSheetOptions', () => {
  it('marks only the chosen option as selected', () => {
    const el = render(
      <BottomSheetOptions options={OPTIONS} value="week" onSelect={() => {}} />,
    );

    const selected = [...el.querySelectorAll('[role="option"]')]
      .filter((option) => option.getAttribute('aria-selected') === 'true')
      .map((option) => option.textContent);
    expect(selected).toEqual(['Delete after a week']);
  });

  it('calls onSelect with the value of the option pressed', () => {
    const onSelect = vi.fn();
    const el = render(
      <BottomSheetOptions
        options={OPTIONS}
        value="forever"
        onSelect={onSelect}
      />,
    );

    act(() => {
      el.querySelectorAll<HTMLButtonElement>('[role="option"]')[2]!.click();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('month');
  });
});

describe('BottomSheetOptions — hints', () => {
  const HINTED = [
    { value: 'here', label: 'Here', hint: 'in geniro-app' },
    {
      value: 'browse',
      label: 'Choose a folder…',
      hint: 'On your Mac',
      disabled: true,
    },
    { value: 'plain', label: 'Plain' },
  ];

  it('draws a row’s hint at its right, in the muted ink, and no hint for a row without one', () => {
    const el = render(
      <BottomSheetOptions options={HINTED} value="here" onSelect={() => {}} />,
    );

    const rows = [...el.querySelectorAll('[role="option"]')];
    const hints = rows.map((row) =>
      row.querySelector('[data-slot="bottom-sheet-option-hint"]'),
    );
    expect(hints.map((hint) => hint?.textContent ?? null)).toEqual([
      'in geniro-app',
      'On your Mac',
      null,
    ]);
    expect(hints[0]!.className.split(/\s+/)).toContain('text-muted-foreground');
    expect(rows[1]!.lastElementChild).toBe(hints[1]);
    expect(rows[0]!.lastElementChild!.getAttribute('aria-hidden')).toBe('true');
  });

  it('dims a disabled row’s label and never its hint, so the hint is not under an opacity', () => {
    const el = render(
      <BottomSheetOptions options={HINTED} value="here" onSelect={() => {}} />,
    );

    const row = el.querySelectorAll<HTMLButtonElement>('[role="option"]')[1]!;
    expect(row.disabled).toBe(true);
    expect(row.className).not.toMatch(/(^|\s)(disabled:)?opacity-/);
    const [label, hint] = [...row.children];
    expect(label!.className).toContain('group-disabled/option:opacity-45');
    expect(hint!.className).not.toMatch(/opacity/);
  });

  it('keeps a long hint from taking the row from its label', () => {
    const el = render(
      <BottomSheetOptions options={HINTED} value="here" onSelect={() => {}} />,
    );

    const hint = el.querySelector('[data-slot="bottom-sheet-option-hint"]')!;
    expect(hint.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['max-w-[45%]', 'shrink-0', 'truncate']),
    );
  });

  it.each(THEMES)(
    '%s: the hint ink reads at 4.5:1 or more on the sheet and on the chosen row',
    (theme) => {
      const ink = rgbOf(theme, '--muted-foreground');

      expect(contrast(ink, rgbOf(theme, '--card'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, rgbOf(theme, '--accent'))).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});

describe('BottomSheet', () => {
  it('calls onClose once when its scrim is pressed', async () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="Archived chats">
        <BottomSheetOptions
          options={OPTIONS}
          value="forever"
          onSelect={() => {}}
        />
      </BottomSheet>,
    );

    const scrim = document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"] > div[aria-hidden="true"]',
    );
    expect(scrim).not.toBeNull();
    act(() => {
      scrim!.click();
    });

    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('BottomSheet — a pick that closes it', () => {
  it('lets the first Back after the pick close the page under it', async () => {
    history.replaceState(null, '');
    const leavePage = vi.fn();
    function Page({ sheet }: { sheet: boolean }): React.JSX.Element {
      usePhoneBackEntry('editor', true, leavePage);
      return (
        <BottomSheet open={sheet} onClose={vi.fn()} title="Repeat">
          <BottomSheetOptions
            options={OPTIONS}
            value="week"
            onSelect={vi.fn()}
          />
        </BottomSheet>
      );
    }
    ({ root, container } = openRoot());
    const draw = async (sheet: boolean): Promise<void> => {
      await act(async () => {
        root!.render(<Page sheet={sheet} />);
      });
    };
    await draw(false);
    await draw(true);
    await draw(false);

    await act(async () => {
      history.back();
    });

    await vi.waitFor(() => {
      expect(leavePage).toHaveBeenCalledTimes(1);
    });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(leavePage).toHaveBeenCalledTimes(1);
  });
});

describe('BottomSheet — Done', () => {
  it('draws Done only when asked, and a press on it calls onClose once', async () => {
    const onClose = vi.fn();
    const sheet = (done: boolean): React.ReactElement => (
      <BottomSheet open onClose={onClose} title="Model" done={done}>
        <p>Body</p>
      </BottomSheet>
    );
    render(sheet(false));
    expect(
      document.querySelector('[data-slot="bottom-sheet-done"]'),
    ).toBeNull();

    act(() => {
      root!.render(sheet(true));
    });
    const done = document.querySelector<HTMLButtonElement>(
      '[data-slot="bottom-sheet-done"]',
    );
    expect(done?.textContent).toBe('Done');
    act(() => {
      done!.click();
    });

    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('BottomSheet — the phone tab bar', () => {
  it('ends above the tab bar below sm while the keyboard is down, and keeps its card off the safe area there', () => {
    render(
      <BottomSheet open onClose={() => undefined} title="Sort">
        <p>Body</p>
      </BottomSheet>,
    );
    const sheet = document.body.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"]',
    )!;

    expect(sheet.classList).toContain('max-sm:bottom-tab-bar');
    expect(sheet.classList).toContain('max-sm:h-auto');
    expect(sheet.classList).not.toContain(
      'max-sm:top-[var(--visible-viewport-top,0px)]',
    );
    expect(
      sheet.querySelector<HTMLElement>('div.rounded-t-sheet')!.className,
    ).toContain('max-sm:pb-[22px]');
  });

  it('reaches the bottom edge while the keyboard is up', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      const el = document.createElement('div');
      document.body.appendChild(el);
      container = el;
      root = openRoot(el).root;
      const field = document.createElement('textarea');
      document.body.appendChild(field);
      act(() => {
        root!.render(
          <BottomSheet open onClose={() => undefined} title="Sort">
            <p>Body</p>
          </BottomSheet>,
        );
      });
      act(() => {
        field.focus();
      });

      const sheet = document.body.querySelector<HTMLElement>(
        '[data-slot="bottom-sheet"]',
      )!;
      expect(sheet.classList).not.toContain('max-sm:bottom-tab-bar');
      expect(sheet.classList).toContain(
        'max-sm:top-[var(--visible-viewport-top,0px)]',
      );
      expect(sheet.classList).toContain(
        'max-sm:h-[var(--visible-viewport-height,100%)]',
      );
      expect(
        sheet.querySelector<HTMLElement>('div.rounded-t-sheet')!.classList,
      ).toContain('max-sm:max-h-full');
      expect(sheet.hasAttribute('data-visible-viewport')).toBe(true);
      field.remove();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('dims the tab bar under it with its scrim, which a press goes through', () => {
    render(
      <BottomSheet open onClose={() => undefined} title="Sort">
        <p>Body</p>
      </BottomSheet>,
    );
    const scrim = document.body.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"] [data-slot="tab-bar-scrim"]',
    )!;

    expect(scrim.className.split(' ')).toEqual(
      expect.arrayContaining(['top-full', 'h-tab-bar', 'pointer-events-none']),
    );
  });

  it('closes when a tab is pressed', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet open onClose={onClose} title="Sort">
        <p>Body</p>
      </BottomSheet>,
    );

    act(() => {
      closeOverlays();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('BottomSheet — giving focus back', () => {
  it('puts focus back where it was once the sheet has left with focus inside it', () => {
    vi.useFakeTimers();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    try {
      opener.focus();
      const sheet = (open: boolean): React.ReactElement => (
        <BottomSheet open={open} onClose={() => {}} title="Model">
          <button type="button">Sonnet</button>
        </BottomSheet>
      );
      render(sheet(true));
      document
        .querySelector<HTMLButtonElement>('[data-slot="bottom-sheet"] button')!
        .focus();

      act(() => {
        root!.render(sheet(false));
      });
      act(() => {
        vi.advanceTimersByTime(PANEL_EXIT_MS);
      });

      expect(document.querySelector('[data-slot="bottom-sheet"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
    } finally {
      vi.useRealTimers();
      opener.remove();
    }
  });

  it('lets a dialog opened from a row of the sheet give focus back where the sheet would, once closed', () => {
    vi.useFakeTimers();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    function SheetOpeningDialog(): React.JSX.Element {
      const [sheet, setSheet] = React.useState(true);
      const [dialog, setDialog] = React.useState(false);
      return (
        <>
          <BottomSheet
            open={sheet}
            onClose={() => setSheet(false)}
            title="More">
            <button
              type="button"
              onClick={() => {
                setSheet(false);
                setDialog(true);
              }}>
              Archive
            </button>
          </BottomSheet>
          <Dialog
            open={dialog}
            onClose={() => setDialog(false)}
            title="Archive this chat?">
            <button type="button">Keep</button>
          </Dialog>
        </>
      );
    }
    try {
      opener.focus();
      render(<SheetOpeningDialog />);
      const row = document.querySelector<HTMLButtonElement>(
        '[data-slot="bottom-sheet"] button',
      )!;
      row.focus();
      act(() => {
        row.click();
      });
      act(() => {
        vi.advanceTimersByTime(PANEL_EXIT_MS);
      });
      expect(document.querySelector('[data-slot="bottom-sheet"]')).toBeNull();

      act(() => {
        document
          .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
          .click();
      });

      expect(document.activeElement).toBe(opener);
    } finally {
      vi.useRealTimers();
      opener.remove();
    }
  });
});

type Point = { x: number; y: number };

const SWIPE_STEP_MS = 300;

describe('BottomSheet — swipe down', () => {
  let clock = 0;

  beforeEach(() => {
    clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function sheet(onClose: () => void, open = true): React.ReactElement {
    return (
      <BottomSheet open={open} onClose={onClose} title="Model" done>
        <div data-testid="list">
          <button type="button">Sonnet</button>
        </div>
        <input aria-label="Search models" data-testid="field" />
      </BottomSheet>
    );
  }

  function openSheet(onClose: () => void): HTMLElement {
    render(sheet(onClose));
    const panel = document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"] div.rounded-t-sheet',
    )!;
    Object.defineProperty(panel, 'offsetHeight', {
      configurable: true,
      value: 400,
    });
    return panel;
  }

  function grip(): HTMLElement {
    return document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet-grip"]',
    )!;
  }

  function touch(target: Element, type: string, points: Point[]): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', {
      value: points.map(({ x, y }) => ({ clientX: x, clientY: y })),
    });
    target.dispatchEvent(event);
    return event;
  }

  function down(target: Element, at: Point): void {
    touch(target, 'touchstart', [at]);
  }

  function move(target: Element, to: Point): Event {
    clock += SWIPE_STEP_MS;
    return touch(target, 'touchmove', [to]);
  }

  function up(target: Element): void {
    clock += SWIPE_STEP_MS;
    touch(target, 'touchend', []);
  }

  function pause(): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }

  it('closes once on a drag down from the grip past the threshold, and leaves the sheet where the finger let go', async () => {
    const onClose = vi.fn();
    const panel = openSheet(onClose);

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 130 });
    expect(panel.style.transform).toBe('translateY(30px)');
    move(grip(), { x: 200, y: 250 });
    up(grip());

    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    await pause();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(panel.style.transform).toBe('translateY(150px)');
  });

  it('springs a short slow drag back without closing', async () => {
    const onClose = vi.fn();
    const panel = openSheet(onClose);

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 140 });
    expect(panel.style.transform).toBe('translateY(40px)');
    up(grip());
    expect(panel.style.transform).toBe('');
    await pause();
    expect(onClose).not.toHaveBeenCalled();

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 130 });
    move(grip(), { x: 200, y: 260 });
    up(grip());
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('after a drag that springs back, swallows a stray click but lets the next tap through', () => {
    const onClose = vi.fn();
    openSheet(onClose);
    const row = [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].find((button) => button.textContent === 'Sonnet')!;
    const pressed = vi.fn();
    row.addEventListener('click', pressed);

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 140 });
    up(grip());
    row.click();
    expect(pressed).not.toHaveBeenCalled();

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 140 });
    up(grip());
    down(row, { x: 200, y: 300 });
    up(row);
    row.click();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('leaves a drag that starts in a list scrolled down to the list, and closes it from the top', async () => {
    const onClose = vi.fn();
    const panel = openSheet(onClose);
    const list = document.querySelector<HTMLElement>('[data-testid="list"]')!;
    list.style.overflowY = 'auto';
    Object.defineProperty(list, 'scrollHeight', {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(list, 'clientHeight', {
      configurable: true,
      value: 300,
    });
    Object.defineProperty(list, 'scrollTop', {
      configurable: true,
      value: 120,
    });
    const row = list.querySelector('button')!;

    down(row, { x: 200, y: 100 });
    move(row, { x: 200, y: 300 });
    expect(panel.style.transform).toBe('');
    up(row);
    await pause();
    expect(onClose).not.toHaveBeenCalled();

    Object.defineProperty(list, 'scrollTop', { configurable: true, value: 0 });
    down(row, { x: 200, y: 100 });
    move(row, { x: 200, y: 130 });
    move(row, { x: 200, y: 300 });
    up(row);
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('leaves a horizontal swipe to the content, neither moving nor closing the sheet', async () => {
    const onClose = vi.fn();
    const panel = openSheet(onClose);

    down(grip(), { x: 200, y: 100 });
    const swipe = move(grip(), { x: 320, y: 110 });
    expect(panel.style.transform).toBe('');
    expect(swipe.defaultPrevented).toBe(false);
    up(grip());
    await pause();
    expect(onClose).not.toHaveBeenCalled();

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 130 });
    move(grip(), { x: 200, y: 300 });
    up(grip());
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('leaves a drag that starts in a text field to the field, neither moving nor closing the sheet', async () => {
    const onClose = vi.fn();
    const panel = openSheet(onClose);
    const field = document.querySelector<HTMLInputElement>(
      '[data-testid="field"]',
    )!;

    down(field, { x: 200, y: 100 });
    move(field, { x: 200, y: 130 });
    move(field, { x: 200, y: 300 });
    expect(panel.style.transform).toBe('');
    up(field);
    await pause();
    expect(onClose).not.toHaveBeenCalled();

    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 130 });
    move(grip(), { x: 200, y: 300 });
    up(grip());
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('takes over the touchmove of a drag, so the browser does not scroll under it', () => {
    const onClose = vi.fn();
    openSheet(onClose);

    down(grip(), { x: 200, y: 100 });
    const first = move(grip(), { x: 200, y: 130 });
    expect(first.defaultPrevented).toBe(true);
    up(grip());
  });

  it('stops following a drag once the sheet is leaving', () => {
    const onClose = vi.fn();
    const panel = openSheet(onClose);
    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 130 });
    expect(panel.style.transform).toBe('translateY(30px)');
    up(grip());

    act(() => {
      root!.render(sheet(onClose, false));
    });
    down(grip(), { x: 200, y: 100 });
    move(grip(), { x: 200, y: 130 });
    expect(panel.style.transform).toBe('');
  });
});

describe('BottomSheet — focus and its name', () => {
  function tab(shift = false): void {
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }

  it('is named by its title', () => {
    render(
      <BottomSheet open onClose={() => undefined} title="Files">
        <p>Body</p>
      </BottomSheet>,
    );
    const sheet = document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"]',
    )!;
    const labelledBy = sheet.getAttribute('aria-labelledby');

    expect(labelledBy).not.toBeNull();
    expect(document.getElementById(labelledBy!)?.textContent).toBe('Files');
  });

  it('is named by its label when it shows no title', () => {
    render(
      <BottomSheet open onClose={() => undefined} label="Thread actions">
        <p>Body</p>
      </BottomSheet>,
    );
    const sheet = document.querySelector<HTMLElement>(
      '[data-slot="bottom-sheet"]',
    )!;

    expect(sheet.getAttribute('aria-label')).toBe('Thread actions');
    expect(sheet.hasAttribute('aria-labelledby')).toBe(false);
  });

  it('takes focus inside as it opens and gives it back to the opener once closed', () => {
    vi.useFakeTimers();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    try {
      opener.focus();
      const sheet = (open: boolean): React.ReactElement => (
        <BottomSheet open={open} onClose={() => {}} title="Model">
          <button type="button">Sonnet</button>
        </BottomSheet>
      );
      render(sheet(true));

      const panel = document.querySelector('[data-slot="bottom-sheet"]')!;
      expect(panel.contains(document.activeElement)).toBe(true);

      act(() => {
        root!.render(sheet(false));
      });
      act(() => {
        vi.advanceTimersByTime(PANEL_EXIT_MS);
      });

      expect(document.activeElement).toBe(opener);
    } finally {
      vi.useRealTimers();
      opener.remove();
    }
  });

  it('keeps Tab and Shift+Tab inside the sheet', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    try {
      render(
        <BottomSheet open onClose={() => undefined} title="Model" done>
          <button type="button">Sonnet</button>
          <button type="button">Opus</button>
        </BottomSheet>,
      );
      const buttons = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[data-slot="bottom-sheet"] button',
        ),
      ];
      expect(buttons.map((button) => button.textContent)).toEqual([
        'Done',
        'Sonnet',
        'Opus',
      ]);

      act(() => {
        buttons[2]!.focus();
      });
      tab();
      expect(document.activeElement).toBe(buttons[0]);

      tab(true);
      expect(document.activeElement).toBe(buttons[2]);
    } finally {
      outside.remove();
    }
  });

  it('leaves focus on a control inside that took it as the sheet opened', () => {
    function Focused(): React.JSX.Element {
      const ref = React.useRef<HTMLButtonElement | null>(null);
      React.useEffect(() => {
        ref.current?.focus();
      }, []);
      return (
        <>
          <button type="button">First</button>
          <button ref={ref} type="button">
            Chosen
          </button>
        </>
      );
    }
    render(
      <BottomSheet open onClose={() => undefined} title="Time">
        <Focused />
      </BottomSheet>,
    );

    expect(document.activeElement?.textContent).toBe('Chosen');
  });
});
