import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { dialog, type WebContents } from 'electron';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ZodError } from 'zod';

import {
  DEFAULT_RESOURCE_ALERTS,
  IPC,
  type Settings,
} from '../shared/contracts';
import { type RemoteAccessState, TUNNEL_OFF } from '../shared/remote';
import { SERVICE_UNREACHABLE } from '../shared/service-words';
import type { DaemonSupervisor } from './daemon-supervisor';
import type * as gitChangesModule from './git-changes';
import { lineMeasurementFlush } from './line-measurement-flush';
import { markMachineContents } from './machines/own-windows';
import { appPermissionAnswer } from './notifications/notification-permission';
import type { PullRequestMerger } from './pull-request-merge';
import { answerRemotely, REMOTE_ANSWER_GRACE_MS } from './remote/after-answer';
import type { RemoteAccess } from './remote/remote-access';
import { asRemoteCaller } from './remote/remote-caller';
import type * as taskRunStartModule from './task-run-start';
import type { RunStartDeps } from './task-run-start';
import { unsavedEdits } from './unsaved-edits';
import type * as worktreeServiceModule from './worktree-service';

type IpcHandler = (event: unknown, ...args: unknown[]) => unknown;

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, IpcHandler>();
  // TWO windows, so "told the caller" and "told every window" are
  // distinguishable — with one open they look identical, which is exactly how
  // the caller-only send went unnoticed.
  const sendToWindow = vi.fn();
  const getAllWindows = vi.fn(() => [
    { isDestroyed: () => false, webContents: { id: 1, send: sendToWindow } },
    { isDestroyed: () => false, webContents: { id: 2, send: sendToWindow } },
  ]);
  // Spelled out rather than spread from DEFAULT_SETTINGS: this object is
  // built inside vi.hoisted(), which runs BEFORE module imports initialize —
  // referencing the import there throws at load.
  const settings: Settings = {
    settingsVersion: 0,
    onboardingComplete: false,
    onboardingProgress: null,
    featureGuideShown: false,
    mcpMigrationOffered: false,
    mcpMigrationDismissed: [],
    practice: {
      startedAt: null,
      steps: {},
      sample: {
        folder: null,
        runIds: [],
        groupIds: [],
        groupIdsAtStart: [],
        projectId: null,
        configIds: [],
        teamSlug: null,
      },
      outcome: 'open',
      panelHidden: false,
      offerShown: false,
      chipRemoved: false,
    },
    projectFolder: null,
    recentFolders: [],
    configDirs: {},
    recentConfigDirs: {},
    runConfigs: [],
    fastActions: [],
    configProfiles: [],
    machines: [],
    machineFiles: {},
    unendedSignIns: [],
    lastChatTarget: null,
    lastApprovalMode: null,
    lastModels: {},
    lastEfforts: {},
    lastContextWindows: {},
    lastAutoCompactPercent: null,
    lastAnalysisConfig: null,
    lastChangeChatApproval: null,
    lastMemoryTriage: null,
    lastBackgroundChoice: null,
    lastManagerConfig: null,
    lastModelParameters: {},
    cliPaths: {},
    checkForUpdates: true,
    updateChannel: 'stable',
    sidebarCollapsed: false,
    notificationsEnabled: true,
    notificationEvents: {
      question: true,
      approval: true,
      decision: true,
      finished: true,
      failed: true,
      monitor: false,
      plugin: true,
    },
    dockBadge: true,
    remoteAccessEnabled: true,
    sharing: {
      destinations: [],
      defaultDestinationId: null,
      agentsMayShare: false,
      autoRevokeAfterDays: null,
    },
    memory: { enabled: true, agentWrites: 'active', nativeMemoryOff: false },
    lessons: {
      mode: 'auto',
      reflector: null,
      checker: null,
    },
    suggestedReplies: { enabled: null, writer: null, chosen: null },
    knowledge: { enabled: true, agentWrites: 'review' },
    voiceInput: {
      mode: 'offer',
      language: 'auto',
      microphoneId: null,
      microphoneName: null,
      words: [],
      projectWords: true,
      sendAfterPause: false,
    },
    semanticSearch: {
      enabled: false,
      sources: { memory: true, knowledge: true, chats: true },
      chatWindowDays: null,
    },
    commitAttribution: {
      mode: 'coauthor',
      nameTemplate: '{name} ({team})',
      addressTemplate: '{member}.{team}@agents.geniro.io',
      agentTrailer: false,
    },
    resourceAlerts: {
      enabled: true,
      threadMemoryBytes: 8 * 1024 ** 3,
      growthBytesPerMinute: 1024 ** 3,
      minFreeDiskBytes: 10 * 1024 ** 3,
    },
    archiveRetentionDays: null,
    toolCallLogRetentionDays: 90,
    memoryAutoForgetAfterDays: null,
    memoryRemoveNotUseful: true,
    historyPageSize: 1000,
    lastSeenChangelogVersion: null,
    keptSessionIdleMinutes: 60,
    keptSessionLimit: null,
    agentsAtOnce: null,
    pullRequests: {
      autoFix: true,
      offSince: null,
      followSince: null,
      mergeMethods: {},
    },
    preventSleepWhileWorking: true,
    agentOptions: {},
    geniroTools: 'code',
    codeModeBridges: { files: false, shell: false, edits: false },
    collapseToolSteps: false,
    daemonInspect: false,
    customInstructions: '',
    commandCenterInstructions: '',
    replyLanguage: '',
    theme: 'system',
  };
  return {
    handlers,
    settings,
    sendToWindow,
    getAllWindows,
    fromWebContents: vi.fn((sender: unknown) =>
      sender === undefined ? null : { sender },
    ),
    applyTheme: vi.fn(() => 'light' as const),
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      handlers.set(channel, handler);
    }),
    readSettings: vi.fn((): Settings => settings),
    updateSettings: vi.fn((patch: Partial<Settings>): Settings => ({
      ...settings,
      ...patch,
    })),
    patchSettings: vi.fn((patch: Partial<Settings>): Settings => ({
      ...settings,
      ...patch,
    })),
    settingsHeld: vi.fn((): boolean => true),
    updateSettingsIfHeld: vi.fn((patch: Partial<Settings>): unknown => ({
      ok: true,
      settings: { ...settings, ...patch },
    })),
    readLinkedWorktrees: vi.fn(async (): Promise<string[]> => []),
    worktreesRoot: vi.fn(() => '/no/such/userData/worktrees'),
    getPath: vi.fn((_name: string) => '/no/such/userData'),
  };
});

vi.mock('electron', () => ({
  app: { getPath: mocks.getPath, getSystemLocale: () => 'en-US' },
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
  },
  ipcMain: { handle: mocks.handle },
  BrowserWindow: {
    getAllWindows: mocks.getAllWindows,
    fromWebContents: mocks.fromWebContents,
  },
}));
vi.mock('./cli-detect', () => ({ detectClis: vi.fn(() => []) }));
vi.mock('./native-appearance', () => ({ applyTheme: mocks.applyTheme }));
vi.mock('./settings', () => ({
  readSettings: mocks.readSettings,
  updateSettings: mocks.updateSettings,
  patchSettings: mocks.patchSettings,
  settingsHeld: mocks.settingsHeld,
  updateSettingsIfHeld: mocks.updateSettingsIfHeld,
}));
vi.mock('./git-changes', async (importOriginal) => ({
  ...(await importOriginal<typeof gitChangesModule>()),
  readLinkedWorktrees: mocks.readLinkedWorktrees,
}));
vi.mock('./worktree-service', async (importOriginal) => ({
  ...(await importOriginal<typeof worktreeServiceModule>()),
  worktreesRoot: mocks.worktreesRoot,
}));

