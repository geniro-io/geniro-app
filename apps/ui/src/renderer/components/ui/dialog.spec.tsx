// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { aCoveredStrip, aLowDiskAlert } from '../../__fixtures__/covered-strip';
import { afterPopstate } from '../../__tests__/after-popstate';
import { stubTopLayer } from '../../__tests__/stub-top-layer';
import { shareCoveredStrip } from '../alert-strip';
import {
  closeOverlays,
  holdsWords,
  overlaysTypedWords,
} from '../overlay-closers';
import { usePhoneBackEntry } from '../use-phone-back-entry';
import { VISIBLE_VIEWPORT_BOX } from '../use-visible-viewport';
import { Dialog, DOUBLE_TAP_MS } from './dialog';
import { Popover } from './popover';
import { Select } from './select';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  // jsdom keeps one history across the file: start each case on an entry no
  // earlier full-screen dialog marked, or it would be adopted.
  history.replaceState(null, '');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function renderDialog(open: boolean, onClose = vi.fn()): void {
  act(() => {
    root.render(
      <>
        <button type="button" id="opener">
          Open
        </button>
        <Dialog open={open} onClose={onClose} title="Rename chat">
          <form>
            <input aria-label="Title" />
            <button type="submit">Save</button>
          </form>
        </Dialog>
      </>,
    );
  });
}

function pressTab(shiftKey = false): void {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }),
    );
  });
}

describe('Dialog — portal', () => {
  it('shows itself in the top layer above a viewport popover it was opened from', () => {
    const topLayer = stubTopLayer();
    try {
      function FromPopover({ dialog }: { dialog: boolean }): React.JSX.Element {
        const trigger = React.useRef<HTMLButtonElement>(null);
        return (
          <>
            <button type="button" ref={trigger}>
              Answer
            </button>
            <Popover
              open
              onClose={vi.fn()}
              triggerRef={trigger}
              anchor="viewport"
              label="Answer">
              <Dialog open={dialog} onClose={vi.fn()} fullScreen title="Page">
                body
              </Dialog>
            </Popover>
          </>
        );
      }
      act(() => {
        root.render(<FromPopover dialog={false} />);
      });
      act(() => {
        root.render(<FromPopover dialog />);
      });

      const panel = document.querySelector('[data-slot="popover-panel"]');
      const overlay = document.querySelector('[aria-modal="true"]');
      expect(topLayer.shown).toContain(panel);
      expect(topLayer.shown.at(-1)).toBe(overlay);
    } finally {
      topLayer.restore();
    }
  });
});

describe('Dialog — a double tap on a full-screen view’s ✕', () => {
  it('swallows a second tap on the ×’s spot, which would land on what the view covered, and lets a tap elsewhere and the next press through', async () => {
    const topLayer = stubTopLayer();
    const under = vi.fn();
    function Covered(): React.JSX.Element {
      const [open, setOpen] = React.useState(true);
      return (
        <>
          <button type="button" id="under" onClick={under}>
            Thread actions
          </button>
          <Dialog
            open={open}
            fullScreen
            onClose={() => setOpen(false)}
            title="Page">
            <p>Agent page</p>
          </Dialog>
        </>
      );
    }
    act(() => {
      root.render(<Covered />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    await afterPopstate(() => {
      const tap = new MouseEvent('click', { bubbles: true, cancelable: true });
      Object.defineProperty(tap, 'pointerType', { value: 'touch' });
      document
        .querySelector<HTMLButtonElement>(
          '[role="dialog"] button[aria-label="Close"]',
        )!
        .dispatchEvent(tap);
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    act(() => {
      document.querySelector<HTMLButtonElement>('#under')!.click();
    });
    expect(under).not.toHaveBeenCalled();
    const tab = vi.fn();
    const tabButton = document.createElement('button');
    tabButton.addEventListener('click', tab);
    document.body.append(tabButton);
    act(() => {
      tabButton.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          clientX: 300,
          clientY: 800,
        }),
      );
    });
    expect(tab).toHaveBeenCalledTimes(1);
    tabButton.remove();

    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, DOUBLE_TAP_MS + 20);
      });
    });
    act(() => {
      document.querySelector<HTMLButtonElement>('#under')!.click();
    });
    expect(under).toHaveBeenCalledTimes(1);
    topLayer.restore();
  });
});

