import { describe, expect, it } from 'vitest';

import { TITLEBAR_CONTENT_INSET } from '../shared/contracts';
import {
  installWindowControlsInset,
  WINDOW_CONTROLS_INSET_VAR,
  WINDOW_CONTROLS_TOP_VAR,
} from './window-controls';

function fakeWindow(): {
  api: {
    onWindowFullScreen: (listener: (fullScreen: boolean) => void) => () => void;
  };
  send: (fullScreen: boolean) => void;
  subscribed: () => boolean;
} {
  let listener: ((fullScreen: boolean) => void) | null = null;
  return {
    api: {
      onWindowFullScreen: (next) => {
        listener = next;
        return () => {
          listener = null;
        };
      },
    },
    send: (fullScreen) => listener?.(fullScreen),
    subscribed: () => listener !== null,
  };
}

describe('installWindowControlsInset', () => {
  it('reserves the title bar’s content inset and height while the window buttons show', () => {
    const root = { style: new Map<string, string>() };
    const style = {
      setProperty: (name: string, value: string) => root.style.set(name, value),
    };
    const win = fakeWindow();
    installWindowControlsInset(win.api, { style } as unknown as HTMLElement);

    expect(root.style.get(WINDOW_CONTROLS_INSET_VAR)).toBe(
      `${TITLEBAR_CONTENT_INSET}px`,
    );
    expect(root.style.get(WINDOW_CONTROLS_TOP_VAR)).toBe(
      'var(--titlebar-height)',
    );
  });

  it('gives the room back in full screen, where macOS hides the buttons, and takes it again on leaving', () => {
    const root = { style: new Map<string, string>() };
    const style = {
      setProperty: (name: string, value: string) => root.style.set(name, value),
    };
    const win = fakeWindow();
    installWindowControlsInset(win.api, { style } as unknown as HTMLElement);

    win.send(true);
    expect(root.style.get(WINDOW_CONTROLS_INSET_VAR)).toBe('0px');
    expect(root.style.get(WINDOW_CONTROLS_TOP_VAR)).toBe('0px');

    win.send(false);
    expect(root.style.get(WINDOW_CONTROLS_INSET_VAR)).toBe(
      `${TITLEBAR_CONTENT_INSET}px`,
    );
  });

  it('hands back the unsubscribe', () => {
    const win = fakeWindow();
    const off = installWindowControlsInset(win.api, {
      style: { setProperty: () => undefined },
    } as unknown as HTMLElement);
    expect(win.subscribed()).toBe(true);
    off();
    expect(win.subscribed()).toBe(false);
  });
});