const cardStarts = vi.hoisted(() => ({
  startCardPress: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock('./task-run-start', async (importOriginal) => ({
  ...(await importOriginal<typeof taskRunStartModule>()),
  startCardPress: cardStarts.startCardPress,
}));

import { registerIpc } from './ipc';
import type { MachinesService } from './machines/machines.service';
import type { SearchModelService } from './search-model/search-model.service';
import type { TerminalSessions } from './terminal-sessions';
import type { UpdateService } from './update-service';

const noTerminals = {} as TerminalSessions;

function handler(channel: string): IpcHandler {
  const registered = mocks.handlers.get(channel);
  if (!registered) {
    throw new Error(`missing handler ${channel}`);
  }
  return registered;
}

describe('registerIpc daemon configuration refresh', () => {
  const send = vi.fn();
  const toggleDevTools = vi.fn();
  const event = { sender: { send, toggleDevTools } };
  const restart = vi.fn(async () => ({
    host: '127.0.0.1',
    port: 4823,
    token: 'token',
    version: '1.0.0',
  }));
  const supervisor = {
    getHandle: vi.fn(() => null),
    isConnected: vi.fn(() => false),
    restart,
  } as unknown as DaemonSupervisor;
  const updateStart = vi.fn();
  const channelChanged = vi.fn();
  const searchModel = {
    setEnabled: vi.fn(async (enabled: boolean) => ({
      phase: enabled ? 'ready' : 'off',
      receivedBytes: 0,
      totalBytes: 0,
      reason: null as string | null,
      systemVersion: null,
      modelBytes: 0,
    })),
  };
  const updates = {
    start: updateStart,
    channelChanged,
    getState: vi.fn(),
    check: vi.fn(),
    install: vi.fn(),
  } as unknown as UpdateService;

  /** Each window's answer to a flush, held back while a test wants a flush to stay open. */
  const flushAnswers = { hold: false, requests: [] as string[] };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    flushAnswers.hold = false;
    flushAnswers.requests = [];
    // A window answers a flush at once, as a window holding nothing does, unless a test holds it.
    mocks.sendToWindow.mockImplementation((channel: string, value: unknown) => {
      if (channel !== IPC.onFlushLineMeasurements) {
        return;
      }
      flushAnswers.requests.push(String(value));
      if (!flushAnswers.hold) {
        queueMicrotask(() => {
          lineMeasurementFlush.acknowledge(1, String(value));
          lineMeasurementFlush.acknowledge(2, String(value));
        });
      }
    });
    registerIpc({
      supervisor,
      updates,
      searchModel: searchModel as unknown as SearchModelService,
      terminals: noTerminals,
    });
  });

  it('asks every window to post its line measurements before it restarts the daemon', async () => {
    flushAnswers.hold = true;
    const changed = handler(IPC.updateSettings)(event, { daemonInspect: true });
    await vi.waitFor(() => {
      expect(flushAnswers.requests).toHaveLength(2);
    });
    // The windows have not answered, so the daemon they post to is still the one running.
    await Promise.resolve();
    expect(restart).not.toHaveBeenCalled();

    const [requestId] = flushAnswers.requests;
    lineMeasurementFlush.acknowledge(1, requestId!);
    lineMeasurementFlush.acknowledge(2, requestId!);
    await changed;

    expect(restart).toHaveBeenCalledOnce();
  });

  it('writes a settings card only through the write that checks what it showed', async () => {
    const result = await handler(IPC.applySettingsChange)(event, {
      patch: { theme: 'dark' },
      expected: { theme: 'system' },
    });

    expect(mocks.updateSettingsIfHeld).toHaveBeenCalledWith(
      { theme: 'dark' },
      { theme: 'system' },
    );
    expect(result).toEqual({ ok: true, revision: expect.any(String) });
    expect(mocks.applyTheme).toHaveBeenCalledWith('dark');
  });

  it('answers a settings card whose field moved with the reason, and writes nothing', async () => {
    mocks.updateSettingsIfHeld.mockReturnValueOnce({
      ok: false,
      reason: 'changed',
    });

    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { theme: 'dark' },
        expected: { theme: 'system' },
      }),
    ).toEqual({
      ok: false,
      reason: 'changed',
      message: expect.any(String),
    });
    expect(mocks.applyTheme).not.toHaveBeenCalled();
  });

  it('refuses a settings card whose patch does not parse, before any write', async () => {
    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { cliPaths: {} },
        expected: {},
      }),
    ).toEqual({
      ok: false,
      reason: 'invalid',
      message: expect.any(String),
    });
    expect(mocks.updateSettingsIfHeld).not.toHaveBeenCalled();
  });

  it('writes a remembered pick of the new chat through the same check', async () => {
    const change = {
      patch: { lastModels: { claude: 'opus' }, configDirs: {} },
      expected: { lastModels: {}, configDirs: { claude: '/profiles/work' } },
    };

    expect(await handler(IPC.applySettingsChange)(event, change)).toMatchObject(
      {
        ok: true,
      },
    );
    expect(mocks.updateSettingsIfHeld).toHaveBeenCalledWith(
      change.patch,
      change.expected,
    );
  });

  it('switches search by meaning first, and writes the other fields only after the switch', async () => {
    const search = mocks.readSettings().semanticSearch;

    const result = await handler(IPC.applySettingsChange)(event, {
      patch: { theme: 'dark', semanticSearch: { ...search, enabled: true } },
      expected: { theme: 'system', semanticSearch: search },
    });

    expect(result).toEqual({ ok: true, revision: expect.any(String) });
    expect(searchModel.setEnabled).toHaveBeenCalledWith(true);
    expect(mocks.updateSettingsIfHeld).toHaveBeenCalledWith(
      { theme: 'dark' },
      { theme: 'system' },
    );
    expect(searchModel.setEnabled.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.updateSettingsIfHeld.mock.invocationCallOrder[0]!,
    );
  });

  it('writes no other field when the search-model download fails', async () => {
    const search = mocks.readSettings().semanticSearch;
    searchModel.setEnabled.mockResolvedValueOnce({
      phase: 'failed',
      receivedBytes: 0,
      totalBytes: 0,
      reason: 'network',
      systemVersion: null,
      modelBytes: 0,
    });

    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { theme: 'dark', semanticSearch: { ...search, enabled: true } },
        expected: { theme: 'system', semanticSearch: search },
      }),
    ).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'The network connection failed.',
    });
    expect(mocks.updateSettingsIfHeld).not.toHaveBeenCalled();
    expect(mocks.applyTheme).not.toHaveBeenCalled();
  });

  it('says search by meaning was already switched when a field moves during the download', async () => {
    const search = mocks.readSettings().semanticSearch;
    mocks.updateSettingsIfHeld.mockReturnValueOnce({
      ok: false,
      reason: 'changed',
    });

    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { theme: 'dark', semanticSearch: { ...search, enabled: true } },
        expected: { theme: 'system', semanticSearch: search },
      }),
    ).toEqual({
      ok: false,
      reason: 'changed',
      message: expect.stringContaining('already switched'),
    });
  });

  it('refuses a card whose field moved before the switch, switching nothing', async () => {
    const search = mocks.readSettings().semanticSearch;
    mocks.settingsHeld.mockReturnValueOnce(false);

    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { theme: 'dark', semanticSearch: { ...search, enabled: true } },
        expected: { theme: 'system', semanticSearch: search },
      }),
    ).toEqual({
      ok: false,
      reason: 'changed',
      message: expect.any(String),
    });
    expect(searchModel.setEnabled).not.toHaveBeenCalled();
    expect(mocks.updateSettingsIfHeld).not.toHaveBeenCalled();
  });
  it('refuses a search switch that moved since the card, and writes nothing', async () => {
    const search = mocks.readSettings().semanticSearch;

    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { theme: 'dark', semanticSearch: { ...search, enabled: true } },
        expected: {
          theme: 'system',
          semanticSearch: { ...search, enabled: true },
        },
      }),
    ).toEqual({
      ok: false,
      reason: 'changed',
      message: expect.any(String),
    });
    expect(searchModel.setEnabled).not.toHaveBeenCalled();
    expect(mocks.updateSettingsIfHeld).not.toHaveBeenCalled();
  });

  it('answers a failed search-model download as invalid, with the reason it gave', async () => {
    const search = mocks.readSettings().semanticSearch;
    searchModel.setEnabled.mockResolvedValueOnce({
      phase: 'failed',
      receivedBytes: 0,
      totalBytes: 0,
      reason: 'network',
      systemVersion: null,
      modelBytes: 0,
    });

    expect(
      await handler(IPC.applySettingsChange)(event, {
        patch: { semanticSearch: { ...search, enabled: true } },
        expected: { semanticSearch: search },
      }),
    ).toEqual({
      ok: false,
      reason: 'invalid',
      message: 'The network connection failed.',
    });
  });

  it('a page’s settings write never switches voice input: only main’s own switch does', async () => {
    const held = mocks.readSettings().voiceInput;
    await handler(IPC.updateSettings)(event, {
      voiceInput: { ...held, mode: 'on', language: 'ru' },
    });

    expect(mocks.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        voiceInput: { ...held, language: 'ru' },
      }),
    );
  });

  it('re-arms automatic update checks the moment the toggle is flipped', async () => {
    await handler(IPC.updateSettings)(event, { checkForUpdates: true });

    // Without this the switch only takes effect at the NEXT launch, so a user
    // who turns checking on is told nothing until they quit and reopen.
    expect(updateStart).toHaveBeenCalledWith(true);

    updateStart.mockClear();
    await handler(IPC.updateSettings)(event, { checkForUpdates: false });
    expect(updateStart).toHaveBeenCalledWith(false);

    // An unrelated setting must not restart the schedule — that would reset
    // the interval on every saved binary path.
    updateStart.mockClear();
    await handler(IPC.updateSettings)(event, { notificationsEnabled: false });
    expect(updateStart).not.toHaveBeenCalled();
  });

  it('re-reads the release feed when the update channel changes, and only then', async () => {
    await handler(IPC.updateSettings)(event, { updateChannel: 'beta' });
    expect(channelChanged).toHaveBeenCalledTimes(1);

    channelChanged.mockClear();
    await handler(IPC.updateSettings)(event, { notificationsEnabled: true });
    expect(channelChanged).not.toHaveBeenCalled();
  });

  it('tells the caller about a restart from Settings, which the supervisor’s onStarted does not cover', async () => {
    // The daemon keeps the sharing settings in memory only, so whoever pushes
    // them must hear about this restart too.
    const afterRestart = vi.fn();
    mocks.handlers.clear();
    registerIpc({
      supervisor,
      updates,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
      afterRestart,
    });

    await handler(IPC.updateSettings)(event, {
      cliPaths: { claude: '/bin/sh' },
    });

    expect(afterRestart).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token' }),
    );
  });

  it('restarts after CLI path settings change, but not unrelated settings', async () => {
    await handler(IPC.updateSettings)(event, {
      cliPaths: { claude: '/bin/sh' },
    });
    expect(restart).toHaveBeenCalledOnce();
    expect(mocks.sendToWindow).toHaveBeenCalledWith(
      IPC.onDaemonRestarted,
      expect.objectContaining({ token: 'token' }),
    );

    restart.mockClear();
    await handler(IPC.updateSettings)(event, { checkForUpdates: false });
    expect(restart).not.toHaveBeenCalled();
  });

  it('refuses a path no program runs at before it writes or restarts anything', async () => {
    mocks.updateSettings.mockClear();
    restart.mockClear();

    await expect(
      handler(IPC.updateSettings)(event, {
        cliPaths: { claude: '/opt/cla' },
      }),
    ).rejects.toThrow('/opt/cla is not a program Geniro can run');

    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(restart).not.toHaveBeenCalled();
  });

  it('saves one agent’s path while another’s saved program is gone', async () => {
    mocks.readSettings.mockReturnValueOnce({
      ...mocks.settings,
      cliPaths: { codex: '/gone/codex' },
    });

    await handler(IPC.updateSettings)(event, {
      cliPaths: { codex: '/gone/codex', claude: '/bin/sh' },
    });

    expect(restart).toHaveBeenCalledOnce();
  });

  it('keeps the search-by-meaning switch as main holds it when the page saves the sources or the window', async () => {
    mocks.readSettings.mockReturnValueOnce({
      ...mocks.settings,
      semanticSearch: {
        enabled: false,
        sources: { memory: true, knowledge: true, chats: true },
        chatWindowDays: null,
      },
    });

    await handler(IPC.updateSettings)(event, {
      semanticSearch: {
        enabled: true,
        sources: { memory: true, knowledge: false, chats: true },
        chatWindowDays: 30,
      },
    });

    expect(mocks.updateSettings).toHaveBeenCalledWith({
      semanticSearch: {
        enabled: false,
        sources: { memory: true, knowledge: false, chats: true },
        chatWindowDays: 30,
      },
    });
  });

  it('restarts after the daemon-inspector toggle, which only a new process can honour', async () => {
    await handler(IPC.updateSettings)(event, { daemonInspect: true });

    expect(mocks.updateSettings).toHaveBeenCalledWith({ daemonInspect: true });
    // Without the respawn the switch reads "on" while the running daemon has
    // no inspector — chrome://inspect finds nothing and the setting is a lie.
    expect(restart).toHaveBeenCalledOnce();

    restart.mockClear();
    await handler(IPC.updateSettings)(event, { daemonInspect: false });
    expect(restart).toHaveBeenCalledOnce();
  });

  it('applies a theme change to the OS at once, and does not respawn the daemon for it', async () => {
    await handler(IPC.updateSettings)(event, { theme: 'dark' });

    // Applied in MAIN, because this one write themes the OS chrome the app does
    // not paint AND — through `prefers-color-scheme` — the page itself. A
    // renderer that themed only itself would leave the traffic lights, the
    // context menu and the system dialogs on the other appearance. `applyTheme`
    // specifically: it also repaints the open window's own ground, which is a
    // construction option nothing else re-reads.
    expect(mocks.applyTheme).toHaveBeenCalledWith('dark');
    // Nothing about a theme rides the daemon's env or its launch flags, so a
    // respawn here would cost the user a running turn for a colour.
    expect(restart).not.toHaveBeenCalled();

    mocks.applyTheme.mockClear();
    await handler(IPC.updateSettings)(event, { notificationsEnabled: false });
    expect(mocks.applyTheme).not.toHaveBeenCalled();
  });

  it('refuses a theme the app does not ship', async () => {
    // ENUMERATED, unlike the CLI-vocabulary fields: a theme is a file this repo
    // ships, so a value outside the list names nothing that can be painted.
    await expect(
      handler(IPC.updateSettings)(event, { theme: 'solarized' }),
    ).rejects.toThrow();
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it('opens the folder picker as a sheet of the asking window', async () => {
    const owner = { close: vi.fn() };
    mocks.fromWebContents.mockReturnValueOnce(owner as never);
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({
      canceled: false,
      filePaths: ['/picked'],
    });

    await expect(handler(IPC.pickProjectFolder)(event)).resolves.toBe(
      '/picked',
    );

    expect(mocks.fromWebContents).toHaveBeenCalledWith(event.sender);
    expect(vi.mocked(dialog.showOpenDialog).mock.calls.at(-1)?.[0]).toBe(owner);
  });

  it('closes the calling window only', async () => {
    const close = vi.fn();
    mocks.fromWebContents.mockReturnValueOnce({ close } as never);

    await handler(IPC.closeWindow)(event);

    expect(mocks.fromWebContents).toHaveBeenCalledWith(event.sender);
    expect(close).toHaveBeenCalledOnce();
  });

  it('brings the keyboard to the calling page from a browser page, in a window the user is in and no other', async () => {
    const focus = vi.fn();
    const sender = { ...event.sender, focus };
    const owner = (focused: boolean): void => {
      mocks.fromWebContents.mockReturnValueOnce({
        isFocused: () => focused,
      } as never);
    };

    owner(false);
    await handler(IPC.takeKeyboard)({ ...event, sender });
    expect(focus).not.toHaveBeenCalled();

    owner(true);
    await handler(IPC.takeKeyboard)({ ...event, sender });
    expect(focus).toHaveBeenCalledOnce();
  });

  it('toggles DevTools on the calling window only', async () => {
    await handler(IPC.toggleDevTools)(event);

    // The SENDER's own WebContents. Resolving a window some other way (a
    // focused-window lookup, an index) is what would let one window open
    // another's inspector.
    expect(toggleDevTools).toHaveBeenCalledOnce();
  });

  it('accepts the composer chips the renderer remembers, and still refuses an unknown key', async () => {
    // The patch schema is a strictObject, so a key it does not name is DROPPED
    // with a throw — a chip whose value silently never persists is exactly the
    // failure this pins. Neither vocabulary is enumerated here: both belong to
    // the CLIs.
    await handler(IPC.updateSettings)(event, {
      lastEfforts: { claude: 'ultracode' },
      lastModels: { claude: 'opus' },
    });
    expect(mocks.updateSettings).toHaveBeenCalledWith({
      lastEfforts: { claude: 'ultracode' },
      lastModels: { claude: 'opus' },
    });
    expect(restart).not.toHaveBeenCalled();

    await expect(
      handler(IPC.updateSettings)(event, { notASetting: 'x' }),
    ).rejects.toThrow();
  });

  // A restart mints a fresh port and token, so a window left holding the
  // previous handle is talking to a daemon that no longer exists. Announcing
  // it to `event.sender` alone told the caller and nobody else — and a remote
  // call over the LAN gateway has no sender at all.
  it('hands a restarted daemon handle to every window, not just the caller', async () => {
    await handler(IPC.completeOnboarding)(event, {
      cliPaths: { 'cursor-agent': '/opt/cursor-agent' },
    });

    expect(mocks.getAllWindows).toHaveBeenCalled();
    // Each window is asked to flush first, then told about the new daemon.
    const restarted = mocks.sendToWindow.mock.calls.filter(
      ([channel]) => channel === IPC.onDaemonRestarted,
    );
    expect(restarted).toHaveLength(2);
  });

  it('never tells a window of another machine the restarted daemon’s token', async () => {
    const own = { id: 1, send: mocks.sendToWindow };
    const machine = { id: 2, send: vi.fn() };
    markMachineContents(machine as unknown as WebContents);
    mocks.getAllWindows.mockReturnValue(
      [own, machine].map((webContents) => ({
        isDestroyed: () => false,
        webContents,
      })),
    );
    onTestFinished(() => {
      mocks.getAllWindows.mockReset();
    });

    await handler(IPC.completeOnboarding)(event, {
      cliPaths: { 'cursor-agent': '/opt/cursor-agent' },
    });

    expect(mocks.sendToWindow).toHaveBeenCalledWith(
      IPC.onDaemonRestarted,
      expect.objectContaining({ token: 'token' }),
    );
    expect(machine.send).not.toHaveBeenCalled();
  });

  it('restarts only after onboarding settings are committed', async () => {
    const result = await handler(IPC.completeOnboarding)(event, {
      cliPaths: { 'cursor-agent': '/opt/cursor-agent' },
    });

    expect(mocks.updateSettings).toHaveBeenCalledWith({
      onboardingComplete: true,
      onboardingProgress: null,
      featureGuideShown: true,
      practice: { ...mocks.settings.practice, offerShown: true },
      cliPaths: { 'cursor-agent': '/opt/cursor-agent' },
    });
    expect(restart).toHaveBeenCalledOnce();
    expect(mocks.updateSettings.mock.invocationCallOrder[0]).toBeLessThan(
      restart.mock.invocationCallOrder[0]!,
    );
    expect(result).toMatchObject({ onboardingComplete: true });
  });

  it('a patch is written by the deep merge, never by the whole-object write', async () => {
    await handler(IPC.patchSettings)(event, {
      memory: { agentWrites: 'pending' },
    });

    expect(mocks.patchSettings).toHaveBeenCalledWith({
      memory: { agentWrites: 'pending' },
    });
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it('marks the practice offer as shown and keeps the rest of the practice', async () => {
    const practice = { ...mocks.settings.practice, panelHidden: true };
    mocks.readSettings.mockReturnValueOnce({ ...mocks.settings, practice });

    await handler(IPC.completeOnboarding)(event, {});

    expect(mocks.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        practice: { ...practice, offerShown: true },
      }),
    );
  });

  it('accepts a patch that saves the onboarding route as the practice', async () => {
    const progress = {
      step: 'start',
      agent: 'claude',
      route: 'practice',
      teamMethod: 'ai',
      brief: '',
    };

    await handler(IPC.patchSettings)(event, { onboardingProgress: progress });

    expect(mocks.patchSettings).toHaveBeenCalledWith({
      onboardingProgress: progress,
    });
  });

  it.each([false, true])(
    'a failed first restart writes the feature guide flag back to %s, what it was',
    async (wasShown) => {
      mocks.readSettings.mockReturnValueOnce({
        ...mocks.settings,
        featureGuideShown: wasShown,
      });
      restart.mockRejectedValueOnce(new Error('daemon did not start'));

      await expect(handler(IPC.completeOnboarding)(event, {})).rejects.toThrow(
        'daemon did not start',
      );
      expect(mocks.updateSettings).toHaveBeenLastCalledWith({
        onboardingComplete: false,
        onboardingProgress: null,
        featureGuideShown: wasShown,
        practice: mocks.settings.practice,
      });
    },
  );
});

