// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { afterPopstate } from '../../__tests__/after-popstate';
import { stubTopLayer } from '../../__tests__/stub-top-layer';
import { shareCoveredConnection } from '../alert-strip';
import { watchHardwareKeyboard } from '../hardware-keyboard';
import { closeOverlays, overlaysHoldInput } from '../overlay-closers';
import { usePhoneBackEntry } from '../use-phone-back-entry';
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
  it('renders its overlay straight into the body, out of a clipping, zoomed parent', () => {
    container.style.overflow = 'hidden';
    container.style.zoom = '0.5';
    renderDialog(true);

    const overlay = document.querySelector('[role="dialog"]')!;
    expect(overlay.parentElement).toBe(document.body);
    expect(container.contains(overlay)).toBe(false);
  });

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

describe('Dialog — the corner ✕ on a phone', () => {
  const closeOf = (): string[] =>
    document.body
      .querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
      .className.split(/\s+/);

  it('stands 40px tall and wide below sm and 28px from sm up', () => {
    act(() => {
      root.render(
        <Dialog open onClose={vi.fn()} title="Rename chat">
          <p>Body</p>
        </Dialog>,
      );
    });

    expect(closeOf()).toContain('size-[28px]');
    expect(closeOf()).toContain('max-sm:size-touch');
  });

  it('leaves a viewer’s ✕ at its own 44px', () => {
    act(() => {
      root.render(
        <Dialog open viewer onClose={vi.fn()} title="Picture">
          <p>Body</p>
        </Dialog>,
      );
    });

    expect(closeOf()).toContain('size-[44px]');
    expect(closeOf()).not.toContain('max-sm:size-touch');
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
  it('moves initial focus to the first focusable child after the corner ✕', () => {
    renderDialog(true);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Title');
  });

  it('focuses the element it is told to start at, in place of the first', () => {
    function Starting(): React.JSX.Element {
      const start = React.useRef<HTMLButtonElement>(null);
      return (
        <Dialog open onClose={vi.fn()} title="Run" initialFocus={start}>
          <button type="button">Help</button>
          <button type="button" ref={start}>
            Start here
          </button>
        </Dialog>
      );
    }
    act(() => {
      root.render(<Starting />);
    });

    expect(document.activeElement?.textContent).toBe('Start here');
  });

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

  it('lets the app’s content take focus only until a pointer is pressed, so a press on an empty part leaves focus on nothing', () => {
    renderInApp(false);
    const main = container.querySelector('main')!;
    expect(main.hasAttribute('tabindex')).toBe(false);

    renderInApp(true);
    renderInApp(false);
    expect(main.getAttribute('tabindex')).toBe('-1');

    act(() => {
      main.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(main.hasAttribute('tabindex')).toBe(false);
  });

  it('lets the app’s content stop taking focus once focus leaves it', () => {
    renderInApp(false);
    const main = container.querySelector('main')!;
    renderInApp(true);
    renderInApp(false);
    const control = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'In the page',
    )!;
    act(() => control.focus());
    expect(main.hasAttribute('tabindex')).toBe(false);
  });

  it('still gives focus back to an opener in the app’s content', () => {
    renderInApp(false);
    const opener = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'In the page',
    )!;
    act(() => opener.focus());

    renderInApp(true);
    renderInApp(false);
    expect(document.activeElement).toBe(opener);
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

  it('keeps the repeat from reaching a key handler of the dialog’s own', () => {
    const onKey = vi.fn();
    act(() => {
      root.render(
        <Dialog open onClose={vi.fn()} title="Rename chat">
          <input aria-label="Title" onKeyDown={onKey} />
        </Dialog>,
      );
    });

    press('Enter', { repeat: true });
    expect(onKey).not.toHaveBeenCalled();

    press('Enter');
    expect(onKey).toHaveBeenCalledTimes(1);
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

  it('keeps guarding when only a modifier of the chord that opened it is released', () => {
    renderDialog(true);
    release('Shift');
    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
    release('Shift');
    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);

    release('Enter');
    expect(press('Enter', { repeat: true }).defaultPrevented).toBe(false);
  });

  it('lets a new key through, and its repeats', () => {
    renderDialog(true);

    expect(press('Space').defaultPrevented).toBe(false);
    expect(press('Space', { repeat: true }).defaultPrevented).toBe(false);
  });

  it('stops guarding once the dialog closes', () => {
    renderDialog(true);
    renderDialog(false);
    document.getElementById('opener')!.focus();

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

  it('keeps the inner dialog on top when the outer re-renders with a new onClose', () => {
    // Callers pass inline arrows, so every render of the surrounding screen
    // hands the outer dialog a new `onClose`. Re-registering on that identity
    // change would move the outer dialog back to the top of the stack.
    const inner = vi.fn();
    const firstOuter = vi.fn();
    const secondOuter = vi.fn();
    act(() => {
      root.render(
        <Stack inner={false} onOuterClose={firstOuter} onInnerClose={inner} />,
      );
    });
    act(() => {
      root.render(
        <Stack inner onOuterClose={firstOuter} onInnerClose={inner} />,
      );
    });
    act(() => {
      root.render(
        <Stack inner onOuterClose={secondOuter} onInnerClose={inner} />,
      );
    });

    escapeFrom(document.activeElement);

    expect(inner).toHaveBeenCalledTimes(1);
    expect(firstOuter).not.toHaveBeenCalled();
    expect(secondOuter).not.toHaveBeenCalled();
  });

  it('hands Escape back to the dialog below once the top one has closed', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    act(() => {
      root.render(
        <Stack inner={false} onOuterClose={outer} onInnerClose={inner} />,
      );
    });
    act(() => {
      root.render(<Stack inner onOuterClose={outer} onInnerClose={inner} />);
    });
    act(() => {
      root.render(
        <Stack inner={false} onOuterClose={outer} onInnerClose={inner} />,
      );
    });

    escapeFrom(document.activeElement);

    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).not.toHaveBeenCalled();
  });

  it('calls the LATEST onClose it was given', () => {
    const first = vi.fn();
    const second = vi.fn();
    act(() => {
      root.render(
        <Dialog open onClose={first} title="Rename chat">
          body
        </Dialog>,
      );
    });
    act(() => {
      root.render(
        <Dialog open onClose={second} title="Rename chat">
          body
        </Dialog>,
      );
    });

    escapeFrom(document.body);

    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('leaves an Escape a control inside it already handled alone', () => {
    // A control that owns the key says so with `preventDefault` — the same
    // contract `menu.tsx`'s `consume()` follows. Closing anyway made that
    // control's own Escape (abandon THIS edit) cost the whole dialog.
    const onClose = vi.fn();
    act(() => {
      root.render(
        <Dialog open onClose={onClose} title="New task">
          <input
            aria-label="Owns Escape"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
              }
            }}
          />
        </Dialog>,
      );
    });

    escapeFrom(document.querySelector('[aria-label="Owns Escape"]'));

    expect(onClose).not.toHaveBeenCalled();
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

  it('shows no corner ✕', () => {
    renderFixed(vi.fn());

    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Close"]')).toBeNull();
  });

  it('ignores Escape', () => {
    const onClose = vi.fn();
    renderFixed(onClose);

    pressEscape();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps Escape from reaching the dialog under it', () => {
    const outer = vi.fn();
    function Stack({ inner }: { inner: boolean }): React.JSX.Element {
      return (
        <Dialog open onClose={outer} title="Outer">
          <Dialog
            open={inner}
            onClose={vi.fn()}
            dismissible={false}
            title="Inner">
            <input aria-label="Inner field" />
          </Dialog>
        </Dialog>
      );
    }
    act(() => {
      root.render(<Stack inner={false} />);
    });
    act(() => {
      root.render(<Stack inner />);
    });

    pressEscape();

    expect(outer).not.toHaveBeenCalled();
  });

  it('ignores a backdrop click', () => {
    const onClose = vi.fn();
    renderFixed(onClose);

    act(() => overlay().click());

    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the ✕, Escape and the backdrop on a default dialog', () => {
    const onClose = vi.fn();
    renderFixed(onClose, true);

    act(() =>
      document
        .querySelector<HTMLButtonElement>('[aria-label="Close"]')!
        .click(),
    );
    pressEscape();
    act(() => overlay().click());

    expect(onClose).toHaveBeenCalledTimes(3);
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

  it('holds the ✕ the way a busy button is held: dimmed by aria-disabled, still focusable, with no spinner and no new size', () => {
    renderHeld(false);
    const resting = closeButton().className;

    renderHeld(true);

    expect(closeButton().getAttribute('aria-disabled')).toBe('true');
    expect(closeButton().disabled).toBe(false);
    expect(closeButton().hasAttribute('aria-busy')).toBe(false);
    expect(closeButton().querySelector('[data-slot="spinner"]')).toBeNull();
    expect(closeButton().className).toBe(resting);
    expect(closeButton().className).toContain('aria-disabled:opacity-45');
    expect(closeButton().className).toContain(
      'aria-disabled:cursor-not-allowed',
    );
  });

  it('keeps keyboard focus on the ✕ when it becomes held, and lets it go again afterwards', () => {
    renderHeld(false);
    closeButton().focus();

    renderHeld(true);
    expect(closeButton().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(closeButton());

    renderHeld(false);
    expect(document.activeElement).toBe(closeButton());
    expect(closeButton().hasAttribute('aria-disabled')).toBe(false);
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

  it('keeps the Escape for itself while held, so the dialog under it does not close either', () => {
    const outer = vi.fn();
    function Stack({ inner }: { inner: boolean }): React.JSX.Element {
      return (
        <Dialog open onClose={outer} title="Outer">
          <Dialog open={inner} closeHeld onClose={vi.fn()} title="Inner">
            <p>Saving</p>
          </Dialog>
        </Dialog>
      );
    }
    act(() => {
      root.render(<Stack inner={false} />);
    });
    act(() => {
      root.render(<Stack inner />);
    });

    pressEscape();

    expect(outer).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus inside while held when the backdrop is pressed, so Tab still walks the dialog and not the page under it', () => {
    renderHeld(true);
    const press = (target: Element): boolean =>
      target.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      );

    expect(press(overlay().firstElementChild!)).toBe(false);
    expect(press(closeButton())).toBe(true);
  });

  it('lets a press reach a field of a dialog opened from inside another one, whose events bubble through the outer one', () => {
    act(() => {
      root.render(
        <Dialog open onClose={vi.fn()} title="MCP servers">
          <Dialog open onClose={vi.fn()} title="Sign in">
            <input aria-label="Client ID" />
          </Dialog>
        </Dialog>,
      );
    });
    const field = document.querySelector<HTMLInputElement>(
      'input[aria-label="Client ID"]',
    )!;

    expect(
      field.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      ),
    ).toBe(true);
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

    const landed = new Promise<void>((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true });
    });
    await draw(false);
    await act(async () => {
      await landed;
    });
    await afterPopstate(() => history.back(), 'the platform back');

    expect(leaveThread).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('pops no history entry of a held viewer, so a Back later still has its entry to close it', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <Dialog open viewer closeHeld onClose={onClose} title="Move stage">
          <p>Saving</p>
        </Dialog>,
      );
    });
    const back = vi.spyOn(history, 'back');

    act(() => closeButton().click());
    pressEscape();
    act(() => overlay().click());

    expect(back).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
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

  it('gives the title slot the whole row, so a rich title can use its own edge', () => {
    // A title is not always a string — the task panel puts its whole header in
    // here and pushes the icon-only controls to the far edge with `ml-auto`.
    // A shrink-to-fit slot leaves that nothing to push into, and every control
    // stayed hugging the left with the card's width empty beside it: REPORTED
    // as "buttons still from left". jsdom computes no layout, so the class IS
    // the mechanism rather than a proxy for it.
    act(() => {
      root.render(
        <Dialog
          open
          onClose={vi.fn()}
          title={
            <div className="flex">
              <span>GEN-7</span>
              <button type="button" className="ml-auto">
                Open
              </button>
            </div>
          }>
          body
        </Dialog>,
      );
    });

    const slot = document.querySelector('[data-slot="dialog-title"]')!;
    // Even a centred dialog's backdrop covers the native title-bar strip.
    expect(
      document
        .querySelector('[role="dialog"]')
        ?.classList.contains('app-no-drag'),
    ).toBe(true);
    expect(slot.className).toContain('flex-1');
    expect(slot.querySelector('button')?.className).toContain('ml-auto');
  });

  it('pads its body unless flush, where the content draws its own edges', () => {
    const bodyOf = (): Element =>
      document.querySelector('[data-testid="content"]')!.parentElement!;
    act(() => {
      root.render(
        <Dialog open onClose={vi.fn()} title="Padded">
          <div data-testid="content" />
        </Dialog>,
      );
    });
    expect(bodyOf().className).toContain('px-[16px]');

    act(() => {
      root.render(
        <Dialog open flush onClose={vi.fn()} title="Flush">
          <div data-testid="content" />
        </Dialog>,
      );
    });
    // Still the scrolling body, only without the padding.
    expect(bodyOf().className).toContain('overflow-y-auto');
    expect(bodyOf().className).not.toContain('px-[16px]');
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

  it('gives the ✕ a 44px hit area and pads the header by the safe area', async () => {
    await renderViewer({ onClose: vi.fn() });

    expect(closeButton().className).toContain('size-[44px]');
    expect(closeButton().parentElement!.className).toContain(
      'env(safe-area-inset-top)',
    );
    expect(closeButton().parentElement!.className).toContain(
      'env(safe-area-inset-right)',
    );
    expect(overlay()!.className).toContain('h-dvh');
  });

  it('starts a full-screen header where the title bar’s content does, clear of the window buttons', async () => {
    await renderViewer({ onClose: vi.fn() });

    expect(closeButton().parentElement!.className).toContain(
      'var(--window-controls-inset,0px)',
    );
  });

  it('keeps a card and a viewer card below the title bar’s band, at both ends', async () => {
    await renderViewer({ onClose: vi.fn(), fullScreen: false });
    expect(overlay()!.className).toContain(
      'py-[max(16px,var(--window-controls-top,0px))]',
    );
  });

  it('keeps a card dialog’s ✕ and header as they were', async () => {
    await renderViewer({ onClose: vi.fn(), fullScreen: false });

    expect(closeButton().className).toContain('size-[28px]');
    expect(closeButton().parentElement!.className).toContain('min-h-[48px]');
    expect(overlay()!.className).not.toContain('h-dvh');
  });

  it('pushes one history entry while open', async () => {
    const push = vi.spyOn(history, 'pushState');
    await renderViewer({ onClose: vi.fn() });

    expect(push).toHaveBeenCalledTimes(1);
  });

  it('pushes none for a card dialog or one the user must answer', async () => {
    const push = vi.spyOn(history, 'pushState');
    await renderViewer({ onClose: vi.fn(), fullScreen: false });
    await act(async () => {
      root.render(<></>);
    });
    await renderViewer({ onClose: vi.fn(), dismissible: false });

    expect(push).not.toHaveBeenCalled();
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

  it('pops its entry when Escape closes it', async () => {
    const onClose = vi.fn();
    await renderViewer({ onClose });
    const back = vi.spyOn(history, 'back');

    await afterPopstate(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    }, 'Escape');

    expect(back).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pops its entry when a backdrop click closes it', async () => {
    const onClose = vi.fn();
    await renderViewer({ onClose });
    const back = vi.spyOn(history, 'back');

    await afterPopstate(() => overlay()!.click(), 'the backdrop');

    expect(back).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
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

  it('closes only a card dialog opened inside it on Back, then the full-screen one', async () => {
    const closeOuter = vi.fn();
    const closePicture = vi.fn();
    function PictureOverPage({
      picture,
    }: {
      picture: boolean;
    }): React.JSX.Element {
      return (
        <Dialog open fullScreen onClose={closeOuter} title="Page">
          <Dialog open={picture} onClose={closePicture} title="Picture">
            image
          </Dialog>
        </Dialog>
      );
    }
    await act(async () => {
      root.render(<PictureOverPage picture={false} />);
    });
    await act(async () => {
      root.render(<PictureOverPage picture />);
    });

    await afterPopstate(() => history.back(), 'the platform back');

    expect(closePicture).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it('gives a viewer card the same 44px ✕, safe area, Back and one pop as a full-screen dialog', async () => {
    const onClose = vi.fn();
    function Picture(): React.JSX.Element {
      const [open, setOpen] = React.useState(true);
      return (
        <Dialog
          open={open}
          viewer
          title="Screenshot"
          onClose={() => {
            onClose();
            setOpen(false);
          }}>
          image
        </Dialog>
      );
    }
    const push = vi.spyOn(history, 'pushState');
    await act(async () => {
      root.render(<Picture />);
    });

    expect(push).toHaveBeenCalledTimes(1);
    expect(closeButton().className).toContain('size-[44px]');
    expect(overlay()!.className).toContain('env(safe-area-inset-top)');
    expect(overlay()!.className).toContain(
      'pt-[max(1rem,env(safe-area-inset-top),var(--window-controls-top,0px))]',
    );
    expect(overlay()!.className).toContain('h-dvh');
    expect(overlay()!.querySelector('[tabindex="-1"]')!.className).toContain(
      'rounded-dialog',
    );

    const back = vi.spyOn(history, 'back');
    await afterPopstate(() => closeButton().click(), 'the ✕');

    expect(back).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(overlay()).toBeNull();
  });

  it('closes a viewer card on the platform’s Back', async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        <Dialog open viewer onClose={onClose} title="Screenshot">
          image
        </Dialog>,
      );
    });

    await afterPopstate(() => history.back(), 'the platform back');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes a card dialog on the ✕ at once, with no trip through history', async () => {
    const onClose = vi.fn();
    await renderViewer({ onClose, fullScreen: false });
    const back = vi.spyOn(history, 'back');

    act(() => closeButton().click());

    expect(back).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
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

  it('ends above the tab bar below sm while the keyboard is down, and does not stretch under it', () => {
    renderPhoneDialog({ fullScreen: true });

    expect(overlayOf().classList).toContain('max-sm:bottom-tab-bar');
    expect(overlayOf().classList).toContain('max-sm:h-auto');
    expect(overlayOf().classList).not.toContain(
      'max-sm:top-[var(--visible-viewport-top,0px)]',
    );
    expect(overlayOf().classList).not.toContain(
      'max-sm:h-[var(--visible-viewport-height,100%)]',
    );
    expect(overlayOf().hasAttribute('data-visible-viewport')).toBe(false);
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

        expect(overlayOf().classList).toContain(
          'max-sm:top-[var(--visible-viewport-top,0px)]',
        );
        expect(overlayOf().classList).toContain(
          'max-sm:h-[var(--visible-viewport-height,100%)]',
        );
        expect(overlayOf().classList).toContain('inset-0');
        expect(overlayOf().hasAttribute('data-visible-viewport')).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('dims the tab bar under it with its scrim, which a press goes through', () => {
    renderPhoneDialog({ fullScreen: true });
    const scrim = overlayOf().querySelector<HTMLElement>(
      '[data-slot="tab-bar-scrim"]',
    )!;

    expect(scrim.getAttribute('aria-hidden')).toBe('true');
    expect(scrim.className.split(' ')).toEqual(
      expect.arrayContaining([
        'top-full',
        'h-tab-bar',
        'bg-overlay',
        'pointer-events-none',
        'sm:hidden',
      ]),
    );
  });

  it('draws no tab bar scrim over a screen it already covers whole', () => {
    renderPhoneDialog({ fullScreen: true, dismissible: false });

    expect(overlayOf().querySelector('[data-slot="tab-bar-scrim"]')).toBeNull();
  });

  it('keeps a non-dismissible dialog covering the whole screen', () => {
    renderPhoneDialog({ fullScreen: true, dismissible: false });

    expect(overlayOf().classList).not.toContain('max-sm:bottom-tab-bar');
    expect(overlayOf().classList).toContain('h-dvh');
  });

  it('limits the overlay only below sm: the plain class list is the desktop one', () => {
    renderPhoneDialog();

    expect(overlayOf().className.split(' ')).not.toContain('bottom-tab-bar');
    expect(overlayOf().className.split(' ')).toContain('inset-0');
  });

  it('closes a dismissible dialog when a tab is pressed', () => {
    const onClose = vi.fn();
    renderPhoneDialog({ onClose });

    act(() => {
      closeOverlays();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves a non-dismissible dialog open when a tab is pressed', () => {
    const onClose = vi.fn();
    renderPhoneDialog({ onClose, dismissible: false });

    act(() => {
      closeOverlays();
    });

    expect(onClose).not.toHaveBeenCalled();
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
  const focusedLabel = (): string | null =>
    document.activeElement?.getAttribute('aria-label') ??
    document.activeElement?.textContent ??
    null;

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

  it('focuses the first field on a touch screen whose hardware keyboard was used', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const stop = watchHardwareKeyboard();
    try {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'n', bubbles: true }),
      );
      renderForm();
      expect(focusedLabel()).toBe('Name');
    } finally {
      stop();
      vi.unstubAllGlobals();
    }
  });

  it('still focuses the first field under a mouse and keyboard', () => {
    renderForm();
    expect(focusedLabel()).toBe('Name');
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

    expect(overlaysHoldInput()).toBe(false);
    typeInto(field('Name'), 'Morning check');

    expect(overlaysHoldInput()).toBe(true);
  });

  it('does not count a search box as typed input', () => {
    renderForm();

    typeInto(field('Search'), 'dev');

    expect(overlaysHoldInput()).toBe(false);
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

    expect(overlaysHoldInput()).toBe(false);
  });
});

describe('Dialog — a lost daemon', () => {
  it("shows the connection line under a full-screen dialog's header, with its Retry, and none in a card", () => {
    const onRetry = vi.fn();
    const covered = {
      connection: {
        reason: 'connect ECONNREFUSED 127.0.0.1:47625',
        retrying: false,
        onRetry,
      },
      wrap: false,
    };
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
    shareCoveredConnection(covered);
    try {
      act(() => {
        root.render(dialog(true));
      });
      const strip = document.querySelector<HTMLElement>(
        '[role="dialog"] [data-slot="alert-strip"]',
      );
      expect(strip?.textContent).toContain(
        'Not connected to the local engine.',
      );
      const retry = [...strip!.querySelectorAll('button')].find(
        (button) => button.textContent === 'Retry',
      );
      act(() => {
        retry!.click();
      });
      expect(onRetry).toHaveBeenCalledTimes(1);

      act(() => {
        shareCoveredConnection(null);
      });
      expect(
        document.querySelector('[role="dialog"] [data-slot="alert-strip"]'),
      ).toBeNull();

      act(() => {
        shareCoveredConnection(covered);
      });
      act(() => {
        root.render(dialog(false));
      });
      expect(
        document.querySelector('[role="dialog"] [data-slot="alert-strip"]'),
      ).toBeNull();
    } finally {
      shareCoveredConnection(null);
    }
  });
});

describe('Dialog — focus once the lost daemon is back', () => {
  const lost = {
    connection: {
      reason: 'connect ECONNREFUSED 127.0.0.1:47625',
      retrying: false,
      onRetry: () => undefined,
    },
    wrap: false,
  };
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
        shareCoveredConnection(lost);
      });
      act(() => {
        retryButton().focus();
      });

      act(() => {
        shareCoveredConnection(null);
      });

      expect(document.activeElement).toBe(file);
    } finally {
      shareCoveredConnection(null);
    }
  });

  it('keeps focus inside the dialog when nothing held it as the line came', () => {
    try {
      act(() => {
        root.render(review);
      });
      act(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      });
      act(() => {
        shareCoveredConnection(lost);
      });
      act(() => {
        retryButton().focus();
      });

      act(() => {
        shareCoveredConnection(null);
      });

      const dialog = document.querySelector('[role="dialog"]')!;
      expect(document.activeElement).not.toBe(document.body);
      expect(dialog.contains(document.activeElement)).toBe(true);
    } finally {
      shareCoveredConnection(null);
    }
  });
});

describe('Dialog — its name', () => {
  it('is named by its title, or by its label when the title holds controls', () => {
    act(() => {
      root.render(
        <Dialog open onClose={() => {}} fullScreen title="New schedule">
          <p>Form</p>
        </Dialog>,
      );
    });
    const named = document.querySelector('[role="dialog"]')!;
    expect(
      document.getElementById(named.getAttribute('aria-labelledby')!)
        ?.textContent,
    ).toBe('New schedule');

    act(() => {
      root.render(
        <Dialog
          open
          onClose={() => {}}
          fullScreen
          label="Review changes"
          title={
            <span>
              Review changes <button type="button">Refresh</button>
            </span>
          }>
          <p>Files</p>
        </Dialog>,
      );
    });
    const labelled = document.querySelector('[role="dialog"]')!;
    expect(labelled.getAttribute('aria-label')).toBe('Review changes');
    expect(labelled.hasAttribute('aria-labelledby')).toBe(false);
  });
});
