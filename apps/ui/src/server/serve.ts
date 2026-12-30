import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { BackgroundWork } from '../main/background-work';
import {
  DaemonMigrationFailedError,
  DaemonSupervisor,
} from '../main/daemon-supervisor';
import { installFetchDispatcher } from '../main/fetch-dispatcher';
import { pushFirstAccountReading } from '../main/first-account-reading';
import { registerIpc } from '../main/ipc';
import { hideDataFolder } from '../main/key-files';
import {
  askDaemon,
  MAIN_TOKEN_HEADER,
} from '../main/machine-chats/daemon-json';
import {
  readErased,
  readForgotten,
  readLaunch,
  readUnended,
} from '../main/machines/machine-answers';
import { daemonKeyring } from '../main/machines/own-server/keyring';
import { SshWay } from '../main/machines/own-server/ssh-way';
import { AccessKeys } from '../main/remote/access-keys';
import {
  AccessKeysService,
  apiGateOf,
} from '../main/remote/access-keys.service';
import { RemoteAccess } from '../main/remote/remote-access';
import { searchConfigOf } from '../main/search-config-push';
import searchModelManifest from '../main/search-model/search-model.manifest.json';
import { SearchModelService } from '../main/search-model/search-model.service';
import {
  onSettingsWritten,
  readSettings,
  stampFollowSince,
  updateSettings,
} from '../main/settings';
import { migrateSettingsFile } from '../main/settings-migrations';
import { SettingsPushes } from '../main/settings-pushes';
import { settingsWritten } from '../main/settings-written';
import { speechConfigOf } from '../main/speech-config-push';
import { flushMainLogs, reportMainLog } from '../main/window-diagnostics';
import { onKeptReasonsChanged } from '../main/worktree-service';
import type { DaemonHandle, UpdateState } from '../shared/contracts';
import { MACHINE_PROTOCOL, type MachineIdentity } from '../shared/machines';
import { registerServerChannels } from './channels';
import type { ServerConfig } from './config';
import { AuthorizedKeys } from './connect/authorized-keys';
import { hostKeyAt } from './connect/front-door';
import { Joining } from './connect/joining';
import { controlSocketPath, serveControl } from './control';
import { holdDataDir } from './data-lock';
import { adoptUserShell, serverDataDir, serverVersion } from './electron';
import { gitIdentityMissing } from './git-identity';
import { OwnIdentity } from './own-identity';
import { ServerUpdates } from './updates';

/** The daemon's own exit code for data it could not update; systemd does not restart on it. */
export const MIGRATION_EXIT_CODE = 78;

/** TWIN: `state` in `scripts/server/install.sh`. */
const UPDATES_DIR = '/var/lib/geniro';

/** How often a daemon that gave up is started again: nobody is here to press Retry. */
const DAEMON_WATCH_MS = 60_000;

/** Restarted within this after it made way, or it comes back by itself. */
const RESTARTED_WITHIN_MS = 5 * 60_000;

/** Tells the daemon it belongs to a server. TWIN: `windowless` in `apps/daemon/src/environments/environment.prod.ts`. */
const WINDOWLESS_ENV = 'GENIRO_WINDOWLESS';

const NOT_ON_A_SERVER = 'This works only in Geniro on a Mac.';

export interface RunningServer {
  stop: () => Promise<void>;
}

