import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Machine } from '../../shared/machines';

const h = vi.hoisted(() => ({
  windows: [] as FakeWindow[],
  proxiesOpen: 0,
  proxyReady: Promise.resolve(),
  cookies: [] as { name: string; value: string }[],
}));

interface FakeWindow {
  webContents: object;
  gone: boolean;
}

vi.mock('electron', () => {
  class BrowserWindow {
    static getAllWindows = () => h.windows;
    webContents = { on: () => undefined };
    gone = false;
    constructor() {
      h.windows.push(this);
    }
    isDestroyed = () => this.gone;
    on = () => this;
    once = () => this;
    loadURL = async () => undefined;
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
    dialog: {},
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

import { MachineWindows } from './machine-windows';
import { ownWindows } from './own-windows';

const BOX: Machine = {
  id: 'box',
  name: 'Box',
  address: 'me@box',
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
});

describe('MachineWindows', () => {
  it('is never among the windows main tells anything', async () => {
    const local = { webContents: {}, gone: false, isDestroyed: () => false };
    h.windows.push(local);

    await windows().open(BOX, 48_300, new AbortController().signal);

    expect(h.windows).toHaveLength(2);
    expect(ownWindows()).toEqual([local]);
  });

  it('takes back the session of an opening given up, never the one kept since', async () => {
    const machines = windows();
    await machines.keep(BOX.id, 48_300, 'given-up');
    await machines.takeBack(BOX.id, 'given-up');
    expect(h.cookies).toEqual([]);

    await machines.keep(BOX.id, 48_300, 'kept-since');
    await machines.takeBack(BOX.id, 'given-up');
    expect(h.cookies).toMatchObject([{ value: 'kept-since' }]);
  });

  it('leaves no listener of a closed window behind', async () => {
    const machines = windows();
    await machines.open(BOX, 48_300, new AbortController().signal);
    expect(h.proxiesOpen).toBe(1);

    machines.close(BOX.id);

    await vi.waitFor(() => expect(h.proxiesOpen).toBe(0));
    expect(h.windows.every((win) => win.gone)).toBe(true);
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