describe('Dialog focus management', () => {
  it('traps Tab inside the card in both directions', () => {
    renderDialog(true);
    const buttons = [
      ...document.querySelectorAll('[role="dialog"] button'),
    ] as HTMLButtonElement[];
    const close = buttons.find(
      (b) => b.getAttribute('aria-label') === 'Close',
    )!;
    const save = buttons.find((b) => b.textContent === 'Save')!;

    // Forward from the LAST focusable wraps to the first (the ✕).
    act(() => save.focus());
    pressTab();
    expect(document.activeElement).toBe(close);

    // Shift+Tab from the FIRST focusable wraps to the last.
    pressTab(true);
    expect(document.activeElement).toBe(save);
  });

  it('restores focus to the opener on close', () => {
    renderDialog(false);
    const opener = container.querySelector<HTMLButtonElement>('#opener')!;
    act(() => opener.focus());

    renderDialog(true);
    expect(document.activeElement).not.toBe(opener);

    renderDialog(false);
    expect(document.activeElement).toBe(opener);
  });

  function renderInApp(open: boolean): void {
    act(() => {
      root.render(
        <main data-focus-home="">
          <button type="button">In the page</button>
          <Dialog open={open} onClose={vi.fn()} title="Interrupted runs">
            <button type="button">Continue</button>
          </Dialog>
        </main>,
      );
    });
  }

  it('gives focus to the app’s content when it opened by itself, with focus on nothing', () => {
    renderInApp(false);
    expect(document.activeElement).toBe(document.body);

    renderInApp(true);
    renderInApp(false);
    expect(document.activeElement).toBe(container.querySelector('main'));
  });
});

/**
 * Escape belongs to ONE dialog — the one on top.
 *
 * With a `document` listener per dialog, every open dialog would close on
 * every Escape: the ⤢ editor opened from inside the New task dialog would
 * take the New task dialog down with it — and a label field's Escape
 * ("abandon this label") would close the whole form around it, draft and all.
 */
describe('Dialog — the key that opened it, still held', () => {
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

  it('does not repeat onto the control that took focus', () => {
    renderDialog(true);

    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
  });

  const release = (key: string): void => {
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keyup', { key, bubbles: true }),
      );
    });
  };

  it('presses again once the key is released', () => {
    renderDialog(true);
    press('Enter', { repeat: true });
    release('Enter');

    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(false);
  });
});

describe('Dialog — Escape', () => {
  function Stack({
    inner,
    onOuterClose,
    onInnerClose,
  }: {
    inner: boolean;
    onOuterClose: () => void;
    onInnerClose: () => void;
  }): React.JSX.Element {
    return (
      <Dialog open onClose={onOuterClose} title="New task">
        <input aria-label="Outer field" />
        <Dialog open={inner} onClose={onInnerClose} title="Description">
          <input aria-label="Inner field" />
        </Dialog>
      </Dialog>
    );
  }

  const escapeFrom = (target: Element | null): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      (target ?? document.body).dispatchEvent(event);
    });
    return event;
  };

  it('closes only the dialog on TOP when one is open over another', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    // The outer is open first and the inner opened over it — the order a user
    // produces by pressing ⤢ inside a form.
    act(() => {
      root.render(
        <Stack inner={false} onOuterClose={outer} onInnerClose={inner} />,
      );
    });
    act(() => {
      root.render(<Stack inner onOuterClose={outer} onInnerClose={inner} />);
    });

    escapeFrom(document.activeElement);

    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});

/**
 * A dialog the user must answer: no ✕, and neither Escape nor a backdrop click
 * closes it, while its own controls still do.
 */
