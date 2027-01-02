import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IPC, MACHINE_IPC, type Settings } from '../shared/contracts';
import type { DaemonSupervisor } from './daemon-supervisor';
import type { SearchModelService } from './search-model/search-model.service';
import type { UpdateService } from './update-service';

type IpcHandler = (event: unknown, ...args: unknown[]) => unknown;

// Same double shape as `ipc.spec.ts` — `registerIpc` has to run for real to
// produce a registry, so it needs the same environment that spec already
// built rather than a second one that could drift from it.
const mocks = vi.hoisted(() => {
  const handlers = new Map<string, IpcHandler>();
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
  };
  return {
    handlers,
    settings,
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
  };
});

vi.mock('electron', () => ({
  dialog: {
    showOpenDialog: vi.fn(),
    showSaveDialog: vi.fn(),
  },
  ipcMain: { handle: mocks.handle },
  BrowserWindow: { getAllWindows: () => [] },
  Notification: { isSupported: () => true },
}));
vi.mock('./cli-detect', () => ({ detectClis: vi.fn(() => []) }));
vi.mock('./native-appearance', () => ({ applyTheme: vi.fn() }));
vi.mock('./settings', () => ({
  readSettings: mocks.readSettings,
  updateSettings: mocks.updateSettings,
  patchSettings: mocks.patchSettings,
}));

import { registerIpc } from './ipc';
import type { IpcRegistry } from './ipc-registry';
import type { TerminalSessions } from './terminal-sessions';

const noTerminals = {} as TerminalSessions;

// Every channel `preload/index.ts` answers with `ipcRenderer.on` rather than
// `ipcRenderer.invoke` — a push subscription, never a request `registerIpc`
// could route a reply to — follows this naming convention with no exception
// (verified against `IPC` below). Deriving the exclusion from the convention,
// rather than hand-listing the six, keeps the expectation built from `IPC`
// itself: a genuinely new invoke channel is still caught the moment it is
// added, and only a channel that opts into the "on…" convention is skipped.
const PUSH_CHANNEL_PATTERN = /^on[A-Z]/;

const invokeChannelKeys = Object.keys(IPC).filter(
  (key) => !PUSH_CHANNEL_PATTERN.test(key),
) as (keyof typeof IPC)[];

// The channels that act on the physical computer running geniro (a native
// dialog, the Finder, the in-app terminal, the app's own lifecycle) or whose
// handler reads the Electron `event` argument for identity/push-back — a
// remote HTTP call has no WebContents behind it, so neither shape can be
// served that way. Asserted by name per the task: this is the actual
// security-relevant fact under test, not a restatement of the registry.
const BROWSER_CHANNEL_KEYS: (keyof typeof IPC)[] = [
  'browserState',
  'browserOpenTab',
  'browserNavigate',
  'browserHistory',
  'browserCloseTab',
  'browserSelectTab',
  'browserSetBounds',
  'browserPopOut',
  'browserDock',
  'browserTabAction',
  'browserContinueInsecure',
  'browserAnswerAuth',
  'browserCapture',
  'browserFocus',
  'browserPaneInUse',
  'browserForgetRun',
  'browserStopAgent',
  'browserLabelTab',
  'browserAgentRequest',
  'browserAgentCancel',
];

const DENIED_CHANNEL_KEYS: (keyof typeof IPC)[] = [
  ...BROWSER_CHANNEL_KEYS,
  'getNotificationPermission',
  'getDaemonHandle',
  'pickProjectFolder',
  'resolveFolder',
  'pickAgentBinary',
  'pickTaskFiles',
  'createAccessKey',
  'createConfigProfileDir',
  'pickTeamImport',
  'pickTeamExport',
  'saveChatExport',
  'saveArtifact',
  'saveMemoryExport',
  'saveKnowledgeExport',
  'openInTerminal',
  'revealPath',
  'showInFinder',
  'openInTextEditor',
  'getAppStorage',
  'countStorageWorktrees',
  'removeStorageWorktree',
  'nudgeAutopilot',
  'clearBrowserCache',
  'restartDaemon',
  'openNotificationSettings',
  'toggleDevTools',
  'closeWindow',
  'takeKeyboard',
  'installUpdate',
  'relaunchForUpdate',
  'openUpdateLog',
  'setSearchByMeaning',
  'cancelSearchModelDownload',
  'retrySearchModelDownload',
  'updateSearchModel',
  'deleteSearchModel',
  'notifySearchModelFailed',
  'getSpeechModelState',
  'setVoiceInputEnabled',
  'downloadSpeechModel',
  'updateSpeechModel',
  'cancelSpeechModelDownload',
  'deleteSpeechModel',
  'askMicrophoneAccess',
  'openMicrophoneSettings',
  'terminalCreate',
  'terminalWrite',
  'terminalResize',
  'terminalAck',
  'lineMeasurementsFlushed',
  'editsSaved',
  // The line measurement's reads: the desktop window's alone.
  'getGitHead',
  'getChangesTotals',
  'readFileLines',
  // Reads of any folder, for the desktop window's commit figures.
  'getChangesBase',
  'listWorktrees',
  'terminalKill',
  'notify',
  'testNotification',
  'setDockBadge',
  'completeOnboarding',
  'switchBranch',
  'pullBranch',
  'carryChangesToBranch',
  'createPracticeFolder',
  'removePracticeFolder',
  // Not "acts on the desktop" in the WebContents sense the others are — these
  // change WHERE this machine is reachable from. Opening a public address is a
  // decision for somebody at the Mac, never for whoever holds a paired phone's
  // cookie, so a stolen phone cannot publish its owner's agents.
  'startRemoteTunnel',
  'stopRemoteTunnel',
  'addMachine',
  'removeMachine',
  'renameMachine',
  'forgetUnendedSignIn',
  'openMachine',
  'removeOldRemoteDevices',
];

