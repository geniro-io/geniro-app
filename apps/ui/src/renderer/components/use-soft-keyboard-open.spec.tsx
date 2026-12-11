// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { takesTyping, useSoftKeyboardOpen } from './use-soft-keyboard-open';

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
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

/** A probe that renders the hook's answer, not its internals. */
function Probe(): React.JSX.Element {
  const open = useSoftKeyboardOpen();
  return <span>{open ? 'open' : 'closed'}</span>;
}

async function mount(): Promise<HTMLSpanElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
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

async function blur(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.blur();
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
    root = createRoot(container);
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

  it('closes again when that field loses the focus', async () => {
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    await focus(textarea);

    await blur(textarea);

    expect(span.textContent).toBe('closed');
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

  it('stays open when a tap lands on another field', async () => {
    stubPointer(true);
    const span = await mount();
    const first = field(document.createElement('textarea'));
    const second = field(document.createElement('input'));
    await focus(first);

    await act(async () => {
      second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      second.focus();
      second.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(span.textContent).toBe('open');
  });

  it('stays closed for a button, which the platform gives no keyboard', async () => {
    stubPointer(true);
    const span = await mount();
    const button = field(document.createElement('button'));

    await focus(button);

    expect(span.textContent).toBe('closed');
  });

  it('stays closed for a read-only field, which takes no typing', async () => {
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    textarea.readOnly = true;

    await focus(textarea);

    expect(span.textContent).toBe('closed');
  });

  it('opens for a text input and stays closed for a checkbox', async () => {
    stubPointer(true);
    const span = await mount();
    const text = field(document.createElement('input'));
    text.type = 'text';
    const checkbox = field(document.createElement('input'));
    checkbox.type = 'checkbox';

    await focus(text);
    expect(span.textContent).toBe('open');

    await focus(checkbox);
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

  it('stays open when the page changes but the field keeps the focus', async () => {
    stubPointer(true);
    const span = await mount();
    const textarea = field(document.createElement('textarea'));
    await focus(textarea);

    await act(async () => {
      container!.appendChild(document.createElement('div'));
      await Promise.resolve();
    });

    expect(span.textContent).toBe('open');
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

describe('takesTyping', () => {
  it('is true for a textarea and for a text-like input', () => {
    expect(takesTyping(document.createElement('textarea'))).toBe(true);
    for (const type of ['text', 'search', 'email', 'url', 'tel', 'password']) {
      const input = document.createElement('input');
      input.type = type;
      expect(takesTyping(input)).toBe(true);
    }
  });

  it('is true for a content-editable element', () => {
    const editable = document.createElement('div');
    // jsdom does not compute isContentEditable; the branch reads it.
    Object.defineProperty(editable, 'isContentEditable', { value: true });

    expect(takesTyping(editable)).toBe(true);
  });

  it('is false for a disabled or read-only field', () => {
    const disabled = document.createElement('textarea');
    disabled.disabled = true;
    const readOnly = document.createElement('input');
    readOnly.readOnly = true;

    expect(takesTyping(disabled)).toBe(false);
    expect(takesTyping(readOnly)).toBe(false);
  });

  it('is false for a checkbox, a button, a plain element and nothing at all', () => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';

    expect(takesTyping(checkbox)).toBe(false);
    expect(takesTyping(document.createElement('button'))).toBe(false);
    expect(takesTyping(document.createElement('div'))).toBe(false);
    expect(takesTyping(null)).toBe(false);
  });
});
