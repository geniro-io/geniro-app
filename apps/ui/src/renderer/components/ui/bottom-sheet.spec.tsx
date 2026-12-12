// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { closeOverlays } from '../overlay-closers';
import { BottomSheet, BottomSheetOptions } from './bottom-sheet';
import { Dialog } from './dialog';
import { PANEL_EXIT_MS } from './use-presence';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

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
      root = createRoot(el);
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
      field.remove();
    } finally {
      vi.unstubAllGlobals();
    }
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
