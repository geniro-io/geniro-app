import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DaemonHandle, DEFAULT_SETTINGS } from '../shared/contracts';

/**
 * The order the app starts, serves and leaves in, with every part it is made of
 * replaced by one that only says it was asked. What each part does is its own
 * spec's; what is lost when one of them moves or is forgotten is pinned here.
 */
const seen = vi.hoisted(() => {
  const said: string[] = [];
  const say = (what: string) => (): void => {
    said.push(what);
  };
  /** A part whose methods say `<name>.<method>`; each may answer something. */
  const part = (
    name: string,
    methods: Record<string, unknown>,
  ): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(methods).map(([method, answer]) => [
        method,
        (...args: unknown[]) => {
          const first = args[0];
          said.push(
            typeof first === 'string' || typeof first === 'boolean'
              ? `${name}.${method}(${first})`
              : `${name}.${method}`,
          );
          return typeof answer === 'function'
            ? (answer as (...given: unknown[]) => unknown)(...args)
            : answer;
        },
      ]),
    );
  const classOf = (name: string, methods: Record<string, unknown>) =>
    function Part(this: object, options: unknown) {
      Object.assign(this, part(name, methods));
      state.made[name] = options;
    };
  const state = {
    userData: '',
    hasLock: true,
    ready: Promise.withResolvers<void>(),
    listeners: new Map<string, (...args: unknown[]) => unknown>(),
    made: {} as Record<string, unknown>,
    /** Whether the windows of the servers may go. */
    mayLeaveServers: true,
  };
  return { said, say, part, classOf, state };
});

vi.mock('electron', () => {
  const contents = {
    on: vi.fn(),
    once: vi.fn(),
    send: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    getURL: () => 'file:///index.html',
    session: {},
  };
  class BrowserWindow {
    webContents = contents;
    on = vi.fn();
    loadFile = vi.fn(async () => undefined);
    isDestroyed = (): boolean => false;
    constructor() {
      seen.said.push('window');
    }
    static getAllWindows = (): BrowserWindow[] => [];
  }
  return {
    app: {
      isPackaged: false,
      commandLine: { appendSwitch: vi.fn() },
      setName: vi.fn(),
      setAboutPanelOptions: vi.fn(),
      setPath: vi.fn(),
      setActivationPolicy: vi.fn(),
      getVersion: () => '1.0.0',
      getAppPath: () => seen.state.userData,
      getPath: () => seen.state.userData,
      getSystemLocale: () => 'en-US',
      isReady: () => false,
      whenReady: () => seen.state.ready.promise,
      requestSingleInstanceLock: () => seen.state.hasLock,
      on: (event: string, listener: (...args: unknown[]) => unknown) =>
        seen.state.listeners.set(event, listener),
      quit: seen.say('app.quit'),
      relaunch: seen.say('app.relaunch'),
    },
    BrowserWindow,
    dialog: {},
    nativeImage: {},
    powerMonitor: { on: vi.fn(), isOnBatteryPower: () => false },
    powerSaveBlocker: {},
    session: { defaultSession: { extensions: { loadExtension: vi.fn() } } },
    shell: {},
    systemPreferences: {},
  };
});

