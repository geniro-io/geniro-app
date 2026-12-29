/**
 * What `electron` is in the server build (`vite.server.config.mts` aliases the
 * module here): paths and versions for real, and for everything that needs the
 * Mac's own screen a refusal that says so. The app's main process is reused as
 * it is; a name it imports that is missing here fails the build.
 */
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

const NEEDS_A_MAC =
  'This needs Geniro on a Mac: this one runs without a window.';

export function serverDataDir(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.GENIRO_SERVER_DATA?.trim() ||
    join(
      env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share'),
      'geniro',
    )
  );
}

/** Written in by `vite.server.config.mts`. */
export function serverVersion(): string {
  return process.env.GENIRO_BUILD_VERSION ?? 'dev';
}

function refuse(): never {
  throw new Error(NEEDS_A_MAC);
}

const noop = (): void => undefined;

export const app = {
  isPackaged: true,
  runningUnderARM64Translation: false,
  dock: undefined,
  getPath: (name: string): string =>
    name === 'userData' ? serverDataDir() : refuse(),
  getAppPath: (): string => join(__dirname, '..'),
  getVersion: serverVersion,
  getName: (): string => 'Geniro',
  getSystemLocale: (): string => Intl.DateTimeFormat().resolvedOptions().locale,
  setBadgeCount: (): boolean => false,
  focus: noop,
  quit: refuse,
  relaunch: refuse,
  on: noop,
};

/** No window ever exists here, so what is sent to every window goes nowhere. */
export class BrowserWindow {
  static getAllWindows(): BrowserWindow[] {
    return [];
  }

  static getFocusedWindow(): null {
    return null;
  }

  static fromWebContents(): null {
    return null;
  }

  constructor() {
    refuse();
  }
}

export class WebContentsView {
  constructor() {
    refuse();
  }
}

export class Notification {
  static isSupported(): boolean {
    return false;
  }

  constructor() {
    refuse();
  }
}

/** The channels are answered through the `IpcRegistry` alone: there is no renderer beside this process. */
export const ipcMain = { handle: noop, on: noop };

/** Read on a Mac alone (`main/system-clock.ts`). */
export const systemPreferences = undefined;

export const nativeTheme = {
  themeSource: 'system',
  shouldUseDarkColors: false,
  on: noop,
};

export const dialog = {
  showOpenDialog: refuse,
  showSaveDialog: refuse,
  showMessageBox: refuse,
};
export const shell = {
  openExternal: refuse,
  openPath: refuse,
  showItemInFolder: refuse,
};
export const session = {
  get defaultSession(): never {
    return refuse();
  },
  fromPartition: refuse,
};
export const webContents = {
  getAllWebContents: () => [],
  fromId: () => undefined,
};
export const Menu = { buildFromTemplate: refuse, setApplicationMenu: noop };
export const clipboard = { writeText: refuse, readText: refuse };

/** systemd starts a service with no SHELL unless its user has one; the PATH is read from it. */
export function adoptUserShell(env: NodeJS.ProcessEnv = process.env): void {
  env.SHELL ||= userInfo().shell ?? '/bin/sh';
}
