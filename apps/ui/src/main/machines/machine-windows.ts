import { createServer } from 'node:net';

import {
  BrowserWindow,
  dialog,
  type Session,
  session,
  type WebContents,
} from 'electron';

import type { Machine, MachineIdentity } from '../../shared/machines';
import { MACHINE_ROUTE_IDENTITY } from '../../shared/machines';
import {
  REMOTE_ROUTE_SESSION,
  REMOTE_SESSION_COOKIE,
  type RemoteSessionState,
} from '../../shared/remote';
import type { EgressProxy } from '../browser/egress-proxy';
import { raiseWindow, showWindow } from '../headless';
import { installSessionProxy } from '../network-lockdown';
import { siteAdmitted } from '../plugin-site-admission';

const REQUEST_TIMEOUT_MS = 10_000;
const COOKIE_LIFE_S = 365 * 24 * 60 * 60;
const RELOAD_AFTER_FAILURE_MS = 3_000;
/** How long a quit waits for a page to put its drafts away. */
const CLOSE_WAIT_MS = 2_000;
/** Above the ports of the daemon, the gateway and the stands. */
const FIRST_PORT = 48_200;
const PORTS = 800;

const machineContents = new WeakSet<WebContents>();

/** The windows whose page is this app's own: a machine's window answers nothing main asks. */
export function ownWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter(
    (win) => !win.isDestroyed() && !machineContents.has(win.webContents),
  );
}

export interface MachineWindowsDeps {
  /** What every window of the app gets: links, menu, the pinned top frame. */
  guard: (win: BrowserWindow) => void;
  background: () => string;
  icon: () => string | undefined;
  onProxyFailed: (error: unknown) => void;
}

/**
 * The windows that show another machine's Geniro. Each machine has a session of
 * its own, so one sign-in never replaces another's: cookies ignore the port,
 * and every machine is `127.0.0.1` here.
 */
export class MachineWindows {
  private readonly windows = new Map<
    string,
    { win: BrowserWindow; origin: string }
  >();
  private readonly proxies = new Map<string, Promise<EgressProxy | null>>();
  private leaving = false;

  constructor(private readonly deps: MachineWindowsDeps) {}