vi.mock('./app-menu', () => ({
  installApplicationMenu: seen.say('menu'),
  sendPageChord: vi.fn(),
  showInMainWindow: vi.fn(),
}));
vi.mock('./artifact-frame-navigation', () => ({
  guardArtifactFrameNavigations: vi.fn(),
}));
vi.mock('./artifact-preview', () => ({
  renderArtifactPreview: vi.fn(),
  renderPluginPicture: vi.fn(),
}));
vi.mock('./autopilot-conductor', () => ({
  AutopilotConductor: seen.classOf('autopilot', {
    start: undefined,
    stop: undefined,
    nudge: undefined,
  }),
}));
vi.mock('./browser/browser-service', () => ({
  BrowserService: seen.classOf('browser', { shutdown: undefined }),
}));
vi.mock('./browser/browser-sessions', () => ({
  chatPartitionDir: vi.fn(),
  runStillExists: vi.fn(),
  sweepOrphanedBrowserPartitions: async () => {
    seen.said.push('browser jars swept');
    return [];
  },
}));
vi.mock('./browser/browser-proxies', () => ({
  BrowserProxies: seen.classOf('browser proxies', { close: undefined }),
}));
vi.mock('./code-stamp', () => ({ sweepCodeStampLeftovers: vi.fn() }));
vi.mock('./context-menu', () => ({ installContextMenu: vi.fn() }));
vi.mock('./daemon-keepalive', () => ({
  DaemonKeepAlive: seen.classOf('keepAlive', {
    onTaskChanged: undefined,
    useDaemon: undefined,
    hold: undefined,
    setArmed: undefined,
    dispose: undefined,
  }),
}));
vi.mock('./daemon-ready-notify', () => ({
  notifyDaemonMigrating: vi.fn(),
  notifyDaemonReady: seen.say('window told of the daemon'),
}));
vi.mock('./daemon-supervisor', () => ({
  DaemonMigrationFailedError: class extends Error {},
  DaemonSupervisor: seen.classOf('daemon', {
    start: async () => undefined,
    stop: async () => undefined,
    getHandle: null,
  }),
}));
vi.mock('./fetch-dispatcher', () => ({
  installFetchDispatcher: () => {
    seen.said.push('fetch dispatcher');
    return null;
  },
}));
vi.mock('./first-account-reading', () => ({
  pushFirstAccountReading: seen.say('accounts pushed'),
}));
vi.mock('./ipc', () => ({
  registerIpc: () => {
    seen.said.push('ipc');
    return {};
  },
}));
vi.mock('./keep-awake', () => ({
  KeepAwake: seen.classOf('keepAwake', {
    setEnabled: undefined,
    poke: undefined,
    dispose: undefined,
  }),
}));
vi.mock('./line-measurement-flush', () => ({
  flushWindowsThen: async (
    _windows: unknown,
    _handle: unknown,
    then: () => unknown,
  ) => {
    seen.said.push('line measurements flushed');
    return then();
  },
}));
vi.mock('./machine-links-push', () => ({
  MachineLinksPush: seen.classOf('machine links', { push: undefined }),
}));
vi.mock('./machine-code/code-door', () => ({
  CodeDoor: seen.classOf('code door', {
    open: () => new Promise(() => {}),
    close: undefined,
    port: null,
  }),
}));
vi.mock('./machines/machine-windows', () => ({
  MachineWindows: seen.classOf('machineWindows', {
    mayLeave: async () => seen.state.mayLeaveServers,
    shutdown: async () => undefined,
  }),
}));
vi.mock('./machines/machines.service', () => ({
  MachinesService: seen.classOf('machines', {
    start: undefined,
    stop: undefined,
    checkNow: undefined,
    links: [],
  }),
}));
vi.mock('./microphone-access', () => ({
  applyFakeMicrophone: vi.fn(),
  askMicrophoneAccess: vi.fn(),
  installMicrophonePermission: vi.fn(),
  MICROPHONE_SETTINGS_URL: '',
  readFakeMicrophone: vi.fn(),
}));
vi.mock('./native-appearance', () => ({
  applyTheme: seen.say('theme'),
  resolvedTheme: () => 'light',
  watchSystemAppearance: vi.fn(),
}));
vi.mock('./navigation-policy', () => ({ pinTopFrame: vi.fn() }));
vi.mock('./network-lockdown', () => ({
  applyNetworkLockdownSwitches: seen.say('network lockdown'),
  installSessionProxy: async () => {
    seen.said.push('window proxy');
    return { close: seen.say('window proxy closed') };
  },
  installWebContentsLockdown: vi.fn(),
  refuseClientCertificates: vi.fn(),
}));
vi.mock('./notifications/dock-badge', () => ({
  dockBadge: { set: vi.fn(), refresh: vi.fn() },
}));
vi.mock('./notifications/notifications.service', () => ({
  NotificationService: seen.classOf('notifications', {}),
}));
vi.mock('./process-path', () => ({ adoptLoginShellPath: vi.fn() }));
vi.mock('./pull-request-follow-watcher', () => ({
  PullRequestFollowWatcher: seen.classOf('followed pull requests', {
    start: undefined,
    stop: undefined,
    tick: undefined,
  }),
}));
vi.mock('./pull-request-merge', () => ({
  PullRequestMerger: seen.classOf('merger', {}),
}));
vi.mock('./pull-request-merge-watcher', () => ({
  PullRequestMergeWatcher: seen.classOf('merge watcher', {
    start: undefined,
    stop: undefined,
    sweepIfStale: undefined,
    sweepAgain: undefined,
  }),
}));
vi.mock('./pull-request-state-watcher', () => ({
  PullRequestStateWatcher: seen.classOf('pull request states', {
    start: undefined,
    stop: undefined,
    tick: undefined,
  }),
}));
vi.mock('./remote/access-keys', () => ({
  AccessKeys: seen.classOf('keys', {}),
}));
vi.mock('./remote/access-keys.service', () => ({
  AccessKeysService: seen.classOf('keysService', {}),
  apiGateOf: vi.fn(),
}));
vi.mock('./remote/local-api', () => ({
  LocalApi: seen.classOf('localApi', { sync: undefined, stop: undefined }),
}));
vi.mock('./remote/remote-access', () => ({
  RemoteAccess: seen.classOf('gateway', {
    sync: async () => undefined,
    stop: async () => undefined,
  }),
}));
vi.mock('./schedule-conductor', () => ({
  ScheduleConductor: seen.classOf('schedules', {
    start: undefined,
    stop: undefined,
    tick: undefined,
  }),
}));
vi.mock('./search-model/search-model.service', () => ({
  SearchModelService: seen.classOf('searchModel', {
    start: async () => undefined,
    daemonModels: { model: null, pendingModel: null },
  }),
}));
vi.mock('./settings', () => ({
  onSettingsWritten: vi.fn(),
  readSettings: () => {
    seen.said.push('settings read');
    return DEFAULT_SETTINGS;
  },
  rememberMergeMethod: vi.fn(),
  stampFollowSince: seen.say('follow stamped'),
  updateSettings: vi.fn(),
}));
vi.mock('./settings-migrations', () => ({
  migrateSettingsFile: () => {
    seen.said.push('settings migrated');
    return null;
  },
}));
vi.mock('./settings-pushes', () => ({
  SettingsPushes: class {
    search = {};
    speech = {};
    effects = (): [] => [];
    pushAll = seen.say('settings pushed');
  },
}));
vi.mock('./speech-model/speech-model.service', () => ({
  SpeechModelService: seen.classOf('speechModel', {
    start: async () => undefined,
    modelDir: null,
  }),
}));
vi.mock('./terminal-sessions', () => ({
  TerminalSessions: seen.classOf('terminals', { disposeAll: undefined }),
}));
vi.mock('./thread-start-conductor', () => ({
  ThreadStartConductor: seen.classOf('manager starts', {
    start: undefined,
    stop: undefined,
  }),
}));
vi.mock('./uncaught-error-report', () => ({ reportUncaughtErrors: vi.fn() }));
vi.mock('./unsaved-edits', () => ({
  discardEditsQuestion: vi.fn(),
  editsSettled: async () => {
    seen.said.push('edits settled');
    return true;
  },
}));
vi.mock('./update-service', () => ({
  createUpdateService: () =>
    seen.part('updates', {
      start: undefined,
      stop: undefined,
      restoreLastAttempt: undefined,
      sweepDebris: undefined,
      hasStagedUpdate: false,
    }),
}));
vi.mock('./window-diagnostics', () => ({
  describeLoadFailure: vi.fn(),
  flushMainLogs: seen.say('log flushed'),
  isRealLoadFailure: vi.fn(),
  reportMainLog: vi.fn(),
  shouldReloadAfterRendererGone: vi.fn(),
}));
vi.mock('./worktree-service', () => ({
  onKeptReasonsChanged: vi.fn(),
  prepareFireWorktree: vi.fn(),
  prepareWorktree: vi.fn(),
  pruneDeletedCardWorktree: vi.fn(),
  pruneFireWorktree: vi.fn(),
  pruneWorktreeForTask: vi.fn(),
  readFireRegistry: () => [],
  reapFinishedWorktrees: async () => {
    seen.said.push('worktrees reaped');
    return { removed: [], kept: [] };
  },
  settleFinishedWorktree: vi.fn(),
  settleFireWorktree: vi.fn(),
}));

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 1,
  token: 'token',
  version: '1.0.0',
  startedAt: '2026-12-29T00:00:00.000Z',
};

