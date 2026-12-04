// @vitest-environment jsdom
import { act, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import {
  clampWindow,
  cornerWindow,
  FloatingWindow,
  resizeWindow,
  WINDOW_MIN_SIZE,
} from './floating-window';
import { pushEscapeLayer } from './ui/escape-layers';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const BOUNDS = { width: 1000, height: 700 };

function Resettable(): React.JSX.Element {
  const [seq, setSeq] = useState(0);
  return (
    <>
      <button
        type="button"
        data-slot="bump"
        onClick={() => setSeq((now) => now + 1)}
      />
      <FloatingWindow
        label="Thread"
        title="Thread"
        open
        initialRect={() => ({ x: 500, y: 200, width: 400, height: 400 })}
        onClose={() => undefined}
        resetSignal={seq}>
        <span>chat</span>
      </FloatingWindow>
    </>
  );
}

function FocusBumped(): React.JSX.Element {
  const [seq, setSeq] = useState(0);
  const [open, setOpen] = useState(true);
  return (
    <>
      <button
        type="button"
        data-slot="bump-focus"
        onClick={() => setSeq((now) => now + 1)}
      />
      <button
        type="button"
        data-slot="toggle-open"
        onClick={() => setOpen((now) => !now)}
      />
      <FloatingWindow
        label="Thread"
        title="Thread"
        open={open}
        initialRect={() => ({ x: 500, y: 200, width: 400, height: 400 })}
        onClose={() => undefined}
        focusSignal={seq}>
        <span>chat</span>
      </FloatingWindow>
    </>
  );
}

describe('window geometry', () => {
  it('opens in the bottom-right corner of its bounds', () => {
    expect(cornerWindow(BOUNDS, { width: 400, height: 500 })).toEqual({
      x: 584,
      y: 184,
      width: 400,
      height: 500,
    });
  });

  it('keeps a window inside its bounds and never smaller than the least a window may be', () => {
    expect(
      clampWindow({ x: 900, y: -40, width: 200, height: 100 }, BOUNDS),
    ).toEqual({
      x: 1000 - WINDOW_MIN_SIZE.width,
      y: 0,
      width: WINDOW_MIN_SIZE.width,
      height: WINDOW_MIN_SIZE.height,
    });
  });

  it('resizes from the left edge keeping the right edge put, and from a corner on both sides', () => {
    const origin = { x: 500, y: 200, width: 400, height: 400 };
    expect(resizeWindow(origin, 'w', { dx: -100, dy: 50 }, BOUNDS)).toEqual({
      x: 400,
      y: 200,
      width: 500,
      height: 400,
    });
    expect(resizeWindow(origin, 'se', { dx: 50, dy: 60 }, BOUNDS)).toEqual({
      x: 500,
      y: 200,
      width: 450,
      height: 460,
    });
    expect(resizeWindow(origin, 'e', { dx: 5000, dy: 0 }, BOUNDS).width).toBe(
      500,
    );
  });
});

const render = mountIntoDocument();

describe('FloatingWindow', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(
      BOUNDS.width,
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
      BOUNDS.height,
    );
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function draw(
    over: Partial<React.ComponentProps<typeof FloatingWindow>> = {},
  ): HTMLElement {
    return render(
      <FloatingWindow
        label="Manager chat"
        title="Manager"
        open
        initialRect={() => ({ x: 500, y: 200, width: 400, height: 400 })}
        onClose={() => undefined}
        {...over}>
        <span data-slot="window-content">chat</span>
      </FloatingWindow>,
    );
  }

  const windowOf = (el: HTMLElement): HTMLElement =>
    el.querySelector<HTMLElement>('[data-slot="floating-window"]')!;

  const press = (
    target: Element,
    type: string,
    x: number,
    y: number,
    buttons = type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
  ): void => {
    act(() => {
      target.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons,
          clientX: x,
          clientY: y,
        }),
      );
    });
  };
  const lostCapture = (target: Element): void => {
    act(() => {
      target.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));
    });
  };

  it('moves by its head and stays inside the page', () => {
    const el = draw();
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 40, 160);
    press(head, 'pointerup', 40, 160);
    expect(windowOf(el).style.left).toBe('440px');
    expect(windowOf(el).style.top).toBe('260px');

    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 2000, 2000);
    press(head, 'pointerup', 2000, 2000);
    expect(windowOf(el).style.left).toBe('600px');
    expect(windowOf(el).style.top).toBe('300px');
  });

  it('ends a head move on a move with no button held, leaving the window where it was last followed', () => {
    const el = draw();
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 40, 160);
    press(head, 'pointermove', 2000, 2000, 0);

    expect(windowOf(el).style.left).toBe('440px');
    expect(windowOf(el).style.top).toBe('260px');
    expect(windowOf(el).className).not.toContain('will-change-transform');
    press(head, 'pointermove', 600, 600);
    expect(windowOf(el).style.left).toBe('440px');
    expect(windowOf(el).style.top).toBe('260px');
  });

  it('ends a head move when the window loses focus, leaving the window where it was last followed', () => {
    const el = draw();
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 40, 160);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    press(head, 'pointermove', 2000, 2000);

    expect(windowOf(el).style.left).toBe('440px');
    expect(windowOf(el).style.top).toBe('260px');
  });

  it('ends an edge resize when its pointer capture is lost, keeping the size last followed', () => {
    const el = draw();
    const left = el.querySelector(
      '[data-slot="floating-window-resize"][data-edge="w"]',
    )!;
    press(left, 'pointerdown', 500, 300);
    press(left, 'pointermove', 400, 300);
    lostCapture(left);
    press(left, 'pointermove', 300, 300);

    expect(windowOf(el).style.left).toBe('400px');
    expect(windowOf(el).style.width).toBe('500px');
  });

  it('starts a new press from the place last committed after a lost release', () => {
    const el = draw();
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 40, 160);
    press(head, 'pointermove', 2000, 2000, 0);

    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 100, 120);
    press(head, 'pointerup', 100, 120);

    expect(windowOf(el).style.left).toBe('440px');
    expect(windowOf(el).style.top).toBe('280px');
  });

  it('draws on a layer of its own while its head is held, and in the page again once let go', () => {
    const el = draw();
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    expect(windowOf(el).className).not.toContain('will-change-transform');

    press(head, 'pointerdown', 100, 100);
    expect(windowOf(el).className).toContain('will-change-transform');
    press(head, 'pointermove', 40, 160);
    expect(windowOf(el).className).toContain('will-change-transform');

    press(head, 'pointerup', 40, 160);
    expect(windowOf(el).className).not.toContain('will-change-transform');

    press(head, 'pointerdown', 100, 100);
    press(head, 'pointercancel', 100, 100);
    expect(windowOf(el).className).not.toContain('will-change-transform');
  });

  it('stays in the page while an edge resizes it', () => {
    const el = draw();
    const left = el.querySelector(
      '[data-slot="floating-window-resize"][data-edge="w"]',
    )!;

    press(left, 'pointerdown', 500, 300);
    press(left, 'pointermove', 400, 300);

    expect(windowOf(el).className).not.toContain('will-change-transform');
    press(left, 'pointerup', 400, 300);
  });

  it('resizes from an edge', () => {
    const el = draw();
    const left = el.querySelector(
      '[data-slot="floating-window-resize"][data-edge="w"]',
    )!;
    press(left, 'pointerdown', 500, 300);
    press(left, 'pointermove', 400, 300);
    press(left, 'pointerup', 400, 300);
    expect(windowOf(el).style.left).toBe('400px');
    expect(windowOf(el).style.width).toBe('500px');
  });

  it('maximises to fill the page and restores to where it stood', () => {
    const el = draw();
    const maximise = (): void =>
      act(() =>
        el
          .querySelector<HTMLButtonElement>(
            '[data-slot="floating-window-maximise"]',
          )!
          .click(),
      );
    maximise();
    expect(windowOf(el).dataset.state).toBe('maximised');
    expect(windowOf(el).style.width).toBe('1000px');
    expect(windowOf(el).style.height).toBe('700px');
    expect(
      el.querySelectorAll('[data-slot="floating-window-resize"]'),
    ).toHaveLength(0);

    maximise();
    expect(windowOf(el).style.left).toBe('500px');
    expect(windowOf(el).style.width).toBe('400px');
  });

  it('draws its titleAside after the title, ahead of the maximise and close controls', () => {
    const el = draw({ titleAside: <span data-slot="head-aside">Idle</span> });

    const head = el.querySelector<HTMLElement>(
      '[data-slot="floating-window-head"]',
    )!;
    const aside = head.querySelector('[data-slot="head-aside"]')!;
    const maximise = head.querySelector(
      '[data-slot="floating-window-maximise"]',
    )!;
    expect(head.textContent.indexOf('Manager')).toBeLessThan(
      head.textContent.indexOf('Idle'),
    );
    expect(
      aside.compareDocumentPosition(maximise) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('has no minimise control in any state, and its window is only ever open or maximised', () => {
    const el = draw();
    const headButton = (control: string): HTMLButtonElement =>
      el.querySelector<HTMLButtonElement>(
        `[data-slot="floating-window-${control}"]`,
      )!;
    const pressHead = (control: string): void =>
      act(() => headButton(control).click());
    const noMinimise = (): void => {
      expect(
        el.querySelector('[data-slot="floating-window-minimise"]'),
      ).toBeNull();
    };

    expect(windowOf(el).dataset.state).toBe('open');
    noMinimise();

    pressHead('maximise');
    expect(windowOf(el).dataset.state).toBe('maximised');
    noMinimise();

    pressHead('maximise');
    expect(windowOf(el).dataset.state).toBe('open');
    noMinimise();

    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    act(() => {
      head.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(windowOf(el).dataset.state).toBe('maximised');
    act(() => {
      head.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(windowOf(el).dataset.state).toBe('open');
    noMinimise();
  });

  it('gives the maximise and close controls a 44px target on a touch pointer', () => {
    const el = draw();
    for (const control of ['maximise', 'close']) {
      expect(
        el.querySelector(`[data-slot="floating-window-${control}"]`)!.className,
      ).toContain('pointer-coarse:size-[44px]');
    }
  });

  it('gives each head control its own icon, name and title in every state', () => {
    const el = draw();
    const head = (): { icon: string; label: string; title: string }[] =>
      ['maximise', 'close'].map((control) => {
        const button = el.querySelector<HTMLButtonElement>(
          `[data-slot="floating-window-${control}"]`,
        )!;
        return {
          icon: button.querySelector('svg')!.getAttribute('class')!,
          label: button.getAttribute('aria-label')!,
          title: button.title,
        };
      });
    const distinct = (
      controls: { icon: string; label: string; title: string }[],
    ): void => {
      for (const key of ['icon', 'label', 'title'] as const) {
        expect(new Set(controls.map((control) => control[key])).size).toBe(2);
      }
    };
    const pressHead = (control: string): void =>
      act(() =>
        el
          .querySelector<HTMLButtonElement>(
            `[data-slot="floating-window-${control}"]`,
          )!
          .click(),
      );

    distinct(head());
    expect(head()[0]).toMatchObject({
      label: 'Maximise Manager chat',
      title: 'Maximise',
      icon: expect.stringContaining('lucide-maximize'),
    });

    pressHead('maximise');
    expect(windowOf(el).dataset.state).toBe('maximised');
    distinct(head());
    expect(head()[0]).toMatchObject({
      label: 'Restore Manager chat',
      title: 'Restore',
      icon: expect.stringContaining('lucide-minimize'),
    });
  });

  it('closes from its head', () => {
    const onClose = vi.fn();
    const el = draw({ onClose });
    act(() =>
      el
        .querySelector<HTMLButtonElement>(
          '[data-slot="floating-window-close"]',
        )!
        .click(),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape pressed inside it', () => {
    const onClose = vi.fn();
    const el = draw({ onClose });
    act(() => {
      el.querySelector('[data-slot="window-content"]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hands Escape to onEscape when one is given, leaving onClose to its Close control', () => {
    const onClose = vi.fn();
    const onEscape = vi.fn();
    const el = draw({ onClose, onEscape });
    act(() => {
      el.querySelector('[data-slot="window-content"]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    act(() =>
      el
        .querySelector<HTMLButtonElement>(
          '[data-slot="floating-window-close"]',
        )!
        .click(),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('takes the keyboard when it first shows with a focus signal, and again each time the signal changes', () => {
    const el = render(<FocusBumped />);
    const bump = el.querySelector<HTMLButtonElement>(
      '[data-slot="bump-focus"]',
    )!;
    expect(document.activeElement).toBe(windowOf(el));

    act(() => {
      bump.focus();
    });
    act(() => {
      bump.click();
    });
    expect(document.activeElement).toBe(windowOf(el));
  });

  it('takes no keyboard when it shows again with the signal it already took', () => {
    const el = render(<FocusBumped />);
    const toggle = el.querySelector<HTMLButtonElement>(
      '[data-slot="toggle-open"]',
    )!;
    act(() => {
      toggle.focus();
    });
    act(() => {
      toggle.click();
    });
    act(() => {
      toggle.click();
    });
    expect(document.activeElement).toBe(toggle);
  });

  it('takes no keyboard while closed, and is no focus stop without a focus signal', () => {
    const closed = draw({ open: false, focusSignal: 0 });
    expect(document.activeElement).not.toBe(windowOf(closed));
    expect(windowOf(draw()).hasAttribute('tabindex')).toBe(false);
  });

  it('leaves an Escape that an element inside it already took', () => {
    const onClose = vi.fn();
    const el = render(
      <FloatingWindow
        label="Manager chat"
        title="Manager"
        open
        onClose={onClose}>
        <input
          data-slot="composer"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
            }
          }}
        />
      </FloatingWindow>,
    );
    act(() => {
      el.querySelector('[data-slot="composer"]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves an Escape pressed in a dialog or menu it portals out of its DOM', () => {
    const onClose = vi.fn();
    render(
      <FloatingWindow
        label="Manager chat"
        title="Manager"
        open
        onClose={onClose}>
        {createPortal(
          <button type="button" data-slot="portalled">
            menu
          </button>,
          document.body,
        )}
      </FloatingWindow>,
    );
    act(() => {
      document
        .querySelector('[data-slot="portalled"]')!
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves an Escape to an open overlay, and closes on Escape again once none is open', () => {
    const onClose = vi.fn();
    const el = draw({ onClose });
    const escape = (): void => {
      act(() => {
        el.querySelector('[data-slot="window-content"]')!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
      });
    };

    const release = pushEscapeLayer({ close: () => undefined });
    try {
      escape();
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      release();
    }

    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays mounted and hidden while closed, so what it holds keeps its state', () => {
    const el = draw({ open: false });
    expect(
      el.querySelector<HTMLElement>('[data-slot="floating-window-bounds"]')!
        .hidden,
    ).toBe(true);
    expect(el.querySelector('[data-slot="window-content"]')).not.toBeNull();
  });

  it('stays inside its page on a desktop', () => {
    const bounds = draw().querySelector<HTMLElement>(
      '[data-slot="floating-window-bounds"]',
    )!;
    expect(bounds.classList).toContain('absolute');
    expect(bounds.classList).not.toContain('fixed');
  });

  it('covers the screen down to the tab bar on a phone, over the app header, with no way to move, resize, minimise or maximise it', () => {
    const el = draw({ phone: true });
    const bounds = el.querySelector<HTMLElement>(
      '[data-slot="floating-window-bounds"]',
    )!;
    expect(bounds.classList).toContain('fixed');
    expect(bounds.classList).toContain('top-0');
    expect(bounds.classList).toContain('inset-x-0');
    expect(bounds.classList).toContain('bottom-tab-bar');
    expect(bounds.classList).not.toContain('bottom-0');
    expect(bounds.classList).toContain('z-50');
    expect(windowOf(el).dataset.phone).toBe('true');
    expect(windowOf(el).className).toContain('inset-0');
    expect(windowOf(el).className).not.toContain(
      'pb-[env(safe-area-inset-bottom)]',
    );
    expect(
      el.querySelector('[data-slot="floating-window-close"]'),
    ).not.toBeNull();
    expect(
      el.querySelectorAll('[data-slot="floating-window-resize"]'),
    ).toHaveLength(0);
    expect(
      el.querySelector('[data-slot="floating-window-minimise"]'),
    ).toBeNull();
    expect(
      el.querySelector('[data-slot="floating-window-maximise"]'),
    ).toBeNull();
  });

  it('reaches the bottom edge on a phone while the keyboard has put the tab bar aside', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      const el = render(
        <FloatingWindow
          label="Manager chat"
          title="Manager"
          open
          phone
          onClose={() => undefined}>
          <textarea data-slot="composer" />
        </FloatingWindow>,
      );
      const bounds = el.querySelector<HTMLElement>(
        '[data-slot="floating-window-bounds"]',
      )!;
      expect(bounds.classList).toContain('bottom-tab-bar');

      act(() => {
        el.querySelector<HTMLTextAreaElement>(
          '[data-slot="composer"]',
        )!.focus();
      });
      expect(bounds.classList).toContain('bottom-0');
      expect(bounds.classList).not.toContain('bottom-tab-bar');
      expect(windowOf(el).className).toContain(
        'pb-[env(safe-area-inset-bottom)]',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('takes its head height from headHeight, and the default head height when none is given', () => {
    const head = draw({ headHeight: 66 }).querySelector<HTMLElement>(
      '[data-slot="floating-window-head"]',
    )!;
    expect(head.style.height).toBe('66px');
    expect(
      draw().querySelector<HTMLElement>('[data-slot="floating-window-head"]')!
        .style.height,
    ).toBe('44px');
  });

  it('stacks at the zIndex it is given, and at the default layer when none is given', () => {
    const el = draw({ zIndex: 36 });
    expect(
      el.querySelector<HTMLElement>('[data-slot="floating-window-bounds"]')!
        .style.zIndex,
    ).toBe('36');
    expect(
      draw().querySelector<HTMLElement>('[data-slot="floating-window-bounds"]')!
        .style.zIndex,
    ).toBe('');
  });

  it('reports a press inside it to onActivate', () => {
    const onActivate = vi.fn();
    const el = draw({ onActivate });
    act(() => {
      el.querySelector('[data-slot="window-content"]')!.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true }),
      );
    });
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('reports the rect a move leaves the window at, and nothing for a press that does not move it', () => {
    const onPlaced = vi.fn();
    const el = draw({ onPlaced });
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 40, 160);
    press(head, 'pointerup', 40, 160);
    expect(onPlaced).toHaveBeenCalledWith({
      x: 440,
      y: 260,
      width: 400,
      height: 400,
    });
    expect(onPlaced).toHaveBeenCalledTimes(1);

    press(head, 'pointerdown', 100, 100);
    press(head, 'pointerup', 100, 100);
    expect(onPlaced).toHaveBeenCalledTimes(1);
  });

  it('goes back to its initial rect when its reset signal changes, forgetting where the user left it', () => {
    const el = render(<Resettable />);
    const head = el.querySelector('[data-slot="floating-window-head"]')!;
    press(head, 'pointerdown', 100, 100);
    press(head, 'pointermove', 40, 160);
    press(head, 'pointerup', 40, 160);
    expect(windowOf(el).style.left).toBe('440px');

    act(() => {
      el.querySelector<HTMLButtonElement>('[data-slot="bump"]')!.click();
    });
    expect(windowOf(el).style.left).toBe('500px');
    expect(windowOf(el).style.top).toBe('200px');
  });
});