describe('registerIpc terminal channels', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const terminals = {
    create: vi.fn(async () => undefined),
    write: vi.fn(),
    resize: vi.fn(),
    ack: vi.fn(),
    kill: vi.fn(),
    disposeOwner: vi.fn(),
  };
  const listeners = new Map<string, ((...args: unknown[]) => void)[]>();
  const mainFrame = { name: 'top' };
  const sender = {
    id: 7,
    mainFrame,
    once: vi.fn((name: string, listener: (...args: unknown[]) => void) => {
      listeners.set(name, [...(listeners.get(name) ?? []), listener]);
    }),
    on: vi.fn((name: string, listener: (...args: unknown[]) => void) => {
      listeners.set(name, [...(listeners.get(name) ?? []), listener]);
    }),
  };
  const event = { sender, senderFrame: mainFrame };
  const fromSubframe = { sender, senderFrame: { name: 'iframe' } };
  const fire = (name: string, ...args: unknown[]): void =>
    (listeners.get(name) ?? []).forEach((listener) => listener(...args));

  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    mocks.handlers.clear();
    registerIpc({
      supervisor: {} as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals,
    });
  });

  it('starts a shell for the SENDER, validated, and watches that window once', async () => {
    const input = { id: ID, cwd: '/proj', cols: 80, rows: 24 };
    await handler(IPC.terminalCreate)(event, input);
    await handler(IPC.terminalCreate)(event, {
      ...input,
      id: crypto.randomUUID(),
    });

    expect(terminals.create).toHaveBeenCalledWith(sender, input);
    expect(listeners.get('destroyed')).toHaveLength(1);
    expect(listeners.get('did-navigate')).toHaveLength(1);
  });

  it('starts it on the machine named, by the way in that machine has', async () => {
    const program = { file: '/usr/bin/ssh', args: ['-t', 'box'] };
    const terminal = vi.fn(async () => program);
    mocks.handlers.clear();
    registerIpc({
      supervisor: {} as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals,
      machines: () => ({ terminal }) as unknown as MachinesService,
    });
    const asked = { id: ID, cwd: '/srv/shop', cols: 80, rows: 24 };

    await handler(IPC.terminalCreate)(event, { ...asked, machine: ID });
    expect(terminal).toHaveBeenCalledWith(ID, { cwd: '/srv/shop' });
    expect(terminals.create).toHaveBeenCalledWith(sender, asked, program);
  });

  it('refuses a relative folder, an unknown key and a malformed id before anything spawns', () => {
    expect(() =>
      handler(IPC.terminalCreate)(event, {
        id: ID,
        cwd: 'proj',
        cols: 80,
        rows: 24,
      }),
    ).toThrow();
    expect(() =>
      handler(IPC.terminalCreate)(event, {
        id: ID,
        cols: 80,
        rows: 24,
        shell: '/bin/evil',
      }),
    ).toThrow();
    expect(() => handler(IPC.terminalWrite)(event, '../x', 'ls\r')).toThrow();
    expect(terminals.create).not.toHaveBeenCalled();
    expect(terminals.write).not.toHaveBeenCalled();
  });

  it('answers the top-level page only, never a subframe', () => {
    expect(() =>
      handler(IPC.terminalCreate)(fromSubframe, { id: ID, cols: 80, rows: 24 }),
    ).toThrow(/top-level page/);
    expect(() => handler(IPC.terminalWrite)(fromSubframe, ID, 'ls\r')).toThrow(
      /top-level page/,
    );
    expect(() => handler(IPC.terminalResize)(fromSubframe, ID, 80, 24)).toThrow(
      /top-level page/,
    );
    expect(() => handler(IPC.terminalKill)(fromSubframe, ID)).toThrow(
      /top-level page/,
    );
    expect(() => handler(IPC.terminalAck)(fromSubframe, ID, 10)).toThrow(
      /top-level page/,
    );
    expect(terminals.ack).not.toHaveBeenCalled();
    expect(terminals.create).not.toHaveBeenCalled();
    expect(terminals.write).not.toHaveBeenCalled();
    expect(terminals.resize).not.toHaveBeenCalled();
    expect(terminals.kill).not.toHaveBeenCalled();
  });

  it('routes keystrokes, sizes and kills to the sender’s own shells', async () => {
    await handler(IPC.terminalWrite)(event, ID, 'ls\r');
    await handler(IPC.terminalResize)(event, ID, 120, 40);
    await handler(IPC.terminalKill)(event, ID);
    await handler(IPC.terminalAck)(event, ID, 42);
    expect(() => handler(IPC.terminalAck)(event, ID, -1)).toThrow();

    expect(terminals.write).toHaveBeenCalledWith(sender, ID, 'ls\r');
    expect(terminals.resize).toHaveBeenCalledWith(sender, ID, 120, 40);
    expect(terminals.kill).toHaveBeenCalledWith(sender, ID);
    expect(terminals.ack.mock.calls).toEqual([[sender, ID, 42]]);
  });

  it('ends a window’s shells on close, crash and a COMMITTED navigation — never on one that was only started', async () => {
    await handler(IPC.terminalCreate)(event, { id: ID, cols: 80, rows: 24 });

    // A navigation `will-navigate` goes on to block still fires this one.
    fire('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect(terminals.disposeOwner).not.toHaveBeenCalled();

    fire('did-navigate');
    fire('render-process-gone');
    fire('destroyed');
    expect(terminals.disposeOwner.mock.calls).toEqual([[7], [7], [7]]);
  });
});

