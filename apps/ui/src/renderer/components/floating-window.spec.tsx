// @vitest-environment jsdom
import { act, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { aCoveredStrip, aLowDiskAlert } from '../__fixtures__/covered-strip';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { shareCoveredStrip } from './alert-strip';
import {
  clampWindow,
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

describe('window geometry', () => {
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

  it('gives the keyboard the tab bar’s room on a phone as the window shrinks, not at the focus', () => {
    const viewport = Object.assign(new EventTarget(), {
      height: 844,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(844);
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
      const HELD =
        'h-[min(var(--visible-viewport-height,100%),calc(100%-max(0px,var(--tab-bar-height)-var(--keyboard-taken))))]';
      const resize = (height: number): void => {
        windowHeight.mockReturnValue(height);
        act(() => {
          viewport.height = height;
          viewport.dispatchEvent(new Event('resize'));
        });
      };
      expect(bounds.classList).toContain(HELD);
      expect(bounds.classList).toContain(
        'top-[var(--visible-viewport-top,0px)]',
      );
      expect(bounds.getAttribute('data-visible-viewport')).toBe('page');
      expect(bounds.style.getPropertyValue('--keyboard-taken')).toBe('0px');

      resize(824);
      expect(bounds.style.getPropertyValue('--keyboard-taken')).toBe('20px');
      expect(windowOf(el).className).not.toContain(
        'pb-[env(safe-area-inset-bottom)]',
      );

      resize(500);
      expect(bounds.style.getPropertyValue('--keyboard-taken')).toBe('344px');
      expect(windowOf(el).className).toContain(
        'pb-[env(safe-area-inset-bottom)]',
      );
    } finally {
      windowHeight.mockRestore();
      vi.unstubAllGlobals();
    }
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

describe('FloatingWindow — a lost daemon', () => {
  it('shows the connection line in the phone layer, which covers the strip, and not in a window on a desktop', () => {
    const onRetry = vi.fn();
    const covered = aCoveredStrip({
      connection: {
        reason: 'connect ECONNREFUSED 127.0.0.1:47625',
        retrying: false,
        onRetry,
      },
    });
    const window = (phone: boolean): React.ReactElement => (
      <>
        <FloatingWindow
          label="Manager"
          title="Manager"
          open
          phone={phone}
          initialRect={() => ({ x: 500, y: 200, width: 400, height: 400 })}
          onClose={() => undefined}>
          <span>chat</span>
        </FloatingWindow>
      </>
    );
    shareCoveredStrip(covered);
    try {
      const onPhone = render(window(true));
      expect(
        onPhone.querySelector('section [data-slot="alert-strip"]')?.textContent,
      ).toContain('Not connected to the local engine.');

      const onDesktop = render(window(false));
      expect(onDesktop.querySelector('[data-slot="alert-strip"]')).toBeNull();
    } finally {
      shareCoveredStrip(null);
    }
  });

  it('shows a disk warning in the phone layer too, with its Dismiss and no way off the layer', () => {
    const onDismiss = vi.fn();
    shareCoveredStrip(aCoveredStrip({ alerts: [aLowDiskAlert()], onDismiss }));
    try {
      const el = render(
        <FloatingWindow
          label="Manager"
          title="Manager"
          open
          phone
          onClose={() => undefined}>
          <span>chat</span>
        </FloatingWindow>,
      );
      const strip = el.querySelector('section [data-slot="alert-strip"]')!;

      expect(strip.textContent).toBe(
        'Only 1.5 GB free on the disk (warning below 10 GB).',
      );
      expect(strip.hasAttribute('role')).toBe(false);
      act(() => {
        strip
          .querySelector<HTMLButtonElement>('[aria-label="Dismiss alert"]')!
          .click();
      });
      expect(onDismiss).toHaveBeenCalledWith('disk-1');
    } finally {
      shareCoveredStrip(null);
    }
  });
});
