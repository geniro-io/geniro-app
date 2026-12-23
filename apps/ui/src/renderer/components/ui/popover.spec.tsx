// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import { stubFocusVisible } from '../../__tests__/stub-focus-visible';
import { stubTopLayer } from '../../__tests__/stub-top-layer';
import { Dialog } from './dialog';
import { Popover, POPOVER_PANEL_SELECTOR } from './popover';

/**
 * The `anchor` contract, and only that.
 *
 * The default `ancestor` mode is absolute placement inside the nearest
 * positioned ancestor — which is CUT when that ancestor scrolls, and no CSS
 * restores it: `overflow-x: visible` cannot coexist with `overflow-y: auto`.
 * `viewport` mode exists to escape that, and these pin the two things a reader
 * would otherwise have to infer from a screenshot.
 */

const roots: Root[] = [];

function render(node: React.ReactNode): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => {
    root.render(node);
  });
  return container;
}

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });
  document.body.replaceChildren();
});

/**
 * Stub the PANEL's own box, which jsdom reports as zero like everything else.
 *
 * On the prototype rather than the node: the panel is created inside
 * `Popover`, so a test has no handle on it before the placement effect reads
 * it. The trigger keeps its own-property stub, which wins over this.
 */
function stubPanelBox(size: { height: number; width: number }): () => void {
  const real = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    if (this.getAttribute?.('role') === 'dialog') {
      return {
        top: 0,
        left: 0,
        bottom: size.height,
        right: size.width,
        ...size,
      } as DOMRect;
    }
    return real.call(this);
  };
  return () => {
    Element.prototype.getBoundingClientRect = real;
  };
}

const panelOf = (container: HTMLElement): HTMLElement | null =>
  container.querySelector('[role="dialog"]');

/** A trigger whose rect the panel is meant to be measured against. */
function Harness({
  anchor,
  rect,
  side = 'bottom',
  body = 'body',
}: {
  anchor?: 'ancestor' | 'viewport';
  rect?: Partial<DOMRect>;
  side?: 'top' | 'bottom';
  body?: React.ReactNode;
}): React.JSX.Element {
  const ref = { current: null as HTMLButtonElement | null };
  const setRef = (node: HTMLButtonElement | null): void => {
    ref.current = node;
    if (node && rect) {
      // jsdom lays nothing out, so every rect is zero — the panel's placement
      // is a function of THIS rect, and stubbing it is what makes the arithmetic
      // observable at all.
      node.getBoundingClientRect = () =>
        ({ top: 0, left: 0, bottom: 0, right: 0, ...rect }) as DOMRect;
    }
  };
  return (
    <span className="relative">
      <button ref={setRef} type="button">
        trigger
      </button>
      <Popover
        open
        onClose={vi.fn()}
        triggerRef={ref}
        side={side}
        align="end"
        anchor={anchor}
        label="panel">
        {body}
      </Popover>
    </span>
  );
}