describe('registerIpc line-measurement flush', () => {
  beforeEach(() => {
    mocks.handlers.clear();
    registerIpc({
      supervisor: {} as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
    });
  });

  it('takes the answer of the window that was asked, and no other answer for that request', async () => {
    // The quit waits on this answer before it stops the daemon, so the answer is the channel's whole job.
    const asked: string[] = [];
    let settled = false;
    void lineMeasurementFlush
      .request(
        [
          {
            id: 7,
            send: (requestId: string) => {
              asked.push(requestId);
            },
          },
        ],
        () => undefined,
      )
      .then(() => {
        settled = true;
      });
    const [requestId = ''] = asked;

    // Another window's answer, and an answer to a request nobody made, do not settle the quit.
    handler(IPC.lineMeasurementsFlushed)({ sender: { id: 8 } }, requestId);
    handler(IPC.lineMeasurementsFlushed)(
      { sender: { id: 7 } },
      'no-such-request',
    );
    await Promise.resolve();
    expect(settled).toBe(false);

    handler(IPC.lineMeasurementsFlushed)({ sender: { id: 7 } }, requestId);
    await vi.waitFor(() => {
      expect(settled).toBe(true);
    });

    // An empty id is refused by the schema before it reaches the flush.
    expect(() =>
      handler(IPC.lineMeasurementsFlushed)({ sender: { id: 7 } }, ''),
    ).toThrow(ZodError);
  });

  it('hands the quit what a window could not save', async () => {
    const settled = unsavedEdits.request(
      [
        {
          id: 7,
          send: (requestId: string) => {
            queueMicrotask(() =>
              handler(IPC.editsSaved)({ sender: { id: 7 } }, requestId, [
                'the team “Dev Team”',
              ]),
            );
          },
        },
      ],
      () => undefined,
    );

    expect(await settled).toEqual(['the team “Dev Team”']);
  });
});