describe('Dialog — dismissible={false}', () => {
  function renderFixed(onClose: () => void, dismissible = false): void {
    act(() => {
      root.render(
        <Dialog open onClose={onClose} title="Choose" dismissible={dismissible}>
          <button type="button">Continue</button>
        </Dialog>,
      );
    });
  }

  function pressEscape(): void {
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
  }

  function overlay(): HTMLElement {
    return document.querySelector<HTMLElement>('[role="dialog"]')!;
  }

  it('ignores Escape', () => {
    const onClose = vi.fn();
    renderFixed(onClose);

    pressEscape();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores a backdrop click', () => {
    const onClose = vi.fn();
    renderFixed(onClose);

    act(() => overlay().click());

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Dialog — a press on the backdrop', () => {
  const overlay = (): HTMLElement =>
    document.querySelector<HTMLElement>('[role="dialog"]')!;
  const backdrop = (): HTMLElement =>
    overlay().querySelector<HTMLElement>('[aria-hidden="true"]')!;
  const field = (): HTMLElement =>
    overlay().querySelector<HTMLElement>('[aria-label="Title"]')!;
  /** What a browser sends for one press: the click goes to what holds both ends. */
  function drag(from: HTMLElement, to: HTMLElement): void {
    act(() => {
      from.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      );
      to.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      (from === to ? from : overlay()).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
  }

  it('keeps the window and its typed text when a selection is dragged over its edge', () => {
    const onClose = vi.fn();
    renderDialog(true, onClose);

    drag(field(), backdrop());
    drag(backdrop(), field());
    expect(onClose).not.toHaveBeenCalled();

    drag(backdrop(), backdrop());
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('Dialog — closeHeld', () => {
  function renderHeld(held: boolean, onClose = vi.fn(), viewer = false): void {
    act(() => {
      root.render(
        <Dialog
          open
          viewer={viewer}
          closeHeld={held}
          onClose={onClose}
          title="Move stage">
          <button type="button">Cancel</button>
        </Dialog>,
      );
    });
  }

  const closeButton = (): HTMLButtonElement =>
    document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
  const overlay = (): HTMLElement =>
    document.querySelector<HTMLElement>('[role="dialog"]')!;
  const pressEscape = (): void =>
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });

  it('closes on nothing while held — the ✕, Escape, the backdrop or a tab press — and again once released', () => {
    const onClose = vi.fn();
    renderHeld(true, onClose);

    act(() => closeButton().click());
    pressEscape();
    act(() => overlay().click());
    act(() => {
      closeOverlays();
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(overlay()).not.toBeNull();

    renderHeld(false, onClose);
    act(() => closeButton().click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps an open thread, and the held dialog on it, through the platform’s Back, and lets Back close the thread once released', async () => {
    const leaveThread = vi.fn();
    function Thread({ held }: { held: boolean }): React.JSX.Element {
      const [open, setOpen] = React.useState(true);
      usePhoneBackEntry('chats', open, () => {
        leaveThread();
        setOpen(false);
      });
      return open ? (
        <Dialog open closeHeld={held} onClose={vi.fn()} title="Move stage">
          <p>Moving</p>
        </Dialog>
      ) : (
        <p>Chats</p>
      );
    }
    const draw = async (held: boolean): Promise<void> => {
      await act(async () => {
        root.render(<Thread held={held} />);
      });
    };
    await draw(false);
    await draw(true);

    await afterPopstate(() => history.back(), 'the platform back');

    expect(leaveThread).not.toHaveBeenCalled();
    expect(overlay()).not.toBeNull();

    await draw(false);
    await act(async () => {
      await vi.waitFor(() => {
        expect(history.state).not.toHaveProperty('geniroPhoneHeld');
        expect(history.state).not.toHaveProperty('geniroPhoneHeldUnder');
      });
    });
    await afterPopstate(() => history.back(), 'the platform back');

    expect(leaveThread).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('Dialog — pickers inside the scrolling body', () => {
  it('a picker opened inside it escapes the body it would be clipped by', () => {
    // The body scrolls (`overflow-y-auto`), so an absolutely-positioned menu is
    // cut at its edge — and `overflow-x: visible` cannot be restored on a box
    // that scrolls vertically. Reported as the run-configuration editor's
    // branch list being cut off. The dialog declares the clip so every picker
    // inside escapes it without being passed anything.
    act(() => {
      root.render(
        <Dialog open onClose={vi.fn()} title="Edit configuration">
          <Select
            groups={[{ items: [{ value: 'main', label: 'main' }] }]}
            value="main"
            aria-label="Branch"
            onValueChange={vi.fn()}
          />
        </Dialog>,
      );
    });
    act(() => {
      document
        .querySelector<HTMLButtonElement>('[data-menu-trigger]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const panel = document.querySelector<HTMLElement>(
      '[data-slot="menu-panel"]',
    )!;
    expect(panel.style.position).toBe('fixed');
  });
});

/**
 * A full-screen dialog covers the whole app, so it must always offer a way out:
 * a ✕ big enough for a finger inside the safe area, Escape, and the platform's
 * Back through a history entry it holds while open.
 */
describe('Dialog — full screen', () => {
  function Viewer({
    onClose,
    fullScreen = true,
    dismissible = true,
  }: {
    onClose: () => void;
    fullScreen?: boolean;
    dismissible?: boolean;
  }): React.JSX.Element {
    const [open, setOpen] = React.useState(true);
    return (
      <Dialog
        open={open}
        fullScreen={fullScreen}
        dismissible={dismissible}
        title="Plan"
        onClose={() => {
          onClose();
          setOpen(false);
        }}>
        <p>Page</p>
      </Dialog>
    );
  }

  /** Renders, then lets the deferred history push run. */
  async function renderViewer(
    props: Parameters<typeof Viewer>[0],
  ): Promise<void> {
    await act(async () => {
      root.render(<Viewer {...props} />);
    });
  }

  const closeButton = (): HTMLButtonElement =>
    document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
  const overlay = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[role="dialog"]');

  it('pushes one history entry while open', async () => {
    const push = vi.spyOn(history, 'pushState');
    await renderViewer({ onClose: vi.fn() });

    expect(push).toHaveBeenCalledTimes(1);
  });

  it('closes on the platform’s Back', async () => {
    const onClose = vi.fn();
    await renderViewer({ onClose });

    await afterPopstate(() => history.back(), 'the platform back');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(overlay()).toBeNull();
  });

  it('pops its entry exactly once when the ✕ is pressed, even twice', async () => {
    const onClose = vi.fn();
    await renderViewer({ onClose });
    const back = vi.spyOn(history, 'back');

    await afterPopstate(() => {
      closeButton().click();
      closeButton().click();
    }, 'the ✕');

    expect(back).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(overlay()).toBeNull();
  });

  it('closes only the top one of two stacked full-screen dialogs on Back', async () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    function Stacked({ inner }: { inner: boolean }): React.JSX.Element {
      return (
        <Dialog open fullScreen onClose={closeOuter} title="Changes">
          <Dialog open={inner} fullScreen onClose={closeInner} title="Page">
            body
          </Dialog>
        </Dialog>
      );
    }
    await act(async () => {
      root.render(<Stacked inner={false} />);
    });
    await act(async () => {
      root.render(<Stacked inner />);
    });

    await afterPopstate(() => history.back(), 'the platform back');

    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });
});

describe('Dialog — a full-screen window its own Save closed', () => {
  it('leaves the next platform Back to the page under it', async () => {
    const leavePage = vi.fn();
    function Page({ open }: { open: boolean }): React.JSX.Element {
      usePhoneBackEntry('board', true, leavePage);
      return (
        <Dialog open={open} onClose={vi.fn()} fullScreen title="New task">
          body
        </Dialog>
      );
    }
    for (const open of [false, true, false]) {
      await act(async () => {
        root.render(<Page open={open} />);
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    }

    await afterPopstate(() => history.back(), 'the platform back');
    await act(async () => {
      for (let turn = 0; turn < 20; turn++) {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    });
    expect(leavePage).toHaveBeenCalledTimes(1);
  });
});

describe('Dialog — the phone tab bar', () => {
  const overlayOf = (): HTMLElement =>
    document.body.querySelector<HTMLElement>(
      '[role="dialog"][aria-modal="true"]',
    )!;

  function renderPhoneDialog(
    props: {
      fullScreen?: boolean;
      dismissible?: boolean;
      onClose?: () => void;
    } = {},
  ): void {
    act(() => {
      root.render(
        <>
          <textarea data-slot="composer" />
          <Dialog
            open
            title="Rename chat"
            onClose={props.onClose ?? vi.fn()}
            fullScreen={props.fullScreen}
            dismissible={props.dismissible}>
            <p>Body</p>
          </Dialog>
        </>,
      );
    });
  }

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
      renderPhoneDialog({ fullScreen: true });
      act(() => {
        container
          .querySelector<HTMLTextAreaElement>('[data-slot="composer"]')!
          .focus();
      });

      expect(overlayOf().classList).not.toContain('max-sm:bottom-tab-bar');
      expect(overlayOf().classList).toContain('inset-0');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the tab bar’s room at the tap on a field, giving it up only as the window shrinks', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(844);
    try {
      renderPhoneDialog({ fullScreen: true });
      act(() => {
        container
          .querySelector<HTMLTextAreaElement>('[data-slot="composer"]')!
          .focus();
      });

      expect(overlayOf().style.getPropertyValue('--keyboard-taken')).toBe(
        '0px',
      );
      for (const each of VISIBLE_VIEWPORT_BOX.split(' ')) {
        expect(overlayOf().classList).toContain(each);
      }
    } finally {
      windowHeight.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ['a full-screen dialog', true],
    ['a card', false],
  ])(
    'stands over the part of the window the keyboard leaves visible while it is up: %s',
    (_name, fullScreen) => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn((query: string) => ({
          matches: query === '(pointer: coarse)',
          addEventListener: () => {},
          removeEventListener: () => {},
        })),
      );
      try {
        renderPhoneDialog({ fullScreen });
        act(() => {
          container
            .querySelector<HTMLTextAreaElement>('[data-slot="composer"]')!
            .focus();
        });

        for (const each of VISIBLE_VIEWPORT_BOX.split(' ')) {
          expect(overlayOf().classList).toContain(each);
        }
        expect(overlayOf().classList).toContain('inset-0');
        expect(overlayOf().hasAttribute('data-visible-viewport')).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('closes a dismissible dialog when a tab is pressed', () => {
    const onClose = vi.fn();
    renderPhoneDialog({ onClose });

    act(() => {
      closeOverlays();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Dialog — first focus on a touch screen', () => {
  function renderForm(): void {
    act(() => {
      root.render(
        <Dialog open fullScreen title="New schedule" onClose={vi.fn()}>
          <input aria-label="Name" />
          <button type="button">Time</button>
        </Dialog>,
      );
    });
  }

  it('takes focus on the card rather than raising the keyboard for its first field', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      renderForm();
      const card = document.body.querySelector(
        '[role="dialog"] [tabindex="-1"]',
      );
      expect(document.activeElement).toBe(card);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Dialog — what a tab press would lose', () => {
  function typeInto(
    field: HTMLInputElement | HTMLTextAreaElement,
    text: string,
  ): void {
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(field) as object,
        'value',
      )!.set!;
      setter.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  function renderForm(): void {
    act(() => {
      root.render(
        <Dialog open onClose={() => {}} title="New schedule">
          <input aria-label="Name" />
          <div data-slot="search-field">
            <input aria-label="Search" />
          </div>
        </Dialog>,
      );
    });
  }

  const field = (label: string): HTMLInputElement =>
    document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

  it('holds nothing until the user types into one of its fields', () => {
    renderForm();

    expect(overlaysTypedWords()).toBeNull();
    typeInto(field('Name'), 'Morning check');

    expect(overlaysTypedWords()).toBe('lost');
  });

  it('holds words typed in a card that sends them only while that card has some', () => {
    const draw = (card: React.ReactNode): void =>
      act(() => {
        root.render(
          <Dialog open onClose={() => {}} title="Needs you">
            {card}
          </Dialog>,
        );
      });
    const card = (held: boolean): React.JSX.Element => (
      <div {...holdsWords(held)}>
        <input aria-label="Answer" />
      </div>
    );
    draw(card(true));
    expect(overlaysTypedWords()).toBeNull();
    typeInto(field('Answer'), 'my own words');
    expect(overlaysTypedWords()).toBe('lost');

    draw(card(false));
    expect(overlaysTypedWords()).toBeNull();

    draw(card(true));
    expect(overlaysTypedWords()).toBe('lost');

    draw(null);
    expect(overlaysTypedWords()).toBeNull();
  });

  it('says whether the words typed stay once it closes', () => {
    const draw = (other: boolean): void =>
      act(() => {
        root.render(
          <Dialog open onClose={() => {}} title="Needs you">
            <div {...holdsWords(true, { kept: true })}>
              <input aria-label="Answer" />
            </div>
            {other ? (
              <div {...holdsWords(true)}>
                <input aria-label="Note" />
              </div>
            ) : null}
          </Dialog>,
        );
      });
    draw(true);
    typeInto(field('Answer'), 'my own words');
    expect(overlaysTypedWords()).toBe('kept');
    typeInto(field('Note'), 'not on a Friday');
    expect(overlaysTypedWords()).toBe('partly-kept');
    draw(false);
    expect(overlaysTypedWords()).toBe('kept');
  });

  it('forgets what was typed once it closes', () => {
    renderForm();
    typeInto(field('Name'), 'Morning check');

    act(() => {
      root.render(
        <Dialog open={false} onClose={() => {}} title="New schedule">
          <input aria-label="Name" />
        </Dialog>,
      );
    });

    expect(overlaysTypedWords()).toBeNull();
  });
});

describe('Dialog — a platform Back over typed words', () => {
  // The Back, then the step forward that answers a kept window.
  const back = async (): Promise<void> => {
    await afterPopstate(() => history.back(), 'the platform back');
    await act(async () => {
      for (let turn = 0; turn < 20; turn++) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    });
  };
  const titleField = (): HTMLInputElement =>
    document.querySelector<HTMLInputElement>('input[aria-label="Title"]')!;
  const asked = (): boolean =>
    document.body.textContent.includes('Leave without saving?');

  async function renderForm(
    onClose: () => void,
    {
      kept = false,
      draft,
      holdsText,
    }: {
      kept?: boolean;
      draft?: React.ComponentProps<typeof Dialog>['draft'];
      holdsText?: () => boolean;
    } = {},
  ): Promise<void> {
    await act(async () => {
      root.render(
        <Dialog
          open
          fullScreen
          onClose={onClose}
          draft={draft}
          holdsText={holdsText}
          title="New task">
          <div {...(kept ? holdsWords(true, { kept }) : {})}>
            <input aria-label="Title" />
          </div>
        </Dialog>,
      );
    });
  }

  function type(text: string): void {
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(titleField(), text);
      titleField().dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('asks before the phone’s Back drops typed words, takes a second Back as Keep editing and closes on Leave', async () => {
    const onClose = vi.fn();
    await renderForm(onClose);
    type('half a thought');

    await back();
    expect(asked()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(titleField().value).toBe('half a thought');

    await back();
    expect(asked()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();

    await back();
    await afterPopstate(() => {
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent.trim() === 'Leave')!
        .click();
    }, 'Leave');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    { when: 'nothing was typed', text: '', kept: false },
    { when: 'the typed words are kept', text: 'still there', kept: true },
  ])('closes on the phone’s Back at once where $when', async (each) => {
    const onClose = vi.fn();
    await renderForm(onClose, { kept: each.kept });
    if (each.text !== '') {
      type(each.text);
    }

    await back();

    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('takes a Back over the question its ✕ raised as Keep editing, and asks nothing once the words are erased', async () => {
    const onClose = vi.fn();
    await renderForm(onClose, { holdsText: () => titleField().value !== '' });
    type('half a thought');
    expect(overlaysTypedWords()).toBe('lost');

    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
        .click();
    });
    expect(asked()).toBe(true);
    await back();
    expect(asked()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();

    type('');
    expect(overlaysTypedWords()).toBeNull();
    await back();

    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves the question to a window that asks about its own draft, so it is asked once', async () => {
    const onClose = vi.fn();
    await renderForm(onClose, {
      draft: {
        unsaved: () => true,
        mayAsk: () => true,
        asking: false,
        stay: vi.fn(),
        drop: vi.fn(),
      },
    });
    type('half a thought');

    await back();

    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  const settleTurns = (): Promise<void> =>
    act(async () => {
      for (let turn = 0; turn < 20; turn++) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    });
  const pressClose = async (): Promise<void> => {
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
        .click();
    });
    await settleTurns();
  };

  /** A window with a question of its own, on a page that holds an entry below. */
  function OwnQuestion({
    closes = false,
    log,
  }: {
    closes?: boolean;
    log: string[];
  }): React.JSX.Element {
    const [page, setPage] = React.useState(true);
    const [open, setOpen] = React.useState(false);
    const [asking, setAsking] = React.useState(false);
    // The window opens over a page that already holds its entry.
    React.useEffect(() => {
      const timer = setTimeout(() => setOpen(true), 0);
      return () => clearTimeout(timer);
    }, []);
    usePhoneBackEntry('team', page, () => {
      log.push('page closed');
      setPage(false);
    });
    return page ? (
      <>
        <Dialog
          open={open}
          fullScreen
          title="Note"
          onClose={() => (closes ? setOpen(false) : setAsking(true))}
          draft={{
            unsaved: () => true,
            mayAsk: () => true,
            asking,
            stay: () => setAsking(false),
            drop: () => setOpen(false),
          }}>
          <input aria-label="Title" />
        </Dialog>
        {asking ? <p>Its own question</p> : null}
      </>
    ) : (
      <p>The list</p>
    );
  }
  const ownAsked = (): boolean =>
    document.body.textContent.includes('Its own question');

  it.each([
    { raised: 'the platform’s Back', raise: back },
    { raised: 'its ✕', raise: pressClose },
  ])(
    'takes a Back over the window’s own question, raised by $raised, as Keep editing',
    async ({ raise }) => {
      history.replaceState(null, '');
      history.pushState(null, '');
      const log: string[] = [];
      await act(async () => {
        root.render(<OwnQuestion log={log} />);
      });
      await settleTurns();
      type('half a thought');

      for (const _again of [1, 2]) {
        await raise();
        expect(ownAsked()).toBe(true);

        await back();
        expect(ownAsked()).toBe(false);
        expect(titleField().value).toBe('half a thought');
      }
      expect(log).toEqual([]);
    },
  );

  it('leaves no dead Back behind a window that closed once its Back reached it', async () => {
    history.replaceState(null, '');
    history.pushState(null, '');
    const log: string[] = [];
    await act(async () => {
      root.render(<OwnQuestion log={log} closes />);
    });
    await settleTurns();

    await back();
    expect(titleField()).toBeNull();
    expect(log).toEqual([]);

    await back();
    expect(log).toEqual(['page closed']);
  });
});

describe('Dialog — a lost daemon', () => {
  it("shows the connection line under a full-screen dialog's header, with its Retry, and none in a card", () => {
    const onRetry = vi.fn();
    const covered = aCoveredStrip({
      connection: {
        reason: 'connect ECONNREFUSED 127.0.0.1:47625',
        retrying: false,
        onRetry,
      },
    });
    const dialog = (fullScreen: boolean): React.ReactElement => (
      <>
        <Dialog
          open
          onClose={() => {}}
          fullScreen={fullScreen}
          title="Review changes">
          <p>Files</p>
        </Dialog>
      </>
    );
    shareCoveredStrip(covered);
    try {
      act(() => {
        root.render(dialog(true));
      });
      const strip = document.querySelector<HTMLElement>(
        '[role="dialog"] [data-slot="alert-strip"]',
      );
      expect(strip?.textContent).toContain("Geniro isn't responding.");
      const retry = [...strip!.querySelectorAll('button')].find(
        (button) => button.textContent === 'Retry',
      );
      act(() => {
        retry!.click();
      });
      expect(onRetry).toHaveBeenCalledTimes(1);

      act(() => {
        shareCoveredStrip(null);
      });
      expect(
        document.querySelector('[role="dialog"] [data-slot="alert-strip"]'),
      ).toBeNull();

      act(() => {
        shareCoveredStrip(covered);
      });
      act(() => {
        root.render(dialog(false));
      });
      expect(
        document.querySelector('[role="dialog"] [data-slot="alert-strip"]'),
      ).toBeNull();
    } finally {
      shareCoveredStrip(null);
    }
  });
});

describe('Dialog — focus once the lost daemon is back', () => {
  const lost = aCoveredStrip({
    connection: {
      reason: 'connect ECONNREFUSED 127.0.0.1:47625',
      retrying: false,
      onRetry: () => undefined,
    },
  });
  const review = (
    <Dialog open onClose={() => {}} fullScreen title="Review changes">
      <button type="button">README.md</button>
    </Dialog>
  );
  const retryButton = (): HTMLButtonElement =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[role="dialog"] [data-slot="alert-strip"] button',
      ),
    ].find((button) => button.textContent === 'Retry')!;

  it('gives focus back to what held it when the line came, once Retry has brought the daemon back', () => {
    try {
      act(() => {
        root.render(review);
      });
      const file = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'README.md',
      )!;
      act(() => {
        file.focus();
      });
      act(() => {
        shareCoveredStrip(lost);
      });
      act(() => {
        retryButton().focus();
      });

      act(() => {
        shareCoveredStrip(null);
      });

      expect(document.activeElement).toBe(file);
    } finally {
      shareCoveredStrip(null);
    }
  });

  it('keeps focus inside the dialog once a warning that stood before it opened is dismissed there', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    shareCoveredStrip(
      aCoveredStrip({
        alerts: [aLowDiskAlert()],
        onDismiss: () => shareCoveredStrip(null),
      }),
    );
    try {
      act(() => {
        root.render(review);
      });
      const strip = document.querySelector(
        '[role="dialog"] [data-slot="alert-strip"]',
      )!;
      expect(strip.getAttribute('role')).toBe('status');
      const dismiss = strip.querySelector<HTMLButtonElement>(
        '[aria-label="Hide alert"]',
      )!;
      act(() => {
        dismiss.focus();
      });
      act(() => {
        dismiss.click();
      });

      expect(
        document.querySelector('[role="dialog"] [data-slot="alert-strip"]'),
      ).toBeNull();
      expect(
        document
          .querySelector('[role="dialog"]')!
          .contains(document.activeElement),
      ).toBe(true);
    } finally {
      shareCoveredStrip(null);
      opener.remove();
    }
  });
});

describe('a full-screen page on the Mac', () => {
  const observed: (() => void)[] = [];

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(told: () => void) {
          observed.push(told);
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    observed.length = 0;
    vi.unstubAllGlobals();
  });

  it('lies over the app’s content alone, and is left by Back', () => {
    const home = document.createElement('main');
    home.setAttribute('data-focus-home', '');
    home.getBoundingClientRect = () => new DOMRect(64, 40, 1216, 760);
    container.before(home);
    const onClose = vi.fn();
    act(() => {
      root.render(
        <Dialog open onClose={onClose} title="Changes" fullScreen page>
          <p>src/auth.ts</p>
        </Dialog>,
      );
    });

    const page = document.querySelector<HTMLElement>('[data-page]')!;
    expect(page.style.left).toBe('64px');
    expect(page.style.top).toBe('40px');
    expect(page.style.width).toBe('1216px');
    expect(page.querySelector('button[aria-label="Close"]')).toBeNull();
    act(() => {
      page
        .querySelector<HTMLButtonElement>('button[aria-label="Back"]')!
        .click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    home.remove();
  });
});