/** What was said since the last look, settings reads left out: they are many and change nothing. */
function said(): string[] {
  return seen.said.splice(0).filter((what) => what !== 'settings read');
}

async function launched(): Promise<void> {
  await import('./index');
  seen.state.ready.resolve();
  await vi.waitFor(() => expect(seen.said).toContain('daemon.start'));
}

beforeEach(() => {
  vi.resetModules();
  // Electron's own, which this suite's Electron-as-node does not have.
  process.getSystemVersion = () => '26.0';
  vi.stubEnv('GENIRO_UI_USER_DATA', undefined);
  vi.stubEnv('ELECTRON_RENDERER_URL', undefined);
  seen.said.length = 0;
  seen.state.userData = mkdtempSync(join(tmpdir(), 'main-boot-'));
  seen.state.hasLock = true;
  seen.state.ready = Promise.withResolvers<void>();
  seen.state.listeners.clear();
});

afterEach(() => {
  Reflect.deleteProperty(process, 'getSystemVersion');
  vi.unstubAllEnvs();
});

describe('the app’s start', () => {
  it('reads no settings before they are migrated, and starts nothing before it is ready', async () => {
    await import('./index');
    expect(seen.said).not.toContain('settings read');
    expect(said()).toEqual([
      'network lockdown',
      'fetch dispatcher',
      'keepAlive.onTaskChanged',
    ]);

    seen.state.ready.resolve();
    await vi.waitFor(() => expect(seen.said).toContain('settings read'));
    expect(seen.said.indexOf('settings migrated')).toBeLessThan(
      seen.said.indexOf('settings read'),
    );
  });

  it('answers the window and starts every loop before the window and the daemon', async () => {
    await launched();

    expect(said()).toEqual([
      'network lockdown',
      'fetch dispatcher',
      'keepAlive.onTaskChanged',
      'settings migrated',
      'follow stamped',
      'theme',
      `keepAwake.setEnabled(${DEFAULT_SETTINGS.preventSleepWhileWorking})`,
      'menu',
      'ipc',
      'gateway.sync',
      'machines.start',
      'code door.open',
      'localApi.sync',
      'updates.restoreLastAttempt',
      `updates.start(${DEFAULT_SETTINGS.checkForUpdates})`,
      'searchModel.start',
      'speechModel.start',
      'updates.sweepDebris',
      'autopilot.start',
      'manager starts.start',
      'schedules.start',
      'merge watcher.start',
      'pull request states.start',
      'followed pull requests.start',
      'window proxy',
      'window',
      'daemon.start',
    ]);
  });

  it('a second launch leaves the first one alone', async () => {
    seen.state.hasLock = false;
    await import('./index');
    seen.state.ready.resolve();
    await seen.state.ready.promise;

    expect(said()).toEqual([
      'network lockdown',
      'fetch dispatcher',
      'keepAlive.onTaskChanged',
      'app.quit',
    ]);
  });
});

