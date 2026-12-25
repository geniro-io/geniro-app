// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { useHeldTabBar } from './bottom-tab-bar';
import {
  KEYBOARD_RISE_MS,
  takesTyping,
  useKeyboardTakenHeight,
  useSoftKeyboardOpen,
} from './use-soft-keyboard-open';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * jsdom ships no `matchMedia`. Here the stub answers the one query the hook
 * asks — `(pointer: coarse)` — with whether this device is a touch screen.
 */
function stubPointer(coarse: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(pointer: coarse)' && coarse,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const openRoot = mountRoots();

/** A probe that renders the hook's answer, not its internals. */
function Probe(): React.JSX.Element {
  const open = useSoftKeyboardOpen();
  return <span>{open ? 'open' : 'closed'}</span>;
}

async function mount(): Promise<HTMLSpanElement> {
  ({ root, container } = openRoot());
  await act(async () => {
    root!.render(<Probe />);
  });
  return container.querySelector('span')!;
}

/** A focusable element of the page, put beside the probe. */
function field<T extends HTMLElement>(element: T): T {
  container!.appendChild(element);
  return element;
}

async function focus(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.focus();
  });
}

describe('useSoftKeyboardOpen', () => {
  it('reads a focus leaving for another field from the event, as the body already holds the focus then', async () => {
    stubPointer(true);
    const span = await mount();
    const second = field(document.createElement('input'));
    // A browser's `focusout` runs with the focus already on the body; the
    // field it is moving to is only on the event.
    expect(document.activeElement).toBe(document.body);

    await act(async () => {
      document.body.dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: second }),
      );
    });

    expect(span.textContent).toBe('open');
  });

  it('is open at once for a field that already held the focus when it mounted', async () => {
    stubPointer(true);
    container = document.createElement('div');
    document.body.appendChild(container);
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);
    textarea.focus();
    root = openRoot(container).root;
    await act(async () => {
      root!.render(<Probe />);
    });

    expect(container.querySelector('span')!.textContent).toBe('open');
    await act(async () => {
      textarea.remove();
      await Promise.resolve();
    });
  });

  it('is open while a field that takes typing holds the focus on a touch screen', async () => {
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));

    await focus(textarea);

    expect(span.textContent).toBe('open');
  });

  it('stays open through a tap that takes the focus off the field, until that tap has landed', async () => {
    // A tap on Send blurs the field on its mousedown, and its mouseup and click
    // follow at the same spot. Closing at the blur draws the tab bar back in
    // between and moves the button out from under the finger.
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    const send = field(document.createElement('button'));
    const clicks: string[] = [];
    send.addEventListener('click', () => clicks.push(span.textContent ?? ''));
    await focus(textarea);

    await act(async () => {
      send.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      textarea.blur();
    });
    expect(span.textContent).toBe('open');

    await act(async () => {
      send.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      send.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(clicks).toEqual(['open']);

    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(span.textContent).toBe('closed');
  });

  it('stays open through a tap whose button takes the focus, as Android gives it', async () => {
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    const send = field(document.createElement('button'));
    await focus(textarea);

    await act(async () => {
      send.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      send.focus();
    });
    expect(span.textContent).toBe('open');

    await act(async () => {
      send.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(span.textContent).toBe('closed');
  });

  it('stays closed for a button, which the platform gives no keyboard', async () => {
    stubPointer(true);
    const span = await mount();
    const button = field(document.createElement('button'));

    await focus(button);

    expect(span.textContent).toBe('closed');
  });

  it('stays closed on a fine pointer, where a field takes the focus without a keyboard', async () => {
    stubPointer(false);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));

    await focus(textarea);

    expect(span.textContent).toBe('closed');
  });
  it('closes when the focused field is removed, as WebKit sends no focusout then', async () => {
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    await focus(textarea);
    expect(span.textContent).toBe('open');

    await act(async () => {
      textarea.remove();
      await Promise.resolve();
    });

    expect(span.textContent).toBe('closed');
  });

  it('closes a removed field only once the tap under way has ended', async () => {
    // A tap that removes the focused field (a back button) must not draw the tab
    // bar back in before the tap lands, as a blur would not either.
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    const back = field(document.createElement('button'));
    await focus(textarea);

    await act(async () => {
      back.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      textarea.remove();
      await Promise.resolve();
    });
    expect(span.textContent).toBe('open');

    await act(async () => {
      back.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(span.textContent).toBe('closed');
  });
});

describe('useSoftKeyboardOpen beside the visible viewport', () => {
  const FULL = 677;
  const CUT = 342;

  /** jsdom has no `visualViewport`; `resize` is what the browser reports. */
  function stubViewport(): (height: number) => Promise<void> {
    const viewport = Object.assign(new EventTarget(), {
      height: FULL,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    return (height) =>
      act(async () => {
        viewport.height = height;
        viewport.dispatchEvent(new Event('resize'));
      });
  }

  const wait = (ms: number): Promise<void> =>
    act(async () => {
      vi.advanceTimersByTime(ms);
    });

  async function typing(): Promise<{
    span: HTMLSpanElement;
    resize: (height: number) => Promise<void>;
  }> {
    vi.useFakeTimers();
    stubPointer(true);
    const resize = stubViewport();
    const span = await mount();
    await focus(field(document.createElement('textarea')));
    await resize(CUT);
    await wait(KEYBOARD_RISE_MS);
    return { span, resize };
  }

  it('closes when the browser puts the keyboard away and leaves the focus in the field', async () => {
    const { span, resize } = await typing();
    expect(span.textContent).toBe('open');

    await resize(FULL);

    expect(takesTyping(document.activeElement)).toBe(true);
    expect(span.textContent).toBe('closed');
  });

  it('opens again when the keyboard returns to a field that never lost the focus', async () => {
    const { span, resize } = await typing();
    await resize(FULL);

    await resize(CUT);

    expect(span.textContent).toBe('open');
  });

  it('closes for a field a script focused, which raises no keyboard on an iPhone', async () => {
    vi.useFakeTimers();
    stubPointer(true);
    stubViewport();
    const span = await mount();

    await focus(field(document.createElement('textarea')));
    expect(span.textContent).toBe('open');
    await wait(KEYBOARD_RISE_MS);

    expect(span.textContent).toBe('closed');
  });

  it("does not take a browser's own toolbar for a keyboard", async () => {
    const { span, resize } = await typing();

    await resize(FULL - 84);

    expect(span.textContent).toBe('closed');
  });

  it('counts what the window gives a keyboard, step by step, and nothing for one laid over it', async () => {
    vi.useFakeTimers();
    stubPointer(true);
    const resize = stubViewport();
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(FULL);
    const width = vi
      .spyOn(document.documentElement, 'clientWidth', 'get')
      .mockReturnValue(390);
    function TakenProbe(): React.JSX.Element {
      return <span>{useKeyboardTakenHeight()}</span>;
    }
    const probe = openRoot();
    await act(async () => {
      probe.root.render(<TakenProbe />);
    });
    const span = probe.container.querySelector('span')!;
    const textarea = document.createElement('textarea');
    probe.container.appendChild(textarea);
    // A browser's toolbar takes its share before any field is tapped.
    windowHeight.mockReturnValue(FULL - 60);
    await resize(FULL - 60);

    await focus(textarea);
    await resize(CUT);
    expect(span.textContent).toBe('0');

    windowHeight.mockReturnValue(FULL - 80);
    await resize(FULL - 80);
    expect(span.textContent).toBe('20');
    windowHeight.mockReturnValue(CUT);
    await resize(CUT - 1);
    expect(span.textContent).toBe(String(FULL - 60 - CUT));

    // A turned phone's window is measured afresh, not against the upright one.
    width.mockReturnValue(844);
    await resize(CUT);
    expect(span.textContent).toBe('0');

    width.mockRestore();
    windowHeight.mockRestore();
  });

  it('counts a shrunk window as soon as it is laid out, before its viewport tells', async () => {
    let laidOut: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          laidOut = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    stubPointer(true);
    stubViewport();
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(FULL);
    function TakenProbe(): React.JSX.Element {
      return <span>{useKeyboardTakenHeight()}</span>;
    }
    const probe = openRoot();
    await act(async () => {
      probe.root.render(<TakenProbe />);
    });
    const textarea = document.createElement('textarea');
    probe.container.appendChild(textarea);
    await focus(textarea);

    windowHeight.mockReturnValue(CUT);
    await act(async () => laidOut());

    expect(probe.container.querySelector('span')!.textContent).toBe(
      String(FULL - CUT),
    );
    windowHeight.mockRestore();
  });

  it('judges a turned phone by its own height', async () => {
    vi.useFakeTimers();
    stubPointer(true);
    const resize = stubViewport();
    const span = await mount();
    const width = vi
      .spyOn(document.documentElement, 'clientWidth', 'get')
      .mockReturnValue(600);
    await resize(FULL - 200);
    await focus(field(document.createElement('textarea')));
    await wait(KEYBOARD_RISE_MS);

    expect(span.textContent).toBe('closed');
    width.mockRestore();
  });

  it('gives a layer mounted later the same answer', async () => {
    const { resize } = await typing();
    const later = openRoot();
    await act(async () => {
      later.root.render(<Probe />);
    });
    const span = later.container.querySelector('span')!;
    expect(span.textContent).toBe('open');

    await resize(FULL);

    expect(span.textContent).toBe('closed');
  });
});

describe('useHeldTabBar as the keyboard leaves a shrunk window', () => {
  const FULL = 844;
  const CUT = 534;

  async function typingInAShrunkWindow(): Promise<{
    held: () => string;
    resize: (height: number) => Promise<void>;
    field: HTMLTextAreaElement;
  }> {
    vi.useFakeTimers();
    stubPointer(true);
    const viewport = Object.assign(new EventTarget(), {
      height: FULL,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    const windowHeight = vi
      .spyOn(document.documentElement, 'clientHeight', 'get')
      .mockReturnValue(FULL);
    const resize = (height: number): Promise<void> => {
      windowHeight.mockReturnValue(height);
      return act(async () => {
        viewport.height = height;
        viewport.dispatchEvent(new Event('resize'));
      });
    };
    function HeldProbe(): React.JSX.Element {
      return <span>{String(useHeldTabBar())}</span>;
    }
    const probe = openRoot();
    await act(async () => {
      probe.root.render(<HeldProbe />);
    });
    const textarea = document.createElement('textarea');
    probe.container.appendChild(textarea);
    await focus(textarea);
    await resize(CUT);
    await act(async () => {
      vi.advanceTimersByTime(KEYBOARD_RISE_MS);
    });
    const span = probe.container.querySelector('span')!;
    return { held: () => span.textContent, resize, field: textarea };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the bar out of the way until a window closing in steps has its height back', async () => {
    const { held, resize } = await typingInAShrunkWindow();
    expect(held()).toBe(String(FULL - CUT));

    // 145px short is below what counts as a keyboard, so the field must not be
    // raised by the whole bar here.
    await resize(FULL - 145);
    expect(held()).toBe('145');
    await resize(FULL - 10);
    expect(held()).toBe('10');
    await resize(FULL);

    expect(held()).toBe('null');
  });

  it('keeps it so for a field that was left while the window is still short', async () => {
    const { held, resize, field } = await typingInAShrunkWindow();

    await act(async () => {
      field.blur();
    });
    expect(held()).toBe(String(FULL - CUT));
    await resize(FULL - 145);
    expect(held()).toBe('145');
  });

  it('gives the bar back to a window that stays short, once the keyboard has had its time', async () => {
    const { held, resize } = await typingInAShrunkWindow();

    await resize(FULL - 90);
    expect(held()).toBe('90');
    await act(async () => {
      vi.advanceTimersByTime(KEYBOARD_RISE_MS);
    });

    expect(held()).toBe('null');
  });
});

describe('takesTyping', () => {
  it('is true for a textarea and for a text-like input', () => {
    expect(takesTyping(document.createElement('textarea'))).toBe(true);
    for (const type of ['text', 'search', 'email', 'url', 'tel', 'password']) {
      const input = document.createElement('input');
      input.type = type;
      expect(takesTyping(input)).toBe(true);
    }
  });

  it('is false for a disabled or read-only field', () => {
    const disabled = document.createElement('textarea');
    disabled.disabled = true;
    const readOnly = document.createElement('input');
    readOnly.readOnly = true;

    expect(takesTyping(disabled)).toBe(false);
    expect(takesTyping(readOnly)).toBe(false);
  });
});