describe('registerIpc remote-access channels', () => {
  const rawState: RemoteAccessState = {
    enabled: true,
    listening: true,
    port: 47616,
    hostUrl: 'http://geniro-mac.local:47616',
    addressUrl: 'http://192.168.1.42:47616',
    pairingCode: '482917',
    pairingKey: 'q'.repeat(22),
    pairingCodeExpiresAt: '2026-09-21T12:30:00.000Z',
    devices: [
      {
        id: 'device-1',
        label: 'iPhone',
        pairedAt: '2026-09-21T12:00:00.000Z',
        lastSeenAt: '2026-09-21T12:25:00.000Z',
      },
      {
        id: 'device-2',
        label: 'iPad',
        pairedAt: '2026-09-20T09:00:00.000Z',
        lastSeenAt: '2026-09-21T11:00:00.000Z',
      },
    ],
    unavailableReason: null,
    tunnel: TUNNEL_OFF,
  };
  const remoteAccess = {
    state: vi.fn(() => rawState),
    regenerateCode: vi.fn(() => rawState),
    revokeDevice: vi.fn(() => rawState),
    isOwnerDevice: (id: string) => id === 'the-owner',
    removeOldDevices: vi.fn(() => rawState),
    sync: vi.fn(async () => undefined),
  };
  let registry: ReturnType<typeof registerIpc>;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    registry = registerIpc({
      supervisor: {} as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
      remoteAccess: () => remoteAccess as unknown as RemoteAccess,
    });
  });

  it('turns remote access off at once for the Mac, and only after the answer for a paired device', async () => {
    const off = { remoteAccessEnabled: false };
    await handler(IPC.updateSettings)({}, off);
    expect(remoteAccess.sync).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    try {
      const { runLeft } = await answerRemotely(async () =>
        handler(IPC.updateSettings)({}, off),
      );
      runLeft();
      expect(remoteAccess.sync).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(REMOTE_ANSWER_GRACE_MS);
      expect(remoteAccess.sync).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a server’s owner the code for their phone, and never the key of the QR code', () => {
    const { policy } = registry.get(IPC.getRemoteAccess)!;
    const shown = (
      policy.remote === 'allow'
        ? policy.redactForRemote?.(rawState, { owner: true })
        : null
    ) as typeof rawState;

    expect(shown.pairingCode).toBe(rawState.pairingCode);
    expect(shown.pairingCodeExpiresAt).toBe(rawState.pairingCodeExpiresAt);
    expect(shown.pairingKey).toBeNull();
  });

  it('refuses a paired phone the end of the owner’s session, not of another phone’s', () => {
    const { policy } = registry.get(IPC.revokeRemoteDevice)!;
    const refusal = (id: string) =>
      policy.remote === 'allow' ? policy.refuseRemoteArgs?.([id]) : undefined;

    expect(refusal('the-owner')).toContain('owner');
    expect(refusal('device-1')).toBeNull();
  });

  it('keeps the folder question of a server’s page from a phone paired with a Mac', () => {
    expect(registry.get(IPC.resolveFolder)?.policy.remote).toBe('deny');
  });

  // The DESKTOP call — through the plain handler, as `ipc.ts` itself invokes
  // it — must keep both fields; only the REMOTE bridge redacts them.
  it('the handler itself answers the pairing code in full (the desktop path)', async () => {
    expect(await handler(IPC.getRemoteAccess)({})).toEqual(rawState);
    expect(await handler(IPC.regenerateRemotePairingCode)({})).toEqual(
      rawState,
    );
    expect(
      await handler(IPC.revokeRemoteDevice)(
        {},
        '11111111-1111-4111-8111-111111111111',
      ),
    ).toEqual(rawState);
  });

  // A paired phone polling `getRemoteAccess` (or calling the other two) must
  // never learn the live pairing code — otherwise it can hand the code to
  // another device and enrol it without ever touching the Mac. This is what
  // the LAN gateway's bridge applies before a remote reply leaves the
  // process; see `remote-routes.ts`'s `bridge()`.
  it('blanks the pairing code and the QR code’s key for all three channels, over the remote policy', () => {
    for (const channel of [
      IPC.getRemoteAccess,
      IPC.regenerateRemotePairingCode,
      IPC.revokeRemoteDevice,
    ]) {
      const entry = registry.get(channel);
      if (
        !entry ||
        entry.policy.remote !== 'allow' ||
        !entry.policy.redactForRemote
      ) {
        throw new Error(`${channel} carries no redactForRemote`);
      }
      const redacted = entry.policy.redactForRemote(rawState, {
        owner: false,
      }) as typeof rawState;
      expect(redacted.pairingCode).toBeNull();
      expect(redacted.pairingKey).toBeNull();
      expect(redacted.pairingCodeExpiresAt).toBeNull();
      expect(redacted.devices).toEqual(rawState.devices);
      // And nothing else about the state is withheld.
      expect(redacted.hostUrl).toBe(rawState.hostUrl);
    }
  });

  describe('the settings files of a folder', () => {
    let work: string;
    let channels: ReturnType<typeof registerIpc>;
    const asked = (channel: string, ...args: unknown[]) =>
      asRemoteCaller({ owner: false }, async () => {
        const policy = channels.get(channel)?.policy;
        const refusal =
          policy?.remote === 'allow'
            ? await policy.refuseRemoteArgs?.(args)
            : null;
        if (typeof refusal === 'string') {
          throw new Error(refusal);
        }
        return handler(channel)({}, ...args);
      });

    beforeEach(() => {
      work = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-guest-')));
      for (const name of ['shop', 'sent', 'saved', 'private']) {
        mkdirSync(join(work, name));
        writeFileSync(join(work, name, '.env'), 'KEY=synthetic');
      }
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string) =>
          Response.json(
            {
              '/v1/projects': [{ folder: join(work, 'saved') }],
              '/v1/chats': [
                { id: 'a', createdAt: '', cwd: join(work, 'shop') },
                {
                  id: 'b',
                  createdAt: '',
                  cwd: join(work, 'private'),
                  location: 'machine:dev',
                  machine: { folder: join(work, 'sent') },
                },
              ],
            }[new URL(input).pathname] ?? [],
          ),
        ),
      );
      channels = registerIpc({
        supervisor: {
          getHandle: () => ({ host: '127.0.0.1', port: 1, token: 't' }),
        } as unknown as DaemonSupervisor,
        updates: {} as UpdateService,
        searchModel: {} as SearchModelService,
        terminals: noTerminals,
      });
      return () => {
        vi.unstubAllGlobals();
        mocks.readSettings.mockImplementation(() => mocks.settings);
        rmSync(work, { recursive: true });
      };
    });

    it.each(['shop', 'sent'])(
      'are named to a paired phone where a chat was started, here or for a server (%s)',
      async (name) => {
        expect(await asked(IPC.getMachineFiles, join(work, name))).toEqual({
          files: ['.env'],
          allowed: null,
        });
      },
    );

    it.each([
      ['a project was saved with, which a phone can do', 'saved'],
      ['only a server’s chat has at the same path there', 'private'],
    ])('stay unnamed to a paired phone in a folder %s', async (_why, name) => {
      mocks.readSettings.mockReturnValue({
        ...mocks.settings,
        projectFolder: join(work, name),
        recentFolders: [join(work, name)],
      });
      await expect(
        asked(IPC.getMachineFiles, join(work, name)),
      ).rejects.toThrow('reads a folder no thread works in');
      await expect(
        asked(IPC.allowMachineFiles, join(work, name), true),
      ).rejects.toThrow('No chat of Geniro works in that folder');
      expect(mocks.updateSettings).not.toHaveBeenCalled();
    });

    it('are named to the Mac’s own window in any folder', async () => {
      expect(
        await handler(IPC.getMachineFiles)({}, join(work, 'private')),
      ).toEqual({ files: ['.env'], allowed: null });
    });

    it('take a paired phone’s answer for a folder with a chat, or for a project answered before', async () => {
      await asked(IPC.allowMachineFiles, join(work, 'shop'), true);
      expect(mocks.updateSettings).toHaveBeenLastCalledWith({
        machineFiles: { [join(work, 'shop')]: true },
      });

      mocks.readSettings.mockReturnValue({
        ...mocks.settings,
        machineFiles: { '/gone/since': true },
      });
      await asked(IPC.allowMachineFiles, '/gone/since', false);
      expect(mocks.updateSettings).toHaveBeenLastCalledWith({
        machineFiles: { '/gone/since': false },
      });
    });

    it('let a phone pick a folder of a project or a chat for new chats, and no other', async () => {
      for (const patch of [
        { recentFolders: [join(work, 'saved'), join(work, 'private')] },
        { projectFolder: join(work, 'private') },
      ]) {
        await expect(asked(IPC.updateSettings, patch)).rejects.toThrow(
          'does not work in that folder',
        );
      }
      expect(mocks.updateSettings).not.toHaveBeenCalled();
      const known = { projectFolder: join(work, 'saved') };
      await asked(IPC.updateSettings, known);
      expect(mocks.updateSettings).toHaveBeenLastCalledWith(known);
    });

    it('stay unnamed to a paired phone while the daemon cannot say where it works', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('no', { status: 500 })),
      );
      await expect(
        asked(IPC.getMachineFiles, join(work, 'shop')),
      ).rejects.toThrow(SERVICE_UNREACHABLE);
    });
  });

  it('removes several old devices for the Mac’s own window alone', async () => {
    expect(registry.get(IPC.removeOldRemoteDevices)?.policy.remote).toBe(
      'deny',
    );
    expect(await handler(IPC.removeOldRemoteDevices)({}, ['a'])).toEqual(
      rawState,
    );
    expect(remoteAccess.removeOldDevices).toHaveBeenCalledWith(['a']);
  });

  // A phone must not choose what command an upload runs, nor let agents
  // publish pages through the Mac user's own logins.
  it('refuses a remote settings write that touches sharing, and only that', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([
        {
          sharing: {
            destinations: [],
            defaultDestinationId: null,
            agentsMayShare: true,
            autoRevokeAfterDays: null,
          },
        },
      ]),
    ).toContain('sharing');
    expect(
      entry.policy.refuseRemoteArgs?.([{ sidebarCollapsed: true }]),
    ).toBeFalsy();
  });

  it('patchSettings is remotely callable under updateSettings’ policy, refusing sharing and lessons and passing memory', () => {
    const entry = registry.get(IPC.patchSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('patchSettings is not remotely callable');
    }
    expect(entry.policy).toBe(registry.get(IPC.updateSettings)?.policy);
    expect(
      entry.policy.refuseRemoteArgs?.([{ sharing: { destinations: [] } }]),
    ).toContain('sharing');
    expect(
      entry.policy.refuseRemoteArgs?.([{ lessons: { mode: 'auto' } }]),
    ).toContain('lessons');
    expect(
      entry.policy.refuseRemoteArgs?.([{ memory: { agentWrites: 'pending' } }]),
    ).toBeFalsy();
  });

  it('refuses a remote settings write that names the practice, and passes one that does not', () => {
    for (const channel of [IPC.updateSettings, IPC.patchSettings]) {
      const entry = registry.get(channel);
      if (!entry || entry.policy.remote !== 'allow') {
        throw new Error(`${channel} is not remotely callable`);
      }
      expect(
        entry.policy.refuseRemoteArgs?.([
          { practice: { sample: { projectId: 'someone-elses-project' } } },
        ]),
      ).toContain('practice');
      expect(
        entry.policy.refuseRemoteArgs?.([{ sidebarCollapsed: true }]),
      ).toBeFalsy();
    }
  });

  it('refuses a remote settings write of the tool log retention, which arms a sweep that deletes it', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([{ toolCallLogRetentionDays: 30 }]),
    ).toContain('toolCallLogRetentionDays');
  });

  it('refuses a remote settings write of the update channel, which decides what the Mac installs', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([{ updateChannel: 'beta' }]),
    ).toContain('updateChannel');
    expect(
      entry.policy.refuseRemoteArgs?.([{ checkForUpdates: true }]),
    ).toBeFalsy();
  });

  // A settings card is a remote write too: the phone may not set what
  // updateSettings refuses, and the card's own patch is checked the same way.
  it('the remote policy of applySettingsChange refuses a Mac-only field and passes an ordinary change', () => {
    const entry = registry.get(IPC.applySettingsChange);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('applySettingsChange is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([
        { patch: { sharing: { destinations: [] } }, expected: {} },
      ]),
    ).toContain('sharing');
    expect(
      entry.policy.refuseRemoteArgs?.([
        { patch: { cliPaths: {} }, expected: {} },
      ]),
    ).toContain('cliPaths');
    expect(
      entry.policy.refuseRemoteArgs?.([
        { patch: { lessons: { mode: 'auto' } }, expected: {} },
      ]),
    ).toContain('lessons');
    expect(
      entry.policy.refuseRemoteArgs?.([
        { patch: { theme: 'dark' }, expected: { theme: 'system' } },
      ]),
    ).toBeFalsy();
    expect(
      entry.policy.refuseRemoteArgs?.([
        {
          patch: { lastModels: { claude: 'opus' } },
          expected: { lastModels: {} },
        },
      ]),
    ).toBeFalsy();
    expect(entry.policy.refuseRemoteArgs?.(['not a change'])).toBeFalsy();
  });

  it('the remote policy of applySettingsChange refuses a change to the practice', () => {
    const entry = registry.get(IPC.applySettingsChange);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('applySettingsChange is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([
        {
          patch: {
            practice: { sample: { projectId: 'someone-elses-project' } },
          },
          expected: {},
        },
      ]),
    ).toContain('practice');
  });

  it('a paired device cannot arm the sweep', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([{ memoryAutoForgetAfterDays: 30 }]),
    ).toContain('memoryAutoForgetAfterDays');
    expect(
      entry.policy.refuseRemoteArgs?.([{ memoryAutoForgetAfterDays: null }]),
    ).toContain('memoryAutoForgetAfterDays');
  });

  it('a paired device cannot turn the removal of unhelpful entries on or off', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([{ memoryRemoveNotUseful: false }]),
    ).toContain('memoryRemoveNotUseful');
    expect(
      entry.policy.refuseRemoteArgs?.([{ memoryRemoveNotUseful: true }]),
    ).toContain('memoryRemoveNotUseful');
  });

  it('a paired device cannot pick what a lessons reflection runs as', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([
        {
          lessons: {
            mode: 'auto',
            reflector: {
              agent: 'claude',
              configDir: null,
              model: 'opus',
              effort: null,
              contextWindow: null,
              modelParameters: {},
            },
            checker: null,
          },
        },
      ]),
    ).toContain('lessons');
  });

  it('a paired device cannot change or switch off the resource alerts', () => {
    const entry = registry.get(IPC.updateSettings);
    if (!entry || entry.policy.remote !== 'allow') {
      throw new Error('updateSettings is not remotely callable');
    }
    expect(
      entry.policy.refuseRemoteArgs?.([
        {
          resourceAlerts: {
            ...DEFAULT_RESOURCE_ALERTS,
            enabled: false,
          },
        },
      ]),
    ).toContain('resourceAlerts');
    expect(
      entry.policy.refuseRemoteArgs?.([
        { resourceAlerts: DEFAULT_RESOURCE_ALERTS, sidebarCollapsed: true },
      ]),
    ).toContain('resourceAlerts');
  });
});