/** Refused to a paired phone, answered to a session handed out over SSH. */
const OWNER_CHANNEL_KEYS: (keyof typeof IPC)[] = [
  'createAccessKey',
  'createConfigProfileDir',
  'getGitHead',
  'getChangesTotals',
  'getChangesBase',
  'listWorktrees',
  'readFileLines',
  'switchBranch',
  'pullBranch',
  'carryChangesToBranch',
  'getAppStorage',
  'removeStorageWorktree',
  'clearBrowserCache',
  'restartDaemon',
  'removeOldRemoteDevices',
];

describe('the registry registerIpc builds', () => {
  let registry: IpcRegistry;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    const supervisor = {
      getHandle: vi.fn(() => null),
      isConnected: vi.fn(() => false),
      restart: vi.fn(async () => ({
        host: '127.0.0.1',
        port: 4823,
        token: 'token',
        version: '1.0.0',
      })),
    } as unknown as DaemonSupervisor;
    const updates = {
      start: vi.fn(),
      getState: vi.fn(),
      check: vi.fn(),
      install: vi.fn(),
      relaunch: vi.fn(),
    } as unknown as UpdateService;
    registry = registerIpc({
      supervisor,
      updates,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
    });
  });

  it('registers every invoke channel from IPC exactly once', () => {
    const names = registry.channelNames();
    for (const key of invokeChannelKeys) {
      const channel = IPC[key];
      expect(names.filter((name) => name === channel)).toHaveLength(1);
    }
    // Bounds the registry to exactly that set — a handler recorded under a
    // misspelled or stray channel string would still pass the loop above.
    expect(names).toHaveLength(
      invokeChannelKeys.length + Object.keys(MACHINE_IPC).length,
    );
  });

  it.each(Object.values(MACHINE_IPC))(
    'prepares a folder for a chat of another Geniro for its owner alone (%s)',
    (channel) => {
      expect(registry.get(channel)?.policy).toMatchObject({
        remote: 'deny',
        ownerMay: true,
      });
    },
  );

  it('answers the owner of a server exactly the denied channels that need no window', () => {
    const answered = invokeChannelKeys.filter((key) => {
      const policy = registry.get(IPC[key])?.policy;
      return policy?.remote === 'deny' && policy.ownerMay === true;
    });
    expect(answered.sort()).toEqual([...OWNER_CHANNEL_KEYS].sort());
  });

  it('denies exactly the channels that act on the desktop or need a WebContents, everything else allowed', () => {
    const denied = new Set<string>(DENIED_CHANNEL_KEYS.map((key) => IPC[key]));
    for (const key of invokeChannelKeys) {
      const entry = registry.get(IPC[key]);
      const expected = denied.has(IPC[key]) ? 'deny' : 'allow';
      expect(entry?.policy.remote).toBe(expected);
    }
  });

  it('registers every browser channel denyRemotely', () => {
    const browserKeys = invokeChannelKeys.filter((key) =>
      key.startsWith('browser'),
    );

    expect([...browserKeys].sort()).toEqual([...BROWSER_CHANNEL_KEYS].sort());
    for (const key of browserKeys) {
      expect(registry.get(IPC[key])?.policy.remote).toBe('deny');
    }
  });

  it('gives every denied channel a non-empty reason', () => {
    for (const key of DENIED_CHANNEL_KEYS) {
      const entry = registry.get(IPC[key]);
      expect(entry?.policy.remote).toBe('deny');
      if (entry?.policy.remote === 'deny') {
        expect(entry.policy.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it('does not resolve an unknown channel to a handler', () => {
    expect(registry.get('geniro:notARealChannel')).toBeUndefined();
  });
});

describe('ensureDaemon — the connection banner’s Retry', () => {
  const handle = {
    host: '127.0.0.1',
    port: 4823,
    token: 'the-daemon-master-key',
    version: '1.0.0',
    startedAt: '2026-01-01T00:00:00.000Z',
  };
  const start = vi.fn(async () => handle);
  let registry: IpcRegistry;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handlers.clear();
    registry = registerIpc({
      supervisor: { start } as unknown as DaemonSupervisor,
      updates: {} as UpdateService,
      searchModel: {} as SearchModelService,
      terminals: noTerminals,
    });
  });

  it('STARTS the daemon rather than only reading its handle', async () => {
    // `getDaemonHandle` only reads — and a daemon that died or never started
    // has no handle to read, so a Retry calling it could never bring one back.
    const answer = await mocks.handlers.get(IPC.ensureDaemon)?.({});

    expect(start).toHaveBeenCalledTimes(1);
    expect(answer).toEqual(handle);
  });

  it('hands a REMOTE caller the handle with its token and loopback address blanked', async () => {
    const entry = registry.get(IPC.ensureDaemon);
    const value = await entry?.handler({} as never);

    expect(entry?.policy.remote).toBe('allow');
    const redacted =
      entry?.policy.remote === 'allow' && entry.policy.redactForRemote
        ? entry.policy.redactForRemote(value, { owner: false })
        : value;
    expect(redacted).toEqual({ ...handle, host: '', port: 0, token: '' });
  });
});