describe('Popover — anchor="viewport"', () => {
  it('FLIPS above the trigger when the panel would run off the bottom', () => {
    // REPORTED as "этот поповер иногда заезжает за пределы окна видимого",
    // against a group's options opened on the last row of the sidebar: the
    // panel is `fixed` precisely so no ancestor can clip it, which also means
    // no ancestor can stop it. jsdom lays nothing out, so the panel's own
    // height is stubbed — it is the measurement the decision is made from, and
    // without it there is nothing to decide.
    const restore = stubPanelBox({ height: 300, width: 260 });
    try {
      // jsdom's window is 768 tall: a trigger ending at 700 leaves 62px below
      // and 700 above, so a 300px panel fits only upward.
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 680, bottom: 700, right: 900 }}
          />,
        ),
      );

      expect(panel?.style.bottom).toBe('94px'); // 768 − 680 + the 6px gap
      expect(panel?.style.top).toBe('');
    } finally {
      restore();
    }
  });

  it.each([
    { where: 'above', rect: { top: -138, bottom: -108 }, top: '8px' },
    { where: 'below', rect: { top: 900, bottom: 930 }, bottom: '8px' },
  ])(
    'stays whole at the window’s edge while its trigger is out of the window $where it',
    ({ rect, top = '', bottom = '' }) => {
      const restore = stubPanelBox({ height: 547, width: 260 });
      try {
        const panel = panelOf(
          render(<Harness anchor="viewport" rect={{ right: 900, ...rect }} />),
        );

        expect(panel?.style.top).toBe(top);
        expect(panel?.style.bottom).toBe(bottom);
        expect(panel?.style.maxHeight).toBe(`${window.innerHeight - 16}px`);
      } finally {
        restore();
      }
    },
  );

  it('follows its trigger on a scroll outside the panel, not one inside it', () => {
    const rect = { top: 80, bottom: 100, right: 900 };
    const panel = panelOf(render(<Harness anchor="viewport" rect={rect} />))!;

    rect.bottom = 200;
    act(() => {
      panel.dispatchEvent(new Event('scroll'));
    });
    expect(panel.style.top).toBe('106px');

    act(() => {
      document.body.dispatchEvent(new Event('scroll'));
    });
    expect(panel.style.top).toBe('206px');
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
      const rect = { top: 80, bottom: 100, right: 900 };
      const panel = panelOf(render(<Harness anchor="viewport" rect={rect} />))!;

      rect.bottom = 200;
      rect.top = 180;
      act(() => {
        for (const callback of notify) {
          callback();
        }
      });

      expect(panel.style.top).toBe('206px');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('flips a panel up when its room below stops at the phone tab bar', () => {
    const bar = document.createElement('nav');
    bar.setAttribute('data-slot', 'bottom-tab-bar');
    bar.getBoundingClientRect = () =>
      ({ top: 700, bottom: 748, left: 0, right: 390, height: 48 }) as DOMRect;
    const restore = stubPanelBox({ height: 300, width: 260 });
    try {
      const rect = { top: 400, bottom: 440, right: 300 };
      const clear = panelOf(render(<Harness anchor="viewport" rect={rect} />));
      expect(clear?.style.top).toBe('446px');

      document.body.appendChild(bar);
      const placed = panelOf(render(<Harness anchor="viewport" rect={rect} />));

      expect(placed?.style.bottom).toBe(`${window.innerHeight - 400 + 6}px`);
      expect(placed?.style.top).toBe('');
    } finally {
      bar.remove();
      restore();
    }
  });
});