/** Runs Geniro without a window: the daemon, and the gateway a Mac and a phone reach it through. */
export async function serve(config: ServerConfig): Promise<RunningServer> {
  const dataDir = serverDataDir();
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  hideDataFolder(dataDir);
  // Before a byte in it is read or written: one Geniro to a folder.
  const letGoOfData = holdDataDir(dataDir);
  adoptUserShell();
  process.env[WINDOWLESS_ENV] = '1';
  installFetchDispatcher();
  migrateSettingsFile(dataDir);
  if (!readSettings().onboardingComplete) {
    updateSettings({ onboardingComplete: true });
  }
  stampFollowSince();

  let problem: string | null = 'Geniro is starting.';
  const report = (
    level: 'info' | 'warn' | 'error',
    message: string,
    source: string,
  ): void => {
    void reportMainLog(supervisor.getHandle(), level, message, { source });
  };

  const background = new BackgroundWork({
    handle: () => supervisor.getHandle(),
    report,
    windowless: true,
  });
  const daemonCameUp = (handle: DaemonHandle): void => {
    pushes.pushAll(handle, readSettings());
    void pushFirstAccountReading(handle, readSettings());
    void flushMainLogs(handle);
    learnOwnId();
    background.daemonCameUp(handle);
  };
  let needsGitIdentity = await gitIdentityMissing();
  /** Asked again while it is missing, so the word of it goes away soon after the owner sets it. */
  const askGitIdentity = (): void => {
    if (needsGitIdentity) {
      void gitIdentityMissing().then((missing) => {
        needsGitIdentity = missing;
      });
    }
  };
  const learnOwnId = (): void => {
    own.learn().then(
      (learned) => {
        if (learned) {
          problem = null;
        }
      },
      (error: unknown) => {
        problem = 'Geniro could not read its own data. It tries again.';
        report(
          'error',
          `could not read its own id: ${String(error)}`,
          'server',
        );
      },
    );
  };
  const supervisor = new DaemonSupervisor({
    idleExitMs: null,
    resolveEntry: () => DAEMON_ENTRY,
    onStarted: daemonCameUp,
    log: (level, message) => report(level, message, 'daemon-supervisor'),
  });
  const own = new OwnIdentity(() => supervisor.getHandle(), readGeniroId);
  const pushes = new SettingsPushes({
    report: (source, message) => report('warn', message, source),
    searchConfig: () => {
      const { sources, chatWindowDays } = readSettings().semanticSearch;
      return searchConfigOf({
        switchOn: false,
        sources,
        chatWindowDays,
        model: null,
        pendingModel: null,
        onBattery: false,
      });
    },
    speechConfig: () => speechConfigOf('off', null),
  });
  const effects = pushes.effects();
  onSettingsWritten((settings) => {
    settingsWritten(settings, {
      windows: () => [],
      handle: () => supervisor.getHandle(),
      reportAnnounce: (message) =>
        report('warn', message, 'app-settings-announce'),
      effects,
    });
  });

  const apiKeys = new AccessKeys(join(dataDir, 'access-keys.json'));
  const apiGate = apiGateOf(apiKeys, supervisor, readSettings);
  let access: RemoteAccess | null = null;
  const registry = registerIpc({
    supervisor,
    updates: noUpdates,
    searchModel: new SearchModelService({
      manifest: searchModelManifest,
      modelsDir: () => join(dataDir, 'models'),
      systemVersion: '0',
      readSwitch: () => false,
      writeSwitch: () => undefined,
      download: refuseHere,
      pendingIndexComplete: async () => false,
      pushConfig: async () => true,
      broadcast: () => undefined,
      log: (level, message) => report(level, message, 'search-model'),
    }),
    terminals: noTerminals,
    remoteAccess: () => {
      if (access === null) {
        throw new Error('the gateway is not set up yet');
      }
      return access;
    },
    afterRestart: (handle) => {
      if (handle !== null) {
        daemonCameUp(handle);
      }
    },
    cardRuns: background.runStart,
    nudgeSchedules: () => background.nudgeSchedules(),
    nudgeAutopilot: () => background.nudgeAutopilot(),
    merger: () => background.merger,
    accessKeys: () => accessKeys,
  });
  registerServerChannels(registry, updateState, askGitIdentity);

  const accessKeys = new AccessKeysService(apiKeys, apiGate, {
    url: () => `http://127.0.0.1:${config.port}`,
    problem: () => null,
    sync: async () => undefined,
  });

  const identity = (): MachineIdentity | null => {
    const geniroId = own.current();
    askGitIdentity();
    return geniroId === null
      ? null
      : {
          geniroId,
          protocol: MACHINE_PROTOCOL,
          version: serverVersion(),
          needsGitIdentity,
        };
  };
  const gateway = new RemoteAccess({
    ipcRegistry: registry,
    daemonHandle: () => supervisor.getHandle(),
    userDataDir: dataDir,
    staticRoot: join(__dirname, '..', 'renderer'),
    readSettings: () => ({ remoteAccessEnabled: true }),
    gatewayOverrides: {
      preferredPort: config.port,
      server: {
        hostName: config.hostName,
        proxyHosts: config.proxyHosts,
        identity,
        api: apiGate,
      },
    },
  });
  access = gateway;
  onKeptReasonsChanged(() => gateway.keptWorktreesChanged());

  /** What the daemon takes from this service alone, never from a window or the gateway. */
  const askAsMain = async (
    method: 'GET' | 'DELETE',
    path: string,
  ): Promise<unknown> => {
    const handle = supervisor.getHandle();
    const token = supervisor.mainToken();
    if (handle === null || token === null) {
      throw new Error('Geniro is starting.');
    }
    return askDaemon(handle, method, path, undefined, {
      [MAIN_TOKEN_HEADER]: token,
    });
  };

  const keyring = daemonKeyring(supervisor);
  const joining = new Joining({
    keys: new AuthorizedKeys(),
    sshd: { hostKeyAt, way: (door) => new SshWay(door, keyring) },
    port: config.port,
    acceptCommand: (lineId) => `${GENIRO_COMMAND} accept ${lineId}`,
    requireReady: () => {
      if (identity() === null) {
        throw new Error(
          problem ?? 'Geniro is starting. Try again in a moment.',
        );
      }
    },
    signOut: (accessId) => gateway.revokeAccess(accessId),
    nobodyLeft: async () =>
      readForgotten(await askAsMain('DELETE', '/v1/machine-intake/logins')),
    eraseShared: async (accessId) =>
      readErased(
        await askAsMain(
          'DELETE',
          `/v1/machine-sync/homes${accessId === null ? '' : `?${new URLSearchParams({ access: accessId })}`}`,
        ),
      ),
    signedIn: () => gateway.owners(),
  });
  joining.start();

  /** The daemon ends as a restart does it, and nothing here starts it again. */
  const leave = async (): Promise<void> => {
    stopWork();
    // systemd starts the service again, should its installer never come to it.
    setTimeout(
      () => process.kill(process.pid, 'SIGTERM'),
      RESTARTED_WITHIN_MS,
    ).unref();
    await supervisor.stop('restart');
  };

  const control = await serveControl(controlSocketPath(dataDir), {
    status: () => ({
      identity: identity(),
      port: config.port,
      hostName: config.hostName,
      proxyHosts: config.proxyHosts,
      problem,
    }),
    code: () => {
      const { pairingCode, pairingCodeExpiresAt } = gateway.state();
      if (pairingCode === null) {
        throw new Error('Geniro is not listening yet.');
      }
      return { code: pairingCode, expiresAt: pairingCodeExpiresAt };
    },
    launch: async ({ runId, memberId, sessionId }) =>
      readLaunch(
        await askAsMain(
          'GET',
          `/v1/handoff/runs/${encodeURIComponent(runId)}/launch?${new URLSearchParams(
            {
              ...(memberId === null ? {} : { memberId }),
              ...(sessionId === null ? {} : { sessionId }),
            },
          )}`,
        ),
      ),
    updates: new ServerUpdates({
      version: serverVersion(),
      dir: UPDATES_DIR,
      isBusy: () => supervisor.isServingWork(),
      leave,
    }),
    pair: (label, asked) => {
      const access = joining.accessOf(asked);
      const identified = identity();
      if (identified === null) {
        throw new Error(
          problem ?? 'Geniro is starting. Try again in a moment.',
        );
      }
      return {
        ...identified,
        port: config.port,
        sessionToken: gateway.pairOverSsh(
          label.slice(0, 120) || 'Geniro app',
          access,
        ),
      };
    },
    keys: accessKeys,
    joining,
    signIns: {
      unended: async () =>
        readUnended(await askAsMain('GET', '/v1/machine-intake/unended')),
      dismiss: async (id) => {
        await askAsMain('DELETE', `/v1/machine-intake/unended/${id}`);
      },
    },
  });

  const stopWork = (): void => {
    clearInterval(watch);
    for (const stop of background.stops()) {
      stop();
    }
  };
  const stopAll = async (): Promise<void> => {
    joining.stop();
    stopWork();
    await new Promise<void>((resolve) => {
      control.close(() => resolve());
    });
    await gateway.stop();
    // Nobody quits a server: it goes down to come back, so the turns it cuts off go on by themselves.
    await supervisor.stop('restart');
    letGoOfData();
  };
  const watch = setInterval(() => {
    if (!supervisor.isConnected()) {
      supervisor.start().catch((error: unknown) => {
        problem = messageOf(error);
      });
      return;
    }
    if (own.current() === null) {
      learnOwnId();
    }
  }, DAEMON_WATCH_MS);

  background.start();
  await gateway.sync();
  const { listening, unavailableReason } = gateway.state();
  if (!listening) {
    await stopAll();
    throw new Error(
      `port ${config.port} cannot be used: ${unavailableReason ?? 'unknown'}. Set GENIRO_SERVER_PORT to a free one.`,
    );
  }
  try {
    await supervisor.start();
  } catch (error) {
    if (error instanceof DaemonMigrationFailedError) {
      await stopAll();
      throw error;
    }
    problem = messageOf(error);
    report('error', `the daemon did not start: ${problem}`, 'server');
  }
  return { stop: stopAll };
}

