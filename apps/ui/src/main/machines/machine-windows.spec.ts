import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Machine } from '../../shared/machines';

const h = vi.hoisted(() => ({
  windows: [] as FakeWindow[],
  proxiesOpen: 0,
  proxyReady: Promise.resolve(),
  cookies: [] as { name: string; value: string }[],
  /** How many times each page, by its window's place, says its edits are unsaved. */
  unsavedFor: [] as number[],
  /** The pages that answer nothing at all. */
  silent: false,
  /** The answers to "Close without saving?", first to last. */
  answers: [] as number[],
  loads: [] as string[],
}));

interface FakeWindow {
  webContents: object;
  gone: boolean;
}

vi.mock('electron', () => {
  class BrowserWindow {
    static getAllWindows = () => h.windows;
    private readonly page = new EventTarget();
    webContents = {
      on: () => undefined,
      executeJavaScript: (code: string) =>
        h.silent
          ? Promise.withResolvers<unknown>().promise
          : Promise.resolve(
              (
                new Function('window', `return ${code}`) as (
                  window: EventTarget,
                ) => unknown
              )(this.page),
            ),
    };
    gone = false;
    constructor() {
      const place = h.windows.push(this) - 1;
      this.page.addEventListener('beforeunload', (event) => {
        if ((h.unsavedFor[place] ?? 0) > 0) {
          h.unsavedFor[place]! -= 1;
          event.preventDefault();
        }
      });
    }
    isDestroyed = () => this.gone;
    on = () => this;
    once = () => this;
    loadURL = async (url: string) => void h.loads.push(url);
    isMinimized = () => false;
    show = () => undefined;
    focus = () => undefined;
    close = () => {
      this.gone = true;
    };
    destroy = () => {
      this.gone = true;
    };
  }
  const own = {
    cookies: {
      get: async () => h.cookies,
      set: async ({ name, value }: { name: string; value: string }) => {
        h.cookies = [{ name, value }];
      },
      remove: async () => {
        h.cookies = [];
      },
    },
    setPermissionRequestHandler: () => undefined,
    setPermissionCheckHandler: () => undefined,
    setDevicePermissionHandler: () => undefined,
  };
  return {
    BrowserWindow,
    dialog: { showMessageBoxSync: () => h.answers.shift() },
    session: { fromPartition: () => own },
  };
});
vi.mock('../network-lockdown', () => ({
  installSessionProxy: async () => {
    h.proxiesOpen += 1;
    await h.proxyReady;
    return {
      port: 1,
      close: async () => {
        h.proxiesOpen -= 1;
      },
    };
  },
}));

import { SAVE_EDITS_TIMEOUT_MS } from '../unsaved-edits';
import { MachineWindows } from './machine-windows';
import { ownWindows } from './own-windows';

const BOX: Machine = {
  id: 'box',
  name: 'Box',
  address: 'me@box',
  kind: 'own-server',
  access: { by: 'user-ssh' },
  geniroId: 'geniro-box',
};

const windows = () =>
  new MachineWindows({
    guard: () => undefined,
    background: () => '',
    icon: () => undefined,
    onProxyFailed: () => undefined,
  });

beforeEach(() => {
  h.windows.length = 0;
  h.proxiesOpen = 0;
  h.proxyReady = Promise.resolve();
  h.cookies = [];
  h.unsavedFor = [];
  h.silent = false;
  h.answers = [];
  h.loads = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('MachineWindows', () => {
  it('is never among the windows main tells anything', async () => {
    const local = { webContents: {}, gone: false, isDestroyed: () => false };
    h.windows.push(local);

    await windows().open(BOX, 48_300, new AbortController().signal);

    expect(h.windows).toHaveLength(2);
    expect(ownWindows()).toEqual([local]);
  });

  it('leaves no listener of a closed window behind', async () => {
    const machines = windows();
    await machines.open(BOX, 48_300, new AbortController().signal);
    expect(h.proxiesOpen).toBe(1);

    machines.close(BOX.id);

    await vi.waitFor(() => expect(h.proxiesOpen).toBe(0));
    expect(h.windows.every((win) => win.gone)).toBe(true);
  });

  describe('before the app quits', () => {
    const asked = async (unsavedFor: number[], answers: number[]) => {
      const machines = windows();
      for (const [index] of unsavedFor.entries()) {
        await machines.open(
          { ...BOX, id: `box-${index}` },
          48_300 + index,
          new AbortController().signal,
        );
      }
      vi.useFakeTimers();
      h.unsavedFor = unsavedFor;
      h.answers = answers;
      let leave: boolean | undefined;
      void machines.mayLeave().then((may) => {
        leave = may;
      });
      await vi.advanceTimersByTimeAsync(2 * SAVE_EDITS_TIMEOUT_MS);
      return { machines, leave };
    };
    const open = () => h.windows.map((win) => !win.gone);

    it('gives a page the time to save its edits, and asks nothing about them', async () => {
      await expect(asked([2], [])).resolves.toMatchObject({ leave: true });
    });

    it('closes no window while another may still keep the app open', async () => {
      await expect(asked([2, Infinity], [1])).resolves.toMatchObject({
        leave: false,
      });
      expect(open()).toEqual([true, true]);
      expect(h.proxiesOpen).toBe(2);
    });

    it('closes the windows only once the app really quits', async () => {
      const { machines, leave } = await asked([0, Infinity], [0]);
      expect(leave).toBe(true);
      expect(open()).toEqual([true, true]);

      const gone = machines.shutdown();
      await vi.advanceTimersByTimeAsync(SAVE_EDITS_TIMEOUT_MS);
      await gone;
      expect(open()).toEqual([false, false]);
    });

    it('does not hang on a page that answers nothing', async () => {
      h.silent = true;
      await expect(asked([0], [])).resolves.toMatchObject({ leave: true });
    });
  });

  it('takes the sign-in of a paired phone for none of the owner’s', async () => {
    h.cookies = [{ name: 'c', value: 't' }];
    const says = (body: object) =>
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body)));
    says({ paired: true, deviceId: 'd' });
    await expect(windows().held(BOX.id, 48_300)).resolves.toMatchObject({
      accepted: false,
    });
    says({ paired: true, deviceId: 'd', owner: true });
    await expect(windows().held(BOX.id, 48_300)).resolves.toMatchObject({
      accepted: true,
    });
  });

  it('shows the page of a new sign-in where the old one asked for a number', async () => {
    const machines = windows();
    const open = () => machines.open(BOX, 48_300, new AbortController().signal);
    await open();
    await open();
    expect(h.loads).toHaveLength(1);

    await machines.keep(BOX.id, 48_300, 'new');
    await open();
    await open();
    expect(h.loads).toHaveLength(2);
  });

  it('makes no window once its opening was given up, and closes what that had started', async () => {
    let ready = (): void => undefined;
    h.proxyReady = new Promise((resolve) => {
      ready = resolve;
    });
    const machines = windows();
    const work = new AbortController();
    const opening = machines.open(BOX, 48_300, work.signal);

    machines.close(BOX.id);
    work.abort();
    ready();

    await expect(opening).rejects.toThrow();
    expect(h.windows).toEqual([]);
    await vi.waitFor(() => expect(h.proxiesOpen).toBe(0));
  });
});