describe('Popover — anchor="viewport" on a phone-width window', () => {
  const realWidth = window.innerWidth;
  const setWidth = (width: number): void => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    });
  };

  beforeEach(() => {
    window.matchMedia = vi.fn((query: string) => {
      const max = /max-width: (\d+)px/.exec(query);
      return {
        matches: max !== null && window.innerWidth <= Number(max[1]),
      } as MediaQueryList;
    });
  });

  afterEach(() => {
    setWidth(realWidth);
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it.each([375, 390, 430, 620])(
    'spans a %ipx window between equal 12px margins, whatever width the caller asked for',
    (width) => {
      setWidth(width);
      const restore = stubPanelBox({ height: 200, width: 390 });
      try {
        const panel = panelOf(
          render(
            <Harness
              anchor="viewport"
              rect={{ bottom: 140, right: width - 10 }}
            />,
          ),
        );

        expect(panel?.style.left).toBe('12px');
        expect(panel?.style.right).toBe('12px');
        expect(panel?.style.width).toBe('auto');
        expect(panel?.style.maxWidth).toBe('none');
        expect(panel?.style.top).toBe('146px');
      } finally {
        restore();
      }
    },
  );

  it('still opens on its side of the trigger and flips when that side is short', () => {
    setWidth(390);
    const restore = stubPanelBox({ height: 300, width: 390 });
    try {
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 680, bottom: 700, right: 380 }}
          />,
        ),
      );

      expect(panel?.style.bottom).toBe('94px');
      expect(panel?.style.top).toBe('');
      expect(panel?.style.left).toBe('12px');
    } finally {
      restore();
    }
  });

  describe('while a field in it is typed in', () => {
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 0,
      pageTop: 0,
      height: 0,
    });

    beforeEach(() => {
      setWidth(390);
      vi.stubGlobal('visualViewport', viewport);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    /** A keyboard that leaves `seen` px of the window, `pan` px down; `scrolled` as iOS reports that pan. */
    function keyboard(seen: number, pan: number, scrolled: boolean): void {
      vi.stubGlobal('scrollY', scrolled ? pan : 0);
      Object.assign(viewport, { height: seen, offsetTop: pan, pageTop: pan });
      act(() => {
        viewport.dispatchEvent(new Event('resize'));
      });
    }

    function typedPanel(rect: Partial<DOMRect>, height: number): HTMLElement {
      onTestFinished(stubPanelBox({ height, width: 390 }));
      const panel = panelOf(
        render(<Harness anchor="viewport" rect={rect} body={<textarea />} />),
      )!;
      act(() => panel.querySelector('textarea')!.focus());
      return panel;
    }

    it('stands over a keyboard laid on a full window, however the browser counts the pan', () => {
      const panel = typedPanel({ top: 380, bottom: 410, right: 380 }, 383);

      for (const scrolled of [true, false]) {
        keyboard(342, 99, scrolled);
        expect(panel.style.top).toBe('433px'); // 99 + 342 − 8
        expect(panel.style.translate).toBe('0 -100%');
        expect(panel.style.maxHeight).toBe('326px');
        expect(panel.style.bottom).toBe('');
      }
    });

    it('moves in the frame the keyboard takes, not in the one after it', () => {
      const panel = typedPanel({ top: 380, bottom: 410, right: 380 }, 383);
      Object.assign(viewport, { height: 342, offsetTop: 0, pageTop: 0 });

      let placed = '';
      act(() => {
        viewport.dispatchEvent(new Event('resize'));
        placed = panel.style.top;
      });

      expect(placed).toBe('334px');
    });

    it('stands over a keyboard that cut the window above the trigger', () => {
      const panel = typedPanel({ top: 362, bottom: 392, right: 380 }, 383);

      keyboard(342, 0, false);

      expect(panel.style.top).toBe('334px');
      expect(panel.style.translate).toBe('0 -100%');
      expect(panel.style.maxHeight).toBe('326px');
    });

    it('stays at its trigger while it fits beside it over the keyboard', () => {
      // iOS panned 99px: the trigger's rect counts from what is seen.
      const panel = typedPanel({ top: 40, bottom: 70, right: 380 }, 150);

      keyboard(342, 99, true);

      expect(panel.style.top).toBe('175px'); // 70 + 99 + 6
      expect(panel.style.translate).toBe('');
    });

    it('keeps its trigger while another field is typed in', () => {
      const field = document.body.appendChild(document.createElement('input'));
      onTestFinished(stubPanelBox({ height: 383, width: 390 }));
      const panel = panelOf(
        render(
          <Harness
            anchor="viewport"
            rect={{ top: 380, bottom: 410, right: 380 }}
          />,
        ),
      )!;
      act(() => field.focus());

      keyboard(342, 0, false);

      expect(panel.style.bottom).toBe('394px');
      expect(panel.style.maxHeight).toBe('366px');
    });

    it('goes back to its trigger once the typing ends', () => {
      const panel = typedPanel({ top: 380, bottom: 410, right: 380 }, 300);
      keyboard(342, 0, false);
      expect(panel.style.top).toBe('334px');

      act(() => panel.querySelector('textarea')!.blur());
      keyboard(745, 0, false);

      expect(panel.style.top).toBe('416px');
      expect(panel.style.translate).toBe('');
    });
  });
});