describe('registerIpc mergePullRequest', () => {
  const request = {
    ref: {
      owner: 'acme',
      repo: 'platform',
      number: 7,
      url: 'https://github.com/acme/platform/pull/7',
    },
    runId: 'run-1',
    account: null,
    headSha: 'a'.repeat(40),
    choice: { method: 'squash' },
    base: 'main',
    skipReview: false,
  };

  it('merges for the Mac and a paired phone alike, and refuses anything but a commit and a known way of merging', () => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    const merge = vi.fn();
    const registry = registerIpc({
      supervisor: {} as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
      merger: () => ({ merge }) as unknown as PullRequestMerger,
    });

    void handler(IPC.mergePullRequest)({}, request);
    expect(merge).toHaveBeenCalledExactlyOnceWith(request);
    expect(registry.get(IPC.mergePullRequest)?.policy.remote).toBe('allow');

    for (const wrong of [
      { ...request, headSha: '--admin' },
      { ...request, choice: { method: 'auto' } },
      { ...request, admin: true },
      { ...request, ref: { ...request.ref, repo: 'other' } },
    ]) {
      expect(() => handler(IPC.mergePullRequest)({}, wrong)).toThrow();
    }
    expect(merge).toHaveBeenCalledOnce();
  });
});

describe('registerIpc listWorktrees', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    registerIpc({
      supervisor: {} as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
    });
  });

  it('narrows the listing to worktrees made since the thread started, never geniro’s task worktrees', async () => {
    // The user's ownership rule lives here: a candidate must be made during
    // the thread, and a task worktree is another card's however often named.
    await handler(IPC.listWorktrees)({}, '/repo', 1_792_064_959_590);

    expect(mocks.readLinkedWorktrees).toHaveBeenCalledWith('/repo', {
      createdAfterMs: 1_792_064_959_590,
      // Unresolvable here, so it falls back to the root as given.
      tasksRoot: '/no/such/userData/worktrees',
    });
  });

  it('names geniro’s task worktrees by their resolved folder, as git lists them', async () => {
    // userData can sit behind a symlink; git prints real paths, so an
    // unresolved root would match no worktree and exclude nothing.
    const real = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-tasks-')));
    const link = `${real}-link`;
    symlinkSync(real, link);
    mocks.worktreesRoot.mockReturnValueOnce(link).mockReturnValueOnce(link);
    try {
      await handler(IPC.listWorktrees)({}, '/repo', 1);

      expect(mocks.readLinkedWorktrees).toHaveBeenCalledWith('/repo', {
        createdAfterMs: 1,
        tasksRoot: real,
      });
    } finally {
      rmSync(link, { force: true });
      rmSync(real, { recursive: true, force: true });
    }
  });

  it('refuses a thread start that is not an instant', async () => {
    await expect(
      handler(IPC.listWorktrees)({}, '/repo', -1),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      handler(IPC.listWorktrees)({}, '/repo', 1.5),
    ).rejects.toBeInstanceOf(ZodError);
    expect(mocks.readLinkedWorktrees).not.toHaveBeenCalled();
  });
});

