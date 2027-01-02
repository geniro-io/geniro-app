import { BrowserWindow, dialog, type Session, session } from 'electron';

import type { Machine } from '../../shared/machines';
import {
  REMOTE_ROUTE_SESSION,
  REMOTE_SESSION_COOKIE,
} from '../../shared/remote';
import type { EgressProxy } from '../browser/egress-proxy';
import { raiseWindow, showWindow } from '../headless';
import { installSessionProxy } from '../network-lockdown';
import { siteAdmitted } from '../plugin-site-admission';
import { SAVE_EDITS_TIMEOUT_MS } from '../unsaved-edits';
import { readSession } from './machine-answers';
import type { HeldSession } from './machine-connection';
import { markMachineContents } from './own-windows';

const REQUEST_TIMEOUT_MS = 10_000;
const COOKIE_LIFE_S = 365 * 24 * 60 * 60;
const RELOAD_AFTER_FAILURE_MS = 3_000;
/** How long a quit waits for a page to put its drafts away. */
const CLOSE_WAIT_MS = 2_000;
/** A page saves its edits as it is asked, and is asked again until they are saved. */
const ASK_AGAIN_MS = 300;
/** What a page hears before it unloads, sent without unloading it: true while its edits are not saved. */
const ASK_UNSAVED_EDITS = `(() => {
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
})()`;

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
  /** Machines whose page still stands where another sign-in was. */
  private readonly signedInAnew = new Set<string>();

  constructor(private readonly deps: MachineWindowsDeps) {}

  async open(
    machine: Machine,
    localPort: number,
    signal: AbortSignal,
  ): Promise<void> {
    signal.throwIfAborted();
    const origin = originOf(localPort);
    const known = this.windows.get(machine.id);
    if (known !== undefined && !known.win.isDestroyed()) {
      if (this.signedInAnew.delete(machine.id) || known.origin !== origin) {
        known.origin = origin;
        await known.win.loadURL(origin);
      }
      raiseWindow(known.win);
      return;
    }
    this.signedInAnew.delete(machine.id);
    const own = await this.preparedSession(machine.id);
    signal.throwIfAborted();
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
    markMachineContents(win.webContents);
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
    const proxy = this.proxies.get(machineId);
    this.proxies.delete(machineId);
    void proxy?.then((started) => started?.close());
  }

  /**
   * Whether the app may quit. Each page is given time to save its edits; about
   * those that stay unsaved the user is asked, and may go on editing. No window
   * closes here: one of them may still keep the app open.
   */
  async mayLeave(): Promise<boolean> {
    const wins = [...this.windows.values()].map(({ win }) => win);
    const unsaved = await Promise.all(wins.map((win) => keepsUnsaved(win)));
    return wins.every((win, index) => {
      if (!unsaved[index] || win.isDestroyed()) {
        return true;
      }
      showWindow(win);
      return mayDiscard(win);
    });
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

  async held(
    machineId: string,
    localPort: number,
  ): Promise<HeldSession | null> {
    const token = await tokenOf(sessionOf(machineId));
    if (token === null) {
      return null;
    }
    const response = await fetch(
      `${originOf(localPort)}${REMOTE_ROUTE_SESSION}`,
      {
        headers: { cookie: cookieWith(token) },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    ).catch((error: unknown) => {
      throw new Error('This machine stopped answering. Try again.', {
        cause: error,
      });
    });
    if (!response.ok) {
      throw new Error('This machine stopped answering. Try again.');
    }
    const { paired, owner } = readSession(await response.text());
    return { token, accepted: paired && owner === true };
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
    this.signedInAnew.add(machineId);
  }

  /** The page's own data stays: only what signs it in goes. */
  async signOut(machineId: string): Promise<void> {
    await sessionOf(machineId).clearStorageData({ storages: ['cookies'] });
  }

  async forget(machineId: string): Promise<void> {
    await sessionOf(machineId).clearStorageData();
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
            const token = await tokenOf(own);
            return (
              origin !== undefined &&
              token !== null &&
              siteAdmitted(
                origin,
                { cookie: cookieWith(token) },
                host,
                port,
                signal,
              )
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

const cookieWith = (token: string): string =>
  `${REMOTE_SESSION_COOKIE}=${token}`;

async function tokenOf(own: Session): Promise<string | null> {
  const [cookie] = await own.cookies.get({ name: REMOTE_SESSION_COOKIE });
  return cookie?.value ?? null;
}

/** Whether a page still holds edits after the time to save them; one that never answers holds none. */
async function keepsUnsaved(win: BrowserWindow): Promise<boolean> {
  let unsaved = false;
  let giveUp: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    giveUp = setTimeout(resolve, SAVE_EDITS_TIMEOUT_MS, null);
  });
  while (!win.isDestroyed()) {
    const answer: unknown = await Promise.race([
      late,
      win.webContents.executeJavaScript(ASK_UNSAVED_EDITS).catch(() => false),
    ]);
    if (answer === null) {
      break;
    }
    unsaved = answer === true;
    if (!unsaved) {
      break;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, ASK_AGAIN_MS);
    });
  }
  clearTimeout(giveUp);
  return unsaved;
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