describe('Popover — focus entering a frame', () => {
  function blurInto(frame: HTMLIFrameElement | null): void {
    act(() => {
      frame?.focus();
      window.dispatchEvent(new Event('blur'));
    });
  }

  it('closes on a frame outside the panel', () => {
    const onClose = vi.fn();
    const container = render(
      <>
        <iframe title="page" />
        <Popover open onClose={onClose} label="Panel">
          Body
        </Popover>
      </>,
    );

    blurInto(container.querySelector('iframe'));

    expect(document.activeElement?.tagName).toBe('IFRAME');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open on a frame inside the panel', () => {
    const onClose = vi.fn();
    const container = render(
      <Popover open onClose={onClose} label="Panel">
        <iframe title="page" />
      </Popover>,
    );

    blurInto(container.querySelector('iframe'));

    expect(document.activeElement?.tagName).toBe('IFRAME');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open when the window loses focus with no frame focused', () => {
    const onClose = vi.fn();
    render(
      <Popover open onClose={onClose} label="Panel">
        Body
      </Popover>,
    );

    blurInto(null);

    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Popover — a dialog opened from inside it', () => {
  function press(target: Element | null): void {
    act(() => {
      target?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
  }

  function Hosting({ onClose }: { onClose: () => void }): React.JSX.Element {
    return (
      <>
        <button type="button">elsewhere</button>
        <Popover open onClose={onClose} label="Panel">
          <Dialog open onClose={vi.fn()} title="Page">
            <input aria-label="Field in the dialog" />
            <iframe title="page" />
          </Dialog>
        </Popover>
      </>
    );
  }

  it('still closes on a press outside both', () => {
    const onClose = vi.fn();
    const container = render(<Hosting onClose={onClose} />);

    press(container.querySelector('button'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Popover — Escape', () => {
  function press(key: string): void {
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    });
  }

  function mountInDialog(
    closeDialog: () => void,
    closePopover: () => void,
  ): (popoverOpen: boolean) => void {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    return (popoverOpen) => {
      act(() => {
        root.render(
          <Dialog open onClose={closeDialog} title="Outer">
            <div className="relative">
              <Popover open={popoverOpen} onClose={closePopover} label="Inner">
                panel
              </Popover>
            </div>
          </Dialog>,
        );
      });
    };
  }

  it('closes only the popover when it is opened inside a dialog', () => {
    const closeDialog = vi.fn();
    const closePopover = vi.fn();
    const draw = mountInDialog(closeDialog, closePopover);
    draw(false);
    draw(true);

    press('Escape');

    expect(closePopover).toHaveBeenCalledTimes(1);
    expect(closeDialog).not.toHaveBeenCalled();
  });
});

describe('Popover — focus into the panel', () => {
  let focusVisible: ReturnType<typeof stubFocusVisible>;
  let topLayer: ReturnType<typeof stubTopLayer>;

  beforeEach(() => {
    focusVisible = stubFocusVisible();
    topLayer = stubTopLayer();
  });

  afterEach(() => {
    focusVisible.restore();
    topLayer.restore();
  });

  function Panel({
    focusInside,
    anchor,
    stops = ['First', 'Second'],
  }: {
    focusInside?: boolean;
    anchor?: 'ancestor' | 'viewport';
    stops?: string[];
  }): React.JSX.Element {
    const [isOpen, setOpen] = React.useState(false);
    const trigger = React.useRef<HTMLButtonElement | null>(null);
    return (
      <span className="relative">
        <button
          ref={trigger}
          type="button"
          onClick={() => setOpen((was) => !was)}>
          Settings
        </button>
        <button type="button" onClick={() => setOpen(true)}>
          Tag
        </button>
        <Popover
          open={isOpen}
          onClose={() => setOpen(false)}
          triggerRef={trigger}
          label="Settings panel"
          {...(focusInside === undefined ? {} : { focusInside })}
          {...(anchor === undefined ? {} : { anchor })}>
          <p>Some words</p>
          {stops.map((name) => (
            <button key={name} type="button">
              {name}
            </button>
          ))}
        </Popover>
      </span>
    );
  }

  const button = (name: string): HTMLButtonElement =>
    [...document.querySelectorAll('button')].find(
      (node) => node.textContent === name,
    )!;

  const openWith = (name: string, afterKey: boolean): void => {
    const opener = button(name);
    opener.focus();
    focusVisible.afterKey(afterKey);
    act(() => {
      opener.dispatchEvent(
        afterKey
          ? new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
          : new PointerEvent('pointerdown', { bubbles: true }),
      );
      opener.click();
    });
  };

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

  it('leaves focus on the opener when a press or a tap opened it', () => {
    render(<Panel focusInside />);

    openWith('Settings', false);

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).not.toBeNull();
    expect(document.activeElement).toBe(button('Settings'));
  });

  it('gives focus back to the trigger when Escape closes it', () => {
    render(<Panel focusInside />);
    openWith('Settings', true);

    press('Escape');

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(button('Settings'));
  });

  describe('the key that opened it, still held', () => {
    it('does not repeat onto the control that took focus', () => {
      render(<Panel focusInside />);
      openWith('Settings', true);

      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
      expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
    });
  });
});

describe('Popover — focus the user moved elsewhere is left alone', () => {
  interface Handles {
    dropOther: () => void;
    close: () => void;
    unmount: () => void;
  }

  function HandsFocusOnLeaving({
    to,
  }: {
    to: React.RefObject<HTMLElement | null>;
  }): null {
    React.useLayoutEffect(
      () => () => {
        to.current?.focus();
      },
      [to],
    );
    return null;
  }

  function WithOther({
    onReady,
    handsOver = false,
  }: {
    onReady: (handles: Handles) => void;
    handsOver?: boolean;
  }): React.JSX.Element {
    const trigger = React.useRef<HTMLButtonElement>(null);
    const otherRef = React.useRef<HTMLButtonElement>(null);
    const [open, setOpen] = React.useState(true);
    const [other, setOther] = React.useState(true);
    const [rows, setRows] = React.useState([1, 2]);
    const [mounted, setMounted] = React.useState(true);
    React.useEffect(() => {
      onReady({
        dropOther: () => setOther(false),
        close: () => setOpen(false),
        unmount: () => setMounted(false),
      });
    }, [onReady]);
    return (
      <>
        <span className="relative">
          <button
            ref={trigger}
            type="button"
            onClick={() => setOpen((was) => !was)}>
            Shells
          </button>
          {mounted ? (
            <Popover
              open={open}
              onClose={() => setOpen(false)}
              triggerRef={trigger}
              label="Shells">
              {rows.map((row) => (
                <button
                  key={row}
                  type="button"
                  onClick={() =>
                    setRows((was) => was.filter((each) => each !== row))
                  }>
                  Stop {row}
                </button>
              ))}
            </Popover>
          ) : null}
        </span>
        {other ? (
          <button ref={otherRef} type="button">
            Other
          </button>
        ) : null}
        <iframe title="Artifact page" />
        {handsOver && open ? <HandsFocusOnLeaving to={otherRef} /> : null}
      </>
    );
  }

  function mount(handsOver = false): {
    handles: () => Handles;
    button: (label: string) => HTMLButtonElement;
  } {
    let handles: Handles | null = null;
    render(
      <WithOther
        handsOver={handsOver}
        onReady={(each) => {
          handles = each;
        }}
      />,
    );
    return {
      handles: () => handles!,
      button: (label) =>
        Array.from(document.querySelectorAll('button')).find(
          (each) => each.textContent === label,
        )!,
    };
  }

  it('does not take focus back from a control that took it in the same commit as it closed', async () => {
    const view = mount(true);
    const other = view.button('Other');
    view.button('Stop 1').focus();

    await act(async () => {
      view.handles().close();
    });

    expect(document.querySelector(POPOVER_PANEL_SELECTOR)).toBeNull();
    expect(document.activeElement).toBe(other);
  });
});