describe('registerIpc startTaskRun', () => {
  const daemonHandle = {
    host: '127.0.0.1',
    port: 47615,
    token: 'tok',
    version: '0.1.0',
    startedAt: '2026-09-07T12:00:00.000Z',
  };
  const cardRuns = {} as RunStartDeps;

  const register = (handle: typeof daemonHandle | null): void => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    registerIpc({
      supervisor: { getHandle: () => handle } as unknown as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
      cardRuns,
    });
  };

  it('starts the card main reads, never a folder the press names', async () => {
    register(daemonHandle);

    const result = await handler(IPC.startTaskRun)(
      {},
      { taskId: 't1', from: 'todo', folder: '/Users/someone/elsewhere' },
    );

    expect(result).toEqual({ ok: true });
    expect(cardStarts.startCardPress).toHaveBeenCalledWith(
      cardRuns,
      daemonHandle,
      { taskId: 't1', from: 'todo' },
      expect.any(Function),
    );
  });

  it('answers that the daemon is not running, and starts nothing, without one', async () => {
    register(null);

    const result = await handler(IPC.startTaskRun)(
      {},
      { taskId: 't1', from: 'todo' },
    );

    expect(result).toEqual({
      ok: false,
      error:
        "Geniro isn't responding. It usually comes back by itself; try again in a moment.",
    });
    expect(cardStarts.startCardPress).not.toHaveBeenCalled();
  });

  it('refuses a press that does not name a real card', async () => {
    register(daemonHandle);

    await expect(
      handler(IPC.startTaskRun)({}, { taskId: '../x', from: 'todo' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(cardStarts.startCardPress).not.toHaveBeenCalled();
  });
});

describe('registerIpc practice folder', () => {
  const daemonHandle = {
    host: '127.0.0.1',
    port: 47615,
    token: 'tok',
    version: '0.1.0',
    startedAt: '2026-09-07T12:00:00.000Z',
  };
  const event = { sender: { send: vi.fn() } };
  let userData: string;

  const register = (handle: typeof daemonHandle | null): void => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    userData = realpathSync(
      mkdtempSync(join(tmpdir(), 'geniro-ipc-practice-')),
    );
    mocks.getPath.mockReturnValue(userData);
    registerIpc({
      supervisor: { getHandle: () => handle } as unknown as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
    });
  };

  const practiceNaming = (folder: string): Settings['practice'] => ({
    ...mocks.settings.practice,
    sample: { ...mocks.settings.practice.sample, folder },
  });

  it('refuses a settings write whose practice names a folder other than the sample folder', async () => {
    register(null);

    await expect(
      handler(IPC.updateSettings)(event, {
        practice: practiceNaming('/Users/someone/real-project'),
      }),
    ).rejects.toThrow('sample folder');
    await expect(
      handler(IPC.patchSettings)(event, {
        practice: { sample: practiceNaming('/elsewhere').sample },
      }),
    ).rejects.toThrow('sample folder');
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(mocks.patchSettings).not.toHaveBeenCalled();
    rmSync(userData, { recursive: true, force: true });
  });

  it('accepts a practice that names the sample folder', async () => {
    register(null);

    await handler(IPC.updateSettings)(event, {
      practice: practiceNaming(join(userData, 'practice', 'shop-website')),
    });

    expect(mocks.updateSettings).toHaveBeenCalledTimes(1);
    rmSync(userData, { recursive: true, force: true });
  });

  it('accepts the folder path main answered when userData sits under a symlink', async () => {
    register(null);
    const link = `${userData}-link`;
    symlinkSync(userData, link);
    mocks.getPath.mockReturnValue(link);
    const made = (await handler(IPC.createPracticeFolder)(event)) as {
      ok: true;
      path: string;
    };

    await handler(IPC.updateSettings)(event, {
      practice: practiceNaming(made.path),
    });

    expect(made.path).toBe(join(userData, 'practice', 'shop-website'));
    expect(mocks.updateSettings).toHaveBeenCalledTimes(1);
    rmSync(link, { force: true });
    rmSync(userData, { recursive: true, force: true });
  });

  it('keeps the folder when no daemon can say which threads work in it', async () => {
    register(null);
    const made = (await handler(IPC.createPracticeFolder)(event)) as {
      ok: true;
      path: string;
    };

    const result = await handler(IPC.removePracticeFolder)(event);

    expect(result).toBe('unchecked');
    expect(() => realpathSync(made.path)).not.toThrow();
    rmSync(userData, { recursive: true, force: true });
  });

  it('asks the running daemon and keeps the folder a thread works in', async () => {
    register(daemonHandle);
    const made = (await handler(IPC.createPracticeFolder)(event)) as {
      ok: true;
      path: string;
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) =>
        Response.json(
          String(url).includes('/v1/chats')
            ? [
                {
                  id: 'real',
                  createdAt: '2026-01-01T00:00:00.000Z',
                  cwd: made.path,
                },
              ]
            : [],
        ),
      );

    const result = await handler(IPC.removePracticeFolder)(event);

    expect(result).toBe('in-use');
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('127.0.0.1:47615');
    expect(() => realpathSync(made.path)).not.toThrow();
    fetchSpy.mockRestore();
    rmSync(userData, { recursive: true, force: true });
  });
});

