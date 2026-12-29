// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  replayChord,
  type ShortcutHandlers,
  typingAt,
  useShortcuts,
} from './use-global-chord';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  document.body.innerHTML = '';
});

const openRoot = mountRoots();

function Harness({
  handlers,
  enabled,
}: {
  handlers: ShortcutHandlers;
  enabled: boolean;
}): React.JSX.Element {
  useShortcuts(handlers, enabled);
  return (
    <>
      <textarea aria-label="Composer" />
      <div data-slot="terminal-body">
        <textarea aria-label="Terminal" />
      </div>
      <span data-slot="inline-rename">
        <input aria-label="Rename" />
      </span>
    </>
  );
}

async function mount(
  handlers: ShortcutHandlers,
  enabled = true,
): Promise<HTMLElement> {
  const { root: opened, container } = openRoot();
  root = opened;
  await act(async () => {
    root!.render(<Harness handlers={handlers} enabled={enabled} />);
  });
  return container;
}

function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe('useShortcuts', () => {
  it('runs the handler whose chord was pressed, from inside a text field, and keeps the key from it', async () => {
    const next = vi.fn();
    const view = await mount({ 'next-thread': next });

    const event = press(view.querySelector('[aria-label="Composer"]')!, {
      metaKey: true,
      shiftKey: true,
      code: 'BracketRight',
    });

    expect(next).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves the key to the field when the handler answers false', async () => {
    const top = vi.fn(() => false);
    const view = await mount({ 'transcript-top': top });

    const event = press(view.querySelector('[aria-label="Composer"]')!, {
      metaKey: true,
      code: 'ArrowUp',
    });

    expect(top).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it('does nothing while disabled, or while a name is typed in place', async () => {
    const next = vi.fn();
    const off = await mount({ 'next-thread': next }, false);
    press(off.querySelector('textarea')!, { ctrlKey: true, code: 'Tab' });
    act(() => root?.unmount());
    document.body.innerHTML = '';

    const on = await mount({ 'next-thread': next });
    press(on.querySelector('[aria-label="Rename"]')!, {
      ctrlKey: true,
      code: 'Tab',
    });

    expect(next).not.toHaveBeenCalled();
  });
});

describe('typingAt', () => {
  it('names text fields and the terminal, and nothing else', async () => {
    const view = await mount({});

    expect(typingAt(view.querySelector('[aria-label="Composer"]'))).toBe(true);
    expect(typingAt(view.querySelector('[data-slot="terminal-body"]'))).toBe(
      true,
    );
    expect(typingAt(document.body)).toBe(false);
  });
});

describe('replayChord', () => {
  it('reaches the window’s shortcut handlers as the key the menu heard', async () => {
    const next = vi.fn();
    await mount({ 'next-thread': next });

    act(() => {
      replayChord({ code: 'BracketRight', meta: true, shift: true });
    });

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('stays blocked while a name is typed in place', async () => {
    const next = vi.fn();
    const view = await mount({ 'next-thread': next });
    view.querySelector<HTMLInputElement>('[aria-label="Rename"]')!.focus();

    act(() => {
      replayChord({ code: 'BracketRight', meta: true, shift: true });
    });

    expect(next).not.toHaveBeenCalled();
  });
});