describe('a daemon that came up', () => {
  it('is given the settings before anything is asked of it, and the unattended work goes on', async () => {
    await launched();
    said();

    const { onStarted } = seen.state.made.daemon as {
      onStarted: (handle: DaemonHandle) => void;
    };
    onStarted(HANDLE);

    expect(said().filter((what) => what !== 'daemon.getHandle')).toEqual([
      'window told of the daemon',
      'browser jars swept',
      'settings pushed',
      'machines.links',
      'code door.port',
      'machine links.push',
      'accounts pushed',
      'log flushed',
      'worktrees reaped',
      'schedules.tick',
      'pull request states.tick',
      'followed pull requests.tick',
      'keepAwake.poke',
    ]);
  });

  it('coming back to the window looks for merges', async () => {
    await launched();
    said();

    seen.state.listeners.get('browser-window-focus')?.();

    expect(said()).toEqual(['merge watcher.sweepIfStale']);
  });
});

describe('a quit', () => {
  it('stops every loop, then the daemon as a quit, and only then leaves', async () => {
    await launched();
    said();

    seen.state.listeners.get('before-quit')?.({ preventDefault: vi.fn() });
    await vi.waitFor(() => expect(seen.said).toContain('app.quit'));

    expect(said()).toEqual([
      'edits settled',
      'machineWindows.mayLeave',
      'updates.stop',
      'machineWindows.shutdown',
      'autopilot.stop',
      'manager starts.stop',
      'schedules.stop',
      'merge watcher.stop',
      'pull request states.stop',
      'followed pull requests.stop',
      'keepAlive.dispose',
      'keepAwake.dispose',
      'terminals.disposeAll',
      'browser.shutdown',
      'browser proxies.close',
      'window proxy closed',
      'line measurements flushed',
      'daemon.stop(quit)',
      'gateway.stop',
      'localApi.stop',
      'code door.close',
      'machines.stop',
      'app.quit',
    ]);
  });

  it('tears nothing down while edits in the window of a server keep it', async () => {
    await launched();
    said();
    seen.state.mayLeaveServers = false;
    const quit = () =>
      seen.state.listeners.get('before-quit')?.({ preventDefault: vi.fn() });

    quit();
    await vi.waitFor(() =>
      expect(seen.said).toContain('machineWindows.mayLeave'),
    );
    expect(said()).toEqual(['edits settled', 'machineWindows.mayLeave']);

    seen.state.mayLeaveServers = true;
    quit();
    await vi.waitFor(() => expect(seen.said).toContain('app.quit'));
  });
});