describe('registerIpc browser channels', () => {
  const setBounds = vi.fn();
  const openTab = vi.fn(async () => 't1');
  const noteUserAddress = vi.fn();
  const labelTab = vi.fn();
  const focusActiveTab = vi.fn();
  const setPaneInUse = vi.fn();
  const browser = {
    setBounds,
    openTab,
    noteUserAddress,
    labelTab,
    focusActiveTab,
    setPaneInUse,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    registerIpc({
      supervisor: {} as unknown as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
      browser: () => browser as never,
    });
  });

  it('refuses bounds that are negative or not finite before the service hears of them', () => {
    expect(() =>
      handler(IPC.browserSetBounds)({}, 'run-1', {
        x: -1,
        y: 0,
        width: 10,
        height: 10,
      }),
    ).toThrow(ZodError);
    expect(() =>
      handler(IPC.browserSetBounds)({}, 'run-1', {
        x: 0,
        y: 0,
        width: Number.POSITIVE_INFINITY,
        height: 10,
      }),
    ).toThrow(ZodError);
    expect(setBounds).not.toHaveBeenCalled();
  });

  it("passes valid bounds, and null to hide, with the sending window's BrowserWindow", () => {
    const bounds = { x: 1, y: 2, width: 300, height: 200 };
    const sender = { id: 7 };

    handler(IPC.browserSetBounds)({ sender }, 'run-1', bounds);
    handler(IPC.browserSetBounds)({ sender }, 'run-1', null);

    expect(mocks.fromWebContents).toHaveBeenCalledWith(sender);
    expect(setBounds).toHaveBeenNthCalledWith(1, 'run-1', bounds, { sender });
    expect(setBounds).toHaveBeenNthCalledWith(2, 'run-1', null, { sender });
  });

  it("tells the browser whose pane the user is in, by the sender's own window, refusing a malformed run id", () => {
    const sender = { id: 7 };

    handler(IPC.browserPaneInUse)({ sender }, 'run-1');
    handler(IPC.browserPaneInUse)({ sender }, null);

    expect(setPaneInUse.mock.calls).toEqual([
      ['run-1', sender],
      [null, sender],
    ]);
    expect(() => handler(IPC.browserPaneInUse)({ sender }, 42)).toThrow(
      ZodError,
    );
  });

  it('labels a tab as the user and refuses a colour outside the palette', () => {
    handler(IPC.browserLabelTab)({}, 'run-1', 't2', {
      name: 'Docs',
      color: 'teal',
    });

    expect(labelTab).toHaveBeenCalledWith(
      'run-1',
      't2',
      { name: 'Docs', color: 'teal' },
      'user',
    );
    expect(() =>
      handler(IPC.browserLabelTab)({}, 'run-1', 't2', { color: 'magenta' }),
    ).toThrow(ZodError);
    expect(() =>
      handler(IPC.browserLabelTab)({}, 'run-1', 't2', {
        name: 'x'.repeat(61),
      }),
    ).toThrow(ZodError);
    expect(() =>
      handler(IPC.browserLabelTab)({}, 'run-1', 't2', { name: 'a\u202eb' }),
    ).toThrow(ZodError);
  });

  it('opens a typed address as the user, resolving bare words and hosts', async () => {
    await handler(IPC.browserOpenTab)({}, 'run-1', 'localhost:3000');

    expect(openTab).toHaveBeenCalledWith('run-1', 'http://localhost:3000', {
      openedBy: null,
    });
    expect(noteUserAddress).toHaveBeenCalledWith(
      'run-1',
      'http://localhost:3000',
    );
  });

  it("hands the keyboard to the chat's active tab, refusing a malformed run id", () => {
    handler(IPC.browserFocus)({}, 'run-1');

    expect(focusActiveTab).toHaveBeenCalledWith('run-1');
    expect(() => handler(IPC.browserFocus)({}, 42)).toThrow(ZodError);
    expect(focusActiveTab).toHaveBeenCalledTimes(1);
  });

  it('refuses an address over 8192 characters', () => {
    expect(() =>
      handler(IPC.browserNavigate)({}, 'run-1', 't1', 'a'.repeat(8193)),
    ).toThrow(ZodError);
  });
});

describe('registerIpc daemon start and the autopilot', () => {
  const daemonHandle = {
    host: '127.0.0.1',
    port: 47615,
    token: 'tok',
    version: '0.1.0',
    startedAt: '2026-12-18T12:00:00.000Z',
  };

  const register = (
    start: () => Promise<typeof daemonHandle>,
    nudgeAutopilot?: () => void,
    remoteAccess?: () => RemoteAccess,
  ): ReturnType<typeof registerIpc> => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    return registerIpc({
      supervisor: {
        start,
        getHandle: () => null,
      } as unknown as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
      remoteAccess,
      nudgeAutopilot,
    });
  };

  const startPhases = (): unknown[] =>
    mocks.sendToWindow.mock.calls
      .filter(([channel]) => channel === IPC.onDaemonStarting)
      .map((call: unknown[]) => call[1]);

  it('tells every window a start began and that it started, whoever asked for it', async () => {
    register(() => Promise.resolve(daemonHandle));

    await expect(handler(IPC.ensureDaemon)({})).resolves.toEqual(daemonHandle);

    expect(startPhases()).toEqual([
      'starting',
      'starting',
      'started',
      'started',
    ]);
  });

  it('tells every window a start failed, and still hands the caller the reason', async () => {
    register(() => Promise.reject(new Error('the daemon exited (code 1)')));

    await expect(handler(IPC.ensureDaemon)({})).rejects.toThrow(
      'the daemon exited (code 1)',
    );

    expect(startPhases()).toEqual(['starting', 'starting', 'failed', 'failed']);
  });

  it('tells paired devices the same start phases it tells the windows', async () => {
    const told: string[] = [];
    const remoteAccess = {
      daemonStarting: (phase: string) => told.push(phase),
    } as unknown as RemoteAccess;
    register(
      () => Promise.resolve(daemonHandle),
      undefined,
      () => remoteAccess,
    );
    await handler(IPC.ensureDaemon)({});

    register(
      () => Promise.reject(new Error('the daemon exited (code 1)')),
      undefined,
      () => remoteAccess,
    );
    await expect(handler(IPC.ensureDaemon)({})).rejects.toThrow();

    expect(told).toEqual(['starting', 'started', 'starting', 'failed']);
  });

  it('tells every window that macOS answered, and keeps the answer from a paired device', () => {
    const onChange = vi.spyOn(appPermissionAnswer, 'onChange');
    onTestFinished(() => onChange.mockRestore());
    const registry = register(() => Promise.resolve(daemonHandle));

    onChange.mock.lastCall![0]();

    expect(mocks.sendToWindow).toHaveBeenCalledWith(
      IPC.onNotificationPermission,
    );
    expect(registry.get(IPC.getNotificationPermission)?.policy.remote).toBe(
      'deny',
    );
  });

  it('sweeps the autopilot when the window asks, a channel a paired device may not call', async () => {
    const nudgeAutopilot = vi.fn();
    const registry = register(
      () => Promise.resolve(daemonHandle),
      nudgeAutopilot,
    );

    await handler(IPC.nudgeAutopilot)({});

    expect(nudgeAutopilot).toHaveBeenCalledOnce();
    expect(registry.get(IPC.nudgeAutopilot)?.policy.remote).toBe('deny');
  });
});