  async open(machine: Machine, localPort: number): Promise<void> {
    const origin = originOf(localPort);
    const known = this.windows.get(machine.id);
    if (known !== undefined && !known.win.isDestroyed()) {
      if (known.origin !== origin) {
        known.origin = origin;
        await known.win.loadURL(origin);
      }
      raiseWindow(known.win);
      return;
    }
    const own = await this.preparedSession(machine.id);
    const title = `Geniro — ${machine.name}`;
    const win = new BrowserWindow({
      width: 1440,
      height: 920,
      minWidth: 480,
      minHeight: 480,
      title,
      show: false,
      backgroundColor: this.deps.background(),
      icon: this.deps.icon(),
      // No preload: this page is the other machine's, and reaches nothing of this Mac.
      webPreferences: {
        session: own,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    machineContents.add(win.webContents);
    const entry = { win, origin };
    this.windows.set(machine.id, entry);
    this.deps.guard(win);
    win.on('page-title-updated', (event) => event.preventDefault());
    win.on('closed', () => {
      if (this.windows.get(machine.id) === entry) {
        this.windows.delete(machine.id);
      }
    });
    win.webContents.on('will-prevent-unload', (event) => {
      if (this.leaving || mayDiscard(win)) {
        event.preventDefault();
      }
    });
    win.webContents.on(
      'did-fail-load',
      (_event, code, _description, _url, isMainFrame) => {
        if (isMainFrame && code !== ERR_ABORTED) {
          setTimeout(() => {
            if (!win.isDestroyed()) {
              win.loadURL(entry.origin).catch(() => undefined);
            }
          }, RELOAD_AFTER_FAILURE_MS).unref();
        }
      },
    );
    win.once('ready-to-show', () => showWindow(win));
    // A failed first load is retried by the listener above.
    await win.loadURL(origin).catch(() => undefined);
  }

  close(machineId: string): void {
    this.windows.get(machineId)?.win.destroy();
  }

  /** The app quits: the pages may keep their drafts, and ask nothing. */
  async shutdown(): Promise<void> {
    this.leaving = true;
    await Promise.all(
      [...this.windows.values()].map(
        ({ win }) =>
          new Promise<void>((resolve) => {
            win.once('closed', () => resolve());
            setTimeout(resolve, CLOSE_WAIT_MS);
            win.close();
          }),
      ),
    );
    const proxies = await Promise.all(this.proxies.values());
    await Promise.all(proxies.map((proxy) => proxy?.close()));
  }

  async holds(machineId: string, localPort: number): Promise<boolean> {
    const cookie = await cookieOf(sessionOf(machineId));
    if (cookie === null) {
      return false;
    }
    const response = await fetch(
      `${originOf(localPort)}${REMOTE_ROUTE_SESSION}`,
      {
        headers: { cookie },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    return (
      response.ok && ((await response.json()) as RemoteSessionState).paired
    );
  }

  async keep(
    machineId: string,
    localPort: number,
    token: string,
  ): Promise<void> {
    await sessionOf(machineId).cookies.set({
      url: originOf(localPort),
      name: REMOTE_SESSION_COOKIE,
      value: token,
      httpOnly: true,
      sameSite: 'strict',
      expirationDate: Math.floor(Date.now() / 1000) + COOKIE_LIFE_S,
    });
  }

  async forget(machineId: string): Promise<void> {
    await sessionOf(machineId).clearStorageData();
  }

  /** Whether these contents show a machine, whose site may never ask for the user's certificates. */
  isMachine(contents: WebContents): boolean {
    return machineContents.has(contents);
  }

  private async preparedSession(machineId: string): Promise<Session> {
    const own = sessionOf(machineId);
    if (!this.proxies.has(machineId)) {
      const allowed = (permission: string): boolean =>
        permission === 'clipboard-sanitized-write';
      own.setPermissionRequestHandler((_contents, permission, callback) =>
        callback(allowed(permission)),
      );
      own.setPermissionCheckHandler((_contents, permission) =>
        allowed(permission),
      );
      own.setDevicePermissionHandler(() => false);
      this.proxies.set(
        machineId,
        installSessionProxy(own, {
          admitsSite: async (host, port, signal) => {
            const origin = this.windows.get(machineId)?.origin;
            const cookie = await cookieOf(own);
            return (
              origin !== undefined &&
              cookie !== null &&
              siteAdmitted(origin, { cookie }, host, port, signal)
            );
          },
          onFallback: this.deps.onProxyFailed,
        }),
      );
    }
    await this.proxies.get(machineId);
    return own;
  }
}

const ERR_ABORTED = -3;

const originOf = (port: number): string => `http://127.0.0.1:${port}`;

const sessionOf = (machineId: string): Session =>
  session.fromPartition(`persist:machine-${machineId}`);

async function cookieOf(own: Session): Promise<string | null> {
  const [cookie] = await own.cookies.get({ name: REMOTE_SESSION_COOKIE });
  return cookie === undefined
    ? null
    : `${REMOTE_SESSION_COOKIE}=${cookie.value}`;
}

function mayDiscard(win: BrowserWindow): boolean {
  return (
    dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Close Without Saving', 'Keep Editing'],
      defaultId: 1,
      cancelId: 1,
      message: 'Close without saving your changes?',
    }) === 0
  );
}

export async function machineIdentity(
  localPort: number,
): Promise<MachineIdentity> {
  const response = await fetch(
    `${originOf(localPort)}${MACHINE_ROUTE_IDENTITY}`,
    { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: 'error' },
  );
  if (!response.ok) {
    throw new Error(`answered ${response.status}`);
  }
  return (await response.json()) as MachineIdentity;
}

/** The machine's own port here, so its page finds its drafts again; the next free one when it is taken. */
export async function freePortFor(machineId: string): Promise<number> {
  const first = [...machineId].reduce(
    (hash, char) => (hash * 31 + char.charCodeAt(0)) % PORTS,
    0,
  );
  for (let step = 0; step < PORTS; step += 1) {
    const port = FIRST_PORT + ((first + step) % PORTS);
    if (await isFree(port)) {
      return port;
    }
  }
  throw new Error('no free port on this Mac for the machine');
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => {
      probe.close(() => resolve(true));
    });
  });
}