/** `apps/daemon` beside `apps/ui` in a checkout, `daemon` beside `ui` in an installed server. */
const DAEMON_ENTRY = join(
  __dirname,
  '..',
  '..',
  '..',
  'daemon',
  'dist',
  'main.js',
);

/** Beside `ui` in an installed server. */
const GENIRO_COMMAND = join(__dirname, '..', '..', '..', 'bin', 'geniro');

async function readGeniroId(handle: DaemonHandle): Promise<string> {
  const response = await fetch(
    `http://${handle.host}:${handle.port}/v1/profile-identity`,
    {
      headers: { authorization: `Bearer ${handle.token}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new Error(`answered ${response.status}`);
  }
  return ((await response.json()) as { id: string }).id;
}

function updateState(): UpdateState {
  return {
    channel: 'stable',
    heldBeta: null,
    phase: 'idle',
    version: null,
    progress: null,
    message: 'It follows the version of Geniro on your Mac.',
    failedPhase: null,
    currentVersion: serverVersion(),
    canInstall: false,
    lastFailure: null,
    environment: {
      os: process.platform,
      arch: process.arch,
      installPath: null,
      logPath: '',
    },
  };
}

async function refuseHere(): Promise<never> {
  throw new Error(NOT_ON_A_SERVER);
}

const refuseNow = (): never => {
  throw new Error(NOT_ON_A_SERVER);
};

/** A server follows its Mac (`updates.ts`): nothing here looks for a release. */
const noUpdates = {
  start: () => undefined,
  channelChanged: () => undefined,
  getState: updateState,
  check: async () => updateState(),
  install: refuseHere,
  relaunch: refuseNow,
};

/** The terminal panel belongs to a window on the same computer; no paired device reaches it. */
const noTerminals = {
  create: refuseNow,
  write: refuseNow,
  resize: refuseNow,
  ack: refuseNow,
  kill: refuseNow,
  disposeOwner: () => undefined,
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
