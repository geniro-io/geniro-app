import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename } from 'node:path';

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  type OpenDialogOptions,
  shell,
  type WebContents,
} from 'electron';
import { z } from 'zod';

import {
  type DaemonHandle,
  type DaemonStartPhase,
  type GitInfo,
  IPC,
  MACHINE_IPC,
  type MicrophoneAccess,
  type Settings,
  type SettingsChangeResult,
  type TaskStartPlaceResult,
} from '../shared/contracts';
import { MAX_MACHINE_FILE_ANSWERS } from '../shared/machines';
import type { RemoteAccessState } from '../shared/remote';
import { SEARCH_MODEL_FAILURE_SENTENCES } from '../shared/search-model';
import { SERVICE_UNREACHABLE } from '../shared/service-words';
import { shareAccountReadings } from './account-readings-push';
import {
  appSettingsSnapshotOf,
  refusedRemoteSettingsKeys,
  REMOTE_REFUSED_SETTINGS_KEYS,
} from './app-settings';
import {
  clearBrowserCache,
  countWorktrees,
  readAppStorage,
} from './app-storage';
import { refusingPreviewSenders } from './artifact-preview';
import {
  cancelBrowserAgentRequest,
  runBrowserAgentRequest,
} from './browser/browser-agent';
import { type BrowserService, resolveAddress } from './browser/browser-service';
import { lastDetection, readClis } from './cli-detect';
import { runCliInstall } from './cli-install';
import { detectionExpectsNewer, runCliUpdate } from './cli-update';
import { createCliUpdateService } from './cli-update-service';
import { createConfigProfileDir } from './config-profile-dir';
import { notifyDaemonStarting } from './daemon-ready-notify';
import type { DaemonSupervisor } from './daemon-supervisor';
import { finishedOracles } from './finished-oracles';
import {
  readChangesBase,
  readChangesTotals,
  readLinkedWorktrees,
} from './git-changes';
import { readCommits } from './git-commits';
import {
  carryChangesToBranch,
  pullBranch,
  readGitHead,
  readGitInfo,
  readGitStamp,
  switchBranch,
} from './git-info';
import { giveKeyboardTo } from './headless';
import {
  ALLOW_REMOTELY,
  allowRemotelyExceptFields,
  allowRemotelyRedacted,
  denyGuests,
  denyRemotely,
  type IpcChannelHandler,
  IpcRegistry,
  type RemoteCaller,
  type RemotePolicy,
} from './ipc-registry';
import {
  accessKeyIdSchema,
  accessKeyNameSchema,
  accessKeyRightSchema,
  addMachineSchema,
  artifactSaveSchema,
  branchNameSchema,
  browserAddressSchema,
  browserBoundsSchema,
  browserCredentialsSchema,
  browserHistoryActionSchema,
  browserOpenUrlSchema,
  browserPopOutTitleSchema,
  browserRunIdSchema,
  browserTabActionSchema,
  browserTabIdSchema,
  browserTabLabelSchema,
  cardPressSchema,
  changeTextRequestSchema,
  chatExportSaveSchema,
  cliKindSchema,
  commitShaSchema,
  configProfileNameSchema,
  detectClisOptionsSchema,
  dockBadgeSchema,
  epicPressSchema,
  epochMsSchema,
  fileLinesRequestSchema,
  finderPathSchema,
  folderArgsSchema,
  folderMethodSchema,
  gitDirSchema,
  knowledgeExportSaveSchema,
  lineFlushRequestIdSchema,
  machineIdSchema,
  memoryExportSaveSchema,
  notificationSchema,
  onboardingInputSchema,
  openTerminalSchema,
  pickFolderStartSchema,
  projectCodeOnBranchSchema,
  pullRequestChangesRefsSchema,
  pullRequestMergeRequestSchema,
  pullRequestRefSchema,
  pullRequestRefsSchema,
  renameMachineSchema,
  retractNotificationSchema,
  revealPathSchema,
  searchByMeaningSchema,
  searchModelFailureSchema,
  settingsChangeSchema,
  settingsDeepPatchSchema,
  settingsPatchSchema,
  storageEntryNameSchema,
  storageEntryNamesSchema,
  taskIdSchema,
  terminalAckCharsSchema,
  terminalColsSchema,
  terminalCreateSchema,
  terminalIdSchema,
  terminalRowsSchema,
  terminalWriteDataSchema,
  threadChangesRequestSchema,
  typedPathSchema,
  unendedSignInIdSchema,
  unsavedEditsSchema,
  voiceInputEnabledSchema,
} from './ipc-schemas';
import {
  flushWindowsThen,
  LINE_FLUSH_RESTART_TIMEOUT_MS,
  lineMeasurementFlush,
} from './line-measurement-flush';
import {
  placeChat,
  prepareChatPlace,
  releaseChat,
} from './machine-chats/chat-place';
import { packChat, putChatCode, readChatCode } from './machine-code/chat-code';
import { codeFolderOf, projectRootOf } from './machine-code/code-store';
import { localFilesOf } from './machine-code/local-files';
import type { MachinesService } from './machines/machines.service';
import { ownWindows } from './machines/own-windows';
import { applyTheme } from './native-appearance';
import { dockBadge } from './notifications/dock-badge';
import { appPermissionAnswer } from './notifications/notification-permission';
import { openNotificationSettings } from './notifications/notification-settings';
import {
  NotificationService,
  type NotificationTarget,
} from './notifications/notifications.service';
import { openInTextEditor } from './open-in-text-editor';
import { openInTerminal } from './open-terminal';
import {
  createPracticeFolder,
  practiceFolderNames,
  removePracticeFolder,
} from './practice-folder';
import { readProjectCode } from './project-code';
import type { PullRequestMerger } from './pull-request-merge';
import {
  readPullRequestChanges,
  readPullRequestCommits,
  readPullRequestsByRef,
} from './pull-requests';
import { readFileLines } from './read-file-lines';
import type { AccessKeysService } from './remote/access-keys.service';
import { afterRemoteAnswer } from './remote/after-answer';
import type { RemoteAccess } from './remote/remote-access';
import { isGuestAsking } from './remote/remote-caller';
import { isExecutable } from './resolve-binary';
import { resolveFolder } from './resolve-folder';
import { revealPath } from './reveal-path';
import { isThreadFolder, readFoldersInUse } from './run-folders';
import { saveArtifact } from './save-artifact';
import { saveChatExport } from './save-chat-export';
import { saveKnowledgeExport } from './save-knowledge-export';
import { saveMemoryExport } from './save-memory-export';
import type { SearchModelService } from './search-model/search-model.service';
import {
  patchSettings,
  readSettings,
  settingsHeld,
  updateSettings,
  updateSettingsIfHeld,
} from './settings';
import { showInFinder } from './show-in-finder';
import type { SpeechModelService } from './speech-model/speech-model.service';
import { readStandLaunch } from './stand-launch';
import { currentTwelveHourClock } from './system-clock';
import {
  readStartPlace,
  refusalTextOf,
  type RunStartDeps,
  startCardPress,
  startEpicPress,
} from './task-run-start';
import type { TerminalSessions } from './terminal-sessions';
import { ThreadChangesReader } from './thread-changes';
import { unsavedEdits } from './unsaved-edits';
import { openUpdateLog } from './update-log';
import type { UpdateService } from './update-service';
import { reportMainLog } from './window-diagnostics';
import {
  pruneDeletedCardWorktree,
  readKeptReasons,
  removeWorktreeOnRequest,
  settleFinishedWorktree,
  worktreesRoot,
} from './worktree-service';

/**
 * A paired device's id, minted by `DeviceRegistry.add` via `node:crypto`'s
 * `randomUUID()`. No schema in `ipc-schemas.ts` names this shape BY INTENT —
 * `taskIdSchema` is a git-ref/path-segment alphabet for a different id, and
 * `terminalIdSchema` happens to also be `z.uuid()` but is documented and
 * named for terminal tabs — so borrowing either would import a schema whose
 * name lies about what it is validating. A narrow one local to this channel
 * is the honest answer.
 */
const remoteDeviceIdSchema = z.uuid();
const remoteDeviceIdsSchema = z.array(z.string().min(1));

/**
 * Register every privileged channel the renderer can invoke. The renderer has
 * no Node/Electron access; each handler here is one entry in the GeniroApi
 * contract exposed via the preload. Returns the built {@link IpcRegistry} so
 * a caller that also runs the LAN gateway can answer the same channels over
 * HTTP through the identical handlers, rather than a second dispatch table
 * that could drift from this one.
 *
 * `remoteAccess` is a GETTER rather than the instance itself: `RemoteAccess`
 * is built from the very `IpcRegistry` this function returns (see
 * `index.ts`), so passing the instance directly would be circular. Every
 * existing caller — both specs — omits it, which is why it is optional; the
 * three channels below are the only thing that needs it, and nothing else
 * here ever exercises them without it wired.
 */
/**
 * `getStatus`'s answer with the daemon handle's token blanked.
 *
 * A remote caller needs the rest of that reply — whether onboarding is done,
 * whether the daemon is connected — and must not be handed the credential
 * riding in the same object. Blanked rather than removed so the shape the
 * renderer is typed against is unchanged; the browser shim replaces the whole
 * handle with the gateway's own coordinates anyway, so nothing downstream
 * reads this field remotely.
 */
function redactDaemonToken(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const status = value as { daemon?: { handle?: DaemonHandle | null } };
  if (!status.daemon?.handle) {
    return value;
  }
  return {
    ...status,
    daemon: {
      ...status.daemon,
      // The ADDRESS goes with the token. It is the daemon's loopback
      // coordinates, which on the device reading this reply name that
      // device's own machine — so it is both useless to a remote client and
      // a fact about this Mac's internals it was never meant to need. The
      // browser shim substitutes the gateway's own origin regardless.
      handle: { ...status.daemon.handle, host: '', port: 0, token: '' },
    },
  };
}

/**
 * A bare `DaemonHandle` with its token and loopback address blanked — the
 * `ensureDaemon` reply, for the reason {@link redactDaemonToken} gives for
 * `getStatus`'s. Anything that is not a handle passes through untouched.
 */
function redactHandleCredential(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('token' in value)) {
    return value;
  }
  return { ...(value as DaemonHandle), host: '', port: 0, token: '' };
}

/**
 * A `RemoteAccessState` with the live pairing code and the QR code's key blanked.
 *
 * A paired device is trusted to use this app, not to enrol OTHER devices —
 * and the whole point of the code is that it is read off the Mac's own
 * screen. Handing it back over the bridge to an already-paired caller would
 * let it read the code once and pass it on, silently defeating the "type
 * what you see on the Mac" model. The owner of a server is the one it is for:
 * their window is the only screen that server has. Applied to all three remote-access
 * channels, since `regenerateRemotePairingCode`/`revokeRemoteDevice` answer
 * the same shape. The desktop Settings pane reaches `RemoteAccess` directly
 * rather than through this bridge, so it keeps them all.
 */
function redactRemoteAccessForRemote(
  value: unknown,
  { owner }: RemoteCaller,
): unknown {
  const state = value as RemoteAccessState;
  return {
    ...state,
    pairingCode: owner ? state.pairingCode : null,
    pairingKey: null,
    pairingCodeExpiresAt: owner ? state.pairingCodeExpiresAt : null,
  };
}

/** The settings whose write does more than change the file. */
type SettingsWriteFields = Pick<
  Partial<Settings>,
  | 'semanticSearch'
  | 'voiceInput'
  | 'cliPaths'
  | 'daemonInspect'
  | 'checkForUpdates'
  | 'updateChannel'
  | 'remoteAccessEnabled'
  | 'theme'
  | 'projectFolder'
  | 'recentFolders'
> & { practice?: { sample?: { folder: string | null } } };

/** Voice input as the renderer reaches it: the model, and what macOS says about the microphone. */
export interface VoiceInputDeps {
  model: SpeechModelService;
  askMicrophoneAccess: () => Promise<MicrophoneAccess>;
  openMicrophoneSettings: () => Promise<void>;
}

const NO_THREADS_FOLDER = 'reads a folder no thread works in';

/** A folder's own branch. The branches and paths of the repository's other working copies stay on the Mac. */
function gitInfoForRemote(value: unknown, { owner }: RemoteCaller): GitInfo {
  const info = value as GitInfo;
  if (owner) {
    return info;
  }
  const { isRepo, branch, dirty, worktreeOf } = info;
  return {
    isRepo,
    branch,
    branches: branch === null ? [] : [branch],
    dirty,
    worktrees: [],
    worktreeOf: worktreeOf === null ? null : basename(worktreeOf),
  };
}

/** Resolved, as git names worktrees by their real path. */
const tasksRoot = (): Promise<string> =>
  realpath(worktreesRoot()).catch(() => worktreesRoot());

/** What the channels act through. What a Geniro without a window has none of is left out. */
export interface IpcDeps {
  supervisor: DaemonSupervisor;
  updates: Pick<
    UpdateService,
    'start' | 'channelChanged' | 'getState' | 'check' | 'install' | 'relaunch'
  >;
  searchModel: SearchModelService;
  terminals: Pick<
    TerminalSessions,
    'create' | 'write' | 'resize' | 'ack' | 'kill' | 'disposeOwner'
  >;
  remoteAccess?: () => RemoteAccess;
  /** Told after a restart from Settings, which the supervisor's `onStarted` does not cover. */
  afterRestart?: (handle: DaemonHandle | null) => void;
  /** The in-app browser; a getter because it exists only once the egress proxy is up. */
  browser?: () => BrowserService;
  /** What a board card's Run press starts with — the deps autopilot's starts use. */
  cardRuns?: RunStartDeps;
  /** Looks for due scheduled fires now; the schedules page asks after a save or a run-now. */
  nudgeSchedules?: () => void;
  /** Sweeps the armed projects now; the window asks on every project change it hears. */
  nudgeAutopilot?: () => void;
  voiceInput?: VoiceInputDeps;
  merger?: () => PullRequestMerger;
  machines?: () => MachinesService;
  accessKeys?: () => AccessKeysService;
}

export function registerIpc({
  supervisor,
  updates,
  searchModel,
  terminals,
  remoteAccess,
  afterRestart,
  browser,
  cardRuns,
  nudgeSchedules,
  nudgeAutopilot,
  voiceInput,
  merger,
  machines,
  accessKeys,
}: IpcDeps): IpcRegistry {
  // One instance for the app's lifetime, reading settings through the same
  // function every other handler here does — so the toggle it consults is
  // always the file's current state, never a value captured at registration.
  const notifications = new NotificationService(readSettings);
  appPermissionAnswer.onChange(() => {
    for (const win of ownWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.onNotificationPermission);
      }
    }
  });
  const cliUpdates = createCliUpdateService({
    run: (kind) => {
      const settings = readSettings();
      return runCliUpdate(kind, settings, {
        expectsNewer: detectionExpectsNewer(kind, lastDetection()),
      });
    },
    broadcast: (state) => {
      for (const win of ownWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send(IPC.onCliUpdates, state);
        }
      }
    },
  });

  const registry = new IpcRegistry();
  // The one seam every channel below goes through: it registers with Electron
  // exactly as a bare `ipcMain.handle` call would, and records the same
  // handler under the channel's remote policy — so the two can never disagree
  // about what a channel does.
  const handle = (
    channel: string,
    policy: RemotePolicy,
    fn: IpcChannelHandler,
  ): void => {
    ipcMain.handle(channel, refusingPreviewSenders(fn));
    registry.register(channel, policy, fn);
  };

  // A window's shells die with its document: on close, on a renderer crash, and
  // on a reload — the reloaded page has no tabs left to show them in. The reload
  // is caught on `did-navigate`, never `did-start-navigation`: that one also
  // fires for a navigation `will-navigate` then BLOCKS, which would hang up every
  // shell under a page that never went anywhere.
  const watchedOwners = new WeakSet<WebContents>();
  const watchTerminalOwner = (contents: WebContents): void => {
    if (watchedOwners.has(contents)) {
      return;
    }
    watchedOwners.add(contents);
    const ownerId = contents.id;
    contents.once('destroyed', () => terminals.disposeOwner(ownerId));
    contents.on('render-process-gone', () => terminals.disposeOwner(ownerId));
    contents.on('did-navigate', () => terminals.disposeOwner(ownerId));
  };

  // The shell channels answer the window's own top-level document alone. Nothing
  // else can reach a preload today; this keeps it so should a frame ever appear,
  // since these are the channels that end in an interactive shell.
  const terminalOwner = (event: IpcMainInvokeEvent): WebContents => {
    if (event.senderFrame !== event.sender.mainFrame) {
      throw new Error('terminals are available to the top-level page only');
    }
    return event.sender;
  };

  /**
   * Restart the daemon and hand the new coordinates to EVERY window, not only
   * the one that asked.
   *
   * A restart mints a fresh port and a fresh token, so a window still holding
   * the previous handle is talking to a daemon that no longer exists — which
   * was already true of a second window before this, and is unconditionally
   * true of a caller that has no window at all. The LAN gateway is that
   * caller: a phone changing a setting arrives over HTTP with no
   * `WebContents` to answer to, and keying the announcement on the sender is
   * the only thing that made these channels desktop-only.
   */
  const restartAndNotify = async (): Promise<void> => {
    // The restart stops the daemon the windows are posting to, so it waits for what they hold first, as a
    // quit does.
    const handle = await flushWindowsThen(
      ownWindows(),
      () => supervisor.getHandle(),
      () => supervisor.restart(),
      LINE_FLUSH_RESTART_TIMEOUT_MS,
    );
    for (const window of ownWindows()) {
      window.webContents.send(IPC.onDaemonRestarted, handle);
    }
    afterRestart?.(handle);
  };

  handle(IPC.getStatus, allowRemotelyRedacted(redactDaemonToken), () => {
    const settings = readSettings();
    return {
      onboardingComplete: settings.onboardingComplete,
      daemon: {
        connected: supervisor.isConnected(),
        handle: supervisor.getHandle(),
        migrating: supervisor.getMigration(),
      },
      isPackaged: app.isPackaged,
      appVersion: app.getVersion(),
      standLaunch: readStandLaunch(process.env),
      twelveHourClock: currentTwelveHourClock(),
    };
  });

  // The handle carries the daemon's per-launch bearer token, which is the
  // master key to everything the daemon can do. A remote caller needs no
  // handle at all — the gateway injects that credential itself on every
  // proxied call, and the browser shim synthesises coordinates pointing at
  // the gateway's own origin. So this channel is pure credential delivery
  // over the network, and it is refused rather than merely unused.
  handle(
    IPC.getDaemonHandle,
    denyRemotely(
      "carries the daemon's own bearer token — the gateway supplies that " +
        'server-side and a remote client never needs it',
    ),
    () => supervisor.getHandle(),
  );

  // The connection banner's Retry. `start()` answers with the daemon it holds
  // when that one still answers, adopts or spawns one otherwise, and tells the
  // windows about a NEW one itself (`onStarted` in `index.ts`) — so this only
  // has to hand the caller its handle.
  //
  // ALLOWED remotely, with the credential blanked: a phone whose Mac's daemon
  // died has no other way back, and it can already restart that daemon by
  // changing a setting that needs one (`updateSettings`). This is strictly
  // less — it starts a daemon only where none answers, and never replaces or
  // reconfigures one that does.
  // Every window and every paired device hears how the start stands, so one
  // asked for anywhere reads as starting everywhere.
  const announceStart = (phase: DaemonStartPhase): void => {
    notifyDaemonStarting(ownWindows(), phase);
    remoteAccess?.().daemonStarting(phase);
  };
  handle(
    IPC.ensureDaemon,
    allowRemotelyRedacted(redactHandleCredential),
    async () => {
      announceStart('starting');
      try {
        const started = await supervisor.start();
        announceStart('started');
        return started;
      } catch (err) {
        announceStart('failed');
        throw err;
      }
    },
  );

  handle(
    IPC.resolveFolder,
    denyRemotely('looks for folders on the computer running geniro'),
    (_event, path: unknown) => resolveFolder(typedPathSchema.parse(path)),
  );
  handle(
    IPC.pickProjectFolder,
    denyRemotely('opens a native folder picker on the computer running geniro'),
    async (event, start: unknown) => {
      const parsed = pickFolderStartSchema.safeParse(start);
      const defaultPath = parsed.success ? parsed.data : undefined;
      const options: OpenDialogOptions = {
        properties: ['openDirectory', 'createDirectory'],
        // A DIRECTORY here opens the dialog inside it, which is the point: the
        // folder the field holds is the one a reader is deciding whether to
        // replace, not the last place any dialog happened to be left.
        ...(defaultPath === undefined ? {} : { defaultPath }),
      };
      // A sheet of the asking window: a free-standing panel lets the user open
      // another chat meanwhile, and its answer would land there.
      const owner = BrowserWindow.fromWebContents(event.sender);
      const result =
        owner === null
          ? await dialog.showOpenDialog(options)
          : await dialog.showOpenDialog(owner, options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  );

  handle(
    IPC.pickAgentBinary,
    denyRemotely('opens a native file picker on the computer running geniro'),
    async () => {
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  );

  handle(
    IPC.pickTaskFiles,
    denyRemotely('opens a native file picker on the computer running geniro'),
    async () => {
      const result = await dialog.showOpenDialog({
        // No `filters`: a task's attachment is whatever the work needs — an
        // archive, a spreadsheet, a log, a design file — and a filter list here
        // could only ever be a guess that hides the one the user came for.
        properties: ['openFile', 'multiSelections'],
      });
      return result.canceled ? [] : result.filePaths;
    },
  );

  handle(IPC.getSettings, ALLOW_REMOTELY, () => readSettings());
  // A settings card's Apply, and the app's own edits of shared lists and picks.
  // The patch is refused remotely by the same list as updateSettings, and
  // written only while each patched field still holds `expected`.
  const applySettingsChangeRemotePolicy: RemotePolicy = {
    remote: 'allow',
    refuseRemoteArgs: (args) => {
      const change = args[0];
      const patch =
        typeof change === 'object' && change !== null
          ? (change as { patch?: unknown }).patch
          : undefined;
      if (typeof patch !== 'object' || patch === null) {
        return null;
      }
      const named = refusedRemoteSettingsKeys(patch as Record<string, unknown>);
      return named.length === 0
        ? null
        : `sets a field the desktop alone may set (refused: ${named.join(', ')})`;
    },
  };
  handle(
    IPC.applySettingsChange,
    applySettingsChangeRemotePolicy,
    async (_event, change: unknown): Promise<SettingsChangeResult> => {
      const parsed = settingsChangeSchema.safeParse(change);
      if (!parsed.success) {
        return {
          ok: false,
          reason: 'invalid',
          message: 'the change does not parse',
        };
      }
      const { semanticSearch, ...patch } = parsed.data.patch;
      const { semanticSearch: expectedSearch, ...expected } =
        parsed.data.expected;
      const moved = {
        ok: false,
        reason: 'changed',
        message: 'a setting moved since the card was shown',
      } as const;
      // Every patched key, the switch included, must still hold what the card
      // showed before anything is written or downloaded.
      if (
        (semanticSearch !== undefined &&
          readSettings().semanticSearch.enabled !== expectedSearch?.enabled) ||
        !settingsHeld(patch, expected)
      ) {
        return moved;
      }
      // The switch runs first, through the write Settings → Knowledge and search uses, so a
      // failed download leaves every other field as it was.
      if (semanticSearch !== undefined) {
        const state = await searchModel.setEnabled(semanticSearch.enabled);
        if (
          semanticSearch.enabled &&
          (state.phase === 'failed' || state.phase === 'unsupported')
        ) {
          return {
            ok: false,
            reason: 'invalid',
            message:
              state.reason === null
                ? 'search by meaning is not available on this Mac'
                : SEARCH_MODEL_FAILURE_SENTENCES[state.reason],
          };
        }
      }
      if (Object.keys(patch).length > 0) {
        const written = updateSettingsIfHeld(patch, expected);
        if (!written.ok) {
          return semanticSearch === undefined
            ? moved
            : {
                ok: false,
                reason: 'changed',
                message:
                  'a setting moved while search by meaning was being switched; search by meaning is already switched',
              };
        }
      }
      if (patch.theme !== undefined) {
        applyTheme(patch.theme);
      }
      return {
        ok: true,
        revision: appSettingsSnapshotOf(readSettings()).revision,
      };
    },
  );

  // `cliPaths` becomes the spawned agent BINARY, and `daemonInspect` opens
  // the node inspector on loopback — this repo's own words for that are
  // "code execution inside the daemon" (apps/ui/src/main/AGENTS.md → App updates). A
  // pairing code must not buy either, so both are refused on the remote
  // path alone — the desktop keeps them, since `refuseRemoteArgs` is never
  // consulted for a plain `ipcMain.handle` call.
  const updateSettingsRemotePolicy = allowRemotelyExceptFields(
    // `sharing` names the commands an upload runs and lets agents publish
    // pages through the user's own logins: the desktop's call alone.
    // The auto-forget window arms a sweep that forgets memory on its own clock,
    // and removing unhelpful entries forgets them on the marks of other threads.
    // `resourceAlerts` reaches the daemon's desktop-only config route.
    // `lessons` picks what a reflection spends, through another such route.
    // `toolCallLogRetentionDays` arms a sweep that deletes the tool log.
    // `practice` names the items Remove sample items deletes.
    [...REMOTE_REFUSED_SETTINGS_KEYS],
    'sets a field the desktop alone may set',
  );
  // A path saved earlier may have gone since; only a changed one is checked.
  const assertNewCliPathsRun = (paths: Settings['cliPaths']): void => {
    const saved: Partial<Record<string, string>> = readSettings().cliPaths;
    for (const [kind, path] of Object.entries(paths)) {
      if (path !== saved[kind] && !isExecutable(path)) {
        throw new Error(
          `${path} is not a program Geniro can run. Check the path, or clear it and Geniro looks for the agent by itself.`,
        );
      }
    }
  };
  const runningDaemon = async () =>
    supervisor.getHandle() ?? (await supervisor.start());
  // Recent choices and project folders prove nothing here: a paired device writes both.
  const isAnyThreadsFolder = async (folder: string): Promise<boolean> => {
    const held = await isThreadFolder(await runningDaemon(), folder);
    if (held === null) {
      throw new Error(SERVICE_UNREACHABLE);
    }
    return held;
  };
  const anyThreadsFolder = {
    remote: 'allow',
    refuseRemoteArgs: async ([dir]) =>
      typeof dir === 'string' && (await isAnyThreadsFolder(dir))
        ? null
        : NO_THREADS_FOLDER,
  } satisfies RemotePolicy;
  /** A folder picked on this computer, or one the daemon has a project or a chat in. It opens nothing. */
  const assertGuestMayPick = async (folder: string): Promise<void> => {
    if (!isGuestAsking()) {
      return;
    }
    const { projectFolder, recentFolders } = readSettings();
    if (folder === projectFolder || recentFolders.includes(folder)) {
      return;
    }
    const inUse = await readFoldersInUse(await runningDaemon());
    if (inUse === null) {
      throw new Error(SERVICE_UNREACHABLE);
    }
    if (!inUse.includes(folder)) {
      throw new Error('Geniro does not work in that folder');
    }
  };
  const settingsWrite =
    <P extends SettingsWriteFields>(
      schema: z.ZodType<P>,
      write: (patch: P) => Settings,
    ): IpcChannelHandler =>
    async (_event, patch: unknown) => {
      const parsed = schema.parse(patch);
      for (const folder of [
        parsed.projectFolder ?? [],
        parsed.recentFolders ?? [],
      ].flat()) {
        await assertGuestMayPick(folder);
      }
      assertNewCliPathsRun(parsed.cliPaths ?? {});
      const practiceFolder = parsed.practice?.sample?.folder;
      if (
        typeof practiceFolder === 'string' &&
        !(await practiceFolderNames(app.getPath('userData'))).includes(
          practiceFolder,
        )
      ) {
        throw new Error(
          'practice.sample.folder may only name the sample folder',
        );
      }
      const settings = write(
        // Both switches are main's: a download that fails turns one off between the page's read and this write.
        {
          ...parsed,
          ...(parsed.semanticSearch === undefined
            ? {}
            : {
                semanticSearch: {
                  ...parsed.semanticSearch,
                  enabled: readSettings().semanticSearch.enabled,
                },
              }),
          ...(parsed.voiceInput === undefined
            ? {}
            : {
                voiceInput: {
                  ...parsed.voiceInput,
                  mode: readSettings().voiceInput.mode,
                },
              }),
        },
      );
      // Both are read when the daemon PROCESS is launched — CLI paths ride its
      // env, the inspector is a launch flag — so neither can take effect on the
      // running one. Respawning here is what makes the toggle mean what it
      // says the moment it is flipped.
      if (parsed.cliPaths !== undefined || parsed.daemonInspect !== undefined) {
        await restartAndNotify();
      }
      // Re-armed on the spot rather than at the next launch: switching automatic
      // checks ON and being told nothing until tomorrow is a switch that appears
      // not to work.
      if (parsed.checkForUpdates !== undefined) {
        updates.start(parsed.checkForUpdates);
      }
      if (parsed.updateChannel !== undefined) {
        updates.channelChanged();
      }
      // Same shape, same reasoning: a listener bind/unbind, not a daemon
      // respawn, so the switch must take effect on this write rather than at
      // the next launch. Guarded on `remoteAccess` being wired for the SAME
      // reason `getRemoteAccess` above throws instead of no-op-ing — every
      // existing caller of `registerIpc` omits it and never sends this key.
      if (parsed.remoteAccessEnabled !== undefined && remoteAccess) {
        const apply = (): Promise<void> => remoteAccess().sync();
        // Off closes the connection a paired device's answer rides on.
        if (parsed.remoteAccessEnabled || !afterRemoteAnswer(apply)) {
          await apply();
        }
      }
      // Applied on the spot, and applied HERE rather than in the renderer: this
      // one write themes the OS chrome the app does not paint AND, through
      // `prefers-color-scheme`, the page itself — so the renderer needs no push
      // channel to be told, and the two cannot disagree. `applyTheme` rather than
      // `applyNativeAppearance` because a window already open also has its own
      // ground to repaint, which is a construction option nothing else re-reads.
      if (parsed.theme !== undefined) {
        applyTheme(parsed.theme);
      }
      return settings;
    };
  handle(
    IPC.updateSettings,
    updateSettingsRemotePolicy,
    settingsWrite(settingsPatchSchema, updateSettings),
  );
  handle(
    IPC.patchSettings,
    updateSettingsRemotePolicy,
    settingsWrite(settingsDeepPatchSchema, patchSettings),
  );

  handle(IPC.detectClis, ALLOW_REMOTELY, async (_event, options: unknown) => {
    const reading = await readClis(
      readSettings(),
      detectClisOptionsSchema.parse(options ?? {}).maxAgeMs,
    );
    const daemon = supervisor.getHandle();
    return shareAccountReadings(daemon, reading, (message) => {
      void reportMainLog(daemon, 'warn', message, {
        source: 'account-readings',
      });
    });
  });

  // Never rejects: every failure is reported IN the result, because the card
  // has somewhere to say what the updater did and an IPC rejection reaches the
  // renderer as an opaque `Error invoking remote method`.
  handle(IPC.updateCli, ALLOW_REMOTELY, (_event, kind: unknown) =>
    cliUpdates.update(cliKindSchema.parse(kind)),
  );
  handle(IPC.getCliUpdates, ALLOW_REMOTELY, () => cliUpdates.getState());
  handle(IPC.forgetCliUpdateResults, ALLOW_REMOTELY, () =>
    cliUpdates.forgetResults(),
  );

  handle(
    IPC.createConfigProfileDir,
    denyGuests('creates a folder on the computer running geniro'),
    (_event, agent: unknown, name: unknown) =>
      createConfigProfileDir(
        app.getPath('userData'),
        cliKindSchema.parse(agent),
        configProfileNameSchema.parse(name),
      ),
  );

  handle(
    IPC.createPracticeFolder,
    denyRemotely('the practice runs on the desktop only'),
    () => createPracticeFolder(app.getPath('userData')),
  );
  handle(
    IPC.removePracticeFolder,
    denyRemotely('the practice runs on the desktop only'),
    () => {
      const daemon = supervisor.getHandle();
      return removePracticeFolder(app.getPath('userData'), () =>
        daemon === null ? Promise.resolve(null) : readFoldersInUse(daemon),
      );
    },
  );

  // Allowed remotely for the updater's reason: what runs is the vendor's fixed
  // installer, never anything the caller supplies, and a paired device can
  // already run agents on this machine.
  handle(IPC.installCli, ALLOW_REMOTELY, (_event, kind: unknown) =>
    runCliInstall(cliKindSchema.parse(kind), readSettings()),
  );

  handle(
    IPC.pickTeamImport,
    denyRemotely('opens a native file picker on the computer running geniro'),
    async () => {
      const result = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Geniro team', extensions: ['yaml', 'yml'] }],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  );

  handle(
    IPC.pickTeamExport,
    denyRemotely('opens a native save dialog on the computer running geniro'),
    async (_event, defaultName: unknown) => {
      const result = await dialog.showSaveDialog({
        defaultPath:
          typeof defaultName === 'string' && defaultName.length > 0
            ? defaultName
            : 'team.team.yaml',
        filters: [{ name: 'Geniro team', extensions: ['yaml', 'yml'] }],
      });
      return result.canceled ? null : (result.filePath ?? null);
    },
  );

  // No input on any of the three: what to check and what to install are main's
  // own facts (the release feed, this bundle's path), and a renderer that could
  // name either would be a renderer that could point the installer somewhere.
  handle(IPC.getUpdateState, ALLOW_REMOTELY, () => updates.getState());
  handle(IPC.checkForUpdates, ALLOW_REMOTELY, () => updates.check());
  handle(
    IPC.installUpdate,
    denyRemotely(
      'downloads and swaps the app bundle on the computer running geniro',
    ),
    () => updates.install(),
  );
  handle(
    IPC.relaunchForUpdate,
    denyRemotely('quits and relaunches the app on the computer running geniro'),
    () => updates.relaunch(),
  );
  handle(
    IPC.openUpdateLog,
    denyRemotely('opens a file on the computer running geniro'),
    () => openUpdateLog(),
  );

  // Reads answer the same to every caller. Every write is the desktop's alone:
  // the download and the files it leaves are main's own work on this computer.
  handle(IPC.getSearchModelState, ALLOW_REMOTELY, () => searchModel.getState());
  handle(
    IPC.setSearchByMeaning,
    denyRemotely(
      'turns search by meaning on or off on the computer running geniro',
    ),
    (_event, enabled: unknown) =>
      searchModel.setEnabled(searchByMeaningSchema.parse(enabled)),
  );
  handle(
    IPC.cancelSearchModelDownload,
    denyRemotely(
      'cancels the search model download on the computer running geniro',
    ),
    () => searchModel.cancel(),
  );
  handle(
    IPC.retrySearchModelDownload,
    denyRemotely(
      'retries the search model download on the computer running geniro',
    ),
    () => searchModel.retry(),
  );
  handle(
    IPC.updateSearchModel,
    denyRemotely(
      'downloads a newer search model on the computer running geniro',
    ),
    () => searchModel.update(),
  );
  handle(
    IPC.deleteSearchModel,
    denyRemotely(
      'deletes the search model and its index on the computer running geniro',
    ),
    () => searchModel.deleteModel(),
  );

  const voice = (): VoiceInputDeps => {
    if (voiceInput === undefined) {
      throw new Error('voice input is not set up');
    }
    return voiceInput;
  };
  handle(
    IPC.getSpeechModelState,
    denyRemotely('reads the speech model of the computer running geniro'),
    () => voice().model.getState(),
  );
  handle(
    IPC.setVoiceInputEnabled,
    denyRemotely('turns voice input on or off on the computer running geniro'),
    async (_event, enabled: unknown) => {
      await voice().model.setEnabled(voiceInputEnabledSchema.parse(enabled));
      return readSettings();
    },
  );
  handle(
    IPC.downloadSpeechModel,
    denyRemotely('downloads the speech model to the computer running geniro'),
    () => voice().model.download(),
  );
  handle(
    IPC.updateSpeechModel,
    denyRemotely('updates the speech model on the computer running geniro'),
    () => voice().model.update(),
  );
  handle(
    IPC.cancelSpeechModelDownload,
    denyRemotely(
      'cancels the speech model download on the computer running geniro',
    ),
    () => voice().model.cancel(),
  );
  handle(
    IPC.deleteSpeechModel,
    denyRemotely('deletes the speech model on the computer running geniro'),
    () => voice().model.deleteModel(),
  );
  handle(
    IPC.askMicrophoneAccess,
    denyRemotely('asks for the microphone of the computer running geniro'),
    () => voice().askMicrophoneAccess(),
  );
  handle(
    IPC.openMicrophoneSettings,
    denyRemotely(
      'opens the macOS Microphone settings pane on the computer running geniro',
    ),
    () => voice().openMicrophoneSettings(),
  );

  handle(
    IPC.readProjectCode,
    anyThreadsFolder,
    (_event, dir: unknown, onBranch: unknown) =>
      readProjectCode(
        gitDirSchema.parse(dir),
        projectCodeOnBranchSchema.parse(onBranch),
      ),
  );
  handle(
    IPC.getGitInfo,
    { ...anyThreadsFolder, redactForRemote: gitInfoForRemote },
    (_event, dir: unknown) => readGitInfo(gitDirSchema.parse(dir)),
  );
  handle(IPC.getGitStamp, anyThreadsFolder, (_event, dir: unknown) =>
    readGitStamp(gitDirSchema.parse(dir)),
  );
  // A paired phone names the thread; which folders that is, main finds itself.
  const threadChanges = new ThreadChangesReader(
    () => supervisor.getHandle(),
    tasksRoot,
  );
  const threadFolderPolicy: RemotePolicy = {
    remote: 'allow',
    refuseRemoteArgs: async ([dir, , runId]) =>
      typeof dir === 'string' &&
      typeof runId === 'string' &&
      (await threadChanges.holds(runId, dir))
        ? null
        : 'reads a folder that is not one of the thread’s own',
  };
  handle(IPC.getThreadChanges, ALLOW_REMOTELY, (_event, request: unknown) =>
    threadChanges.changes(threadChangesRequestSchema.parse(request)),
  );
  handle(IPC.getChangeTexts, ALLOW_REMOTELY, (_event, request: unknown) =>
    threadChanges.texts(changeTextRequestSchema.parse(request)),
  );
  const memberCommitsDeny = denyGuests(
    'reads any folder of the computer running geniro for the desktop window’s commit figures — a remote device does not count them',
  );
  handle(
    IPC.getChangesBase,
    memberCommitsDeny,
    (_event, dir: unknown, sha: unknown) =>
      readChangesBase(gitDirSchema.parse(dir), commitShaSchema.parse(sha)),
  );
  handle(
    IPC.readFileLines,
    denyGuests(
      'reads files of a folder on the computer running geniro — a remote device shows the diff without the lines around it',
    ),
    (_event, request: unknown) =>
      readFileLines(fileLinesRequestSchema.parse(request)),
  );
  handle(
    IPC.listWorktrees,
    memberCommitsDeny,
    async (_event, dir: unknown, startedAt: unknown) =>
      (await readLinkedWorktrees(gitDirSchema.parse(dir), {
        createdAfterMs: epochMsSchema.parse(startedAt),
        tasksRoot: await tasksRoot(),
      })) ?? [],
  );
  // The line measurement's two reads are a desktop window's alone, this Mac's or another's that
  // shows a chat of this machine: a total reads every untracked file in the tree, which a paired
  // device has no reason to ask for.
  const lineMeasurementDeny = denyGuests(
    'measures a folder for the desktop window’s line totals — a paired device does not measure',
  );
  handle(IPC.getGitHead, lineMeasurementDeny, (_event, dir: unknown) =>
    readGitHead(gitDirSchema.parse(dir)),
  );
  handle(
    IPC.getChangesTotals,
    lineMeasurementDeny,
    (_event, dir: unknown, sha: unknown) =>
      readChangesTotals(gitDirSchema.parse(dir), commitShaSchema.parse(sha)),
  );

  // Shape-validated for the reason `openInTerminal` below is: every field here
  // becomes argv for `gh`.
  handle(IPC.getPullRequestsByRef, ALLOW_REMOTELY, (_event, refs: unknown) =>
    readPullRequestsByRef(pullRequestRefsSchema.parse(refs)),
  );
  handle(IPC.getPullRequestChanges, ALLOW_REMOTELY, (_event, refs: unknown) =>
    readPullRequestChanges(pullRequestChangesRefsSchema.parse(refs)),
  );
  handle(
    IPC.listCommits,
    threadFolderPolicy,
    (_event, dir: unknown, baseSha: unknown) =>
      readCommits(gitDirSchema.parse(dir), commitShaSchema.parse(baseSha)),
  );
  handle(IPC.getPullRequestCommits, ALLOW_REMOTELY, (_event, refs: unknown) =>
    readPullRequestCommits(pullRequestChangesRefsSchema.parse(refs)),
  );
  // A paired phone merges with the same confirmation as the Mac (user decision).
  const pullRequestMerger = (): PullRequestMerger => {
    if (merger === undefined) {
      throw new Error('merging is not available');
    }
    return merger();
  };
  handle(IPC.readPullRequestMerge, ALLOW_REMOTELY, (_event, ref: unknown) =>
    pullRequestMerger().read(pullRequestRefSchema.parse(ref)),
  );
  handle(IPC.mergePullRequest, ALLOW_REMOTELY, (_event, request: unknown) =>
    pullRequestMerger().merge(pullRequestMergeRequestSchema.parse(request)),
  );

  const getMachines = (): MachinesService => {
    if (!machines) {
      throw new Error('Machines are added in Geniro on a Mac.');
    }
    return machines();
  };

  // Shape-validated here rather than trusted: this ends in an executable
  // script the main process writes and hands to LaunchServices.
  handle(
    IPC.openInTerminal,
    denyRemotely(
      "hands the conversation off to the user's own terminal app on the computer running geniro",
    ),
    async (_event, input: unknown) => {
      const { machine, ...target } = openTerminalSchema.parse(input);
      if (machine === undefined) {
        await openInTerminal(target);
        return;
      }
      const { file, args } = await getMachines().terminal(machine, {
        cwd: target.cwd,
        command: [target.command, ...target.args],
      });
      await openInTerminal({ command: file, args, cwd: homedir() });
    },
  );

  // The in-app terminal panel. Every call acts on the SENDER's own shells, so a
  // window can neither type into nor learn of another's. This does hand the
  // renderer a shell — no new reach: its daemon token can already start an
  // agent with auto-approval in any folder.
  const terminalDeny = denyRemotely(
    "scoped to the calling window's own WebContents — a remote call has none to own a shell with",
  );
  handle(IPC.terminalCreate, terminalDeny, (event, input: unknown) => {
    const owner = terminalOwner(event);
    const { machine, ...asked } = terminalCreateSchema.parse(input);
    watchTerminalOwner(owner);
    return machine === undefined
      ? terminals.create(owner, asked)
      : getMachines()
          .terminal(machine, { cwd: asked.cwd ?? null })
          .then((program) => terminals.create(owner, asked, program));
  });
  handle(IPC.terminalWrite, terminalDeny, (event, id: unknown, data: unknown) =>
    terminals.write(
      terminalOwner(event),
      terminalIdSchema.parse(id),
      terminalWriteDataSchema.parse(data),
    ),
  );
  handle(
    IPC.terminalResize,
    terminalDeny,
    (event, id: unknown, cols: unknown, rows: unknown) =>
      terminals.resize(
        terminalOwner(event),
        terminalIdSchema.parse(id),
        terminalColsSchema.parse(cols),
        terminalRowsSchema.parse(rows),
      ),
  );
  handle(IPC.terminalAck, terminalDeny, (event, id: unknown, chars: unknown) =>
    terminals.ack(
      terminalOwner(event),
      terminalIdSchema.parse(id),
      terminalAckCharsSchema.parse(chars),
    ),
  );
  handle(IPC.terminalKill, terminalDeny, (event, id: unknown) =>
    terminals.kill(terminalOwner(event), terminalIdSchema.parse(id)),
  );

  // A window's answer to the quit-time flush (`line-measurement-flush.ts`): it has posted what it was
  // holding, so the quit may stop the daemon. Only the desktop window is ever asked, so a remote call has
  // no flush to answer and is refused.
  const lineFlushDeny = denyRemotely(
    'answers a flush main asks of the desktop window — a remote caller has none pending',
  );
  handle(
    IPC.lineMeasurementsFlushed,
    lineFlushDeny,
    (event, requestId: unknown) =>
      lineMeasurementFlush.acknowledge(
        event.sender.id,
        lineFlushRequestIdSchema.parse(requestId),
      ),
  );
  handle(
    IPC.editsSaved,
    lineFlushDeny,
    (event, requestId: unknown, unsaved: unknown) =>
      unsavedEdits.acknowledge(
        event.sender.id,
        lineFlushRequestIdSchema.parse(requestId),
        unsavedEditsSchema.parse(unsaved),
      ),
  );

  // The name is what reaches a PATH here (the dialog's starting point), so it
  // is validated as a bare filename; the content is only ever written to what
  // the user then picks. See `chatExportSaveSchema`.
  handle(
    IPC.saveChatExport,
    denyRemotely('opens a native save dialog on the computer running geniro'),
    (_event, input: unknown) =>
      saveChatExport(chatExportSaveSchema.parse(input)),
  );

  handle(
    IPC.saveArtifact,
    denyRemotely('opens a native save dialog on the computer running geniro'),
    (_event, input: unknown) => saveArtifact(artifactSaveSchema.parse(input)),
  );

  handle(
    IPC.saveMemoryExport,
    denyRemotely('opens a native save dialog on the computer running geniro'),
    (_event, markdown: unknown) =>
      saveMemoryExport(memoryExportSaveSchema.parse(markdown)),
  );

  handle(
    IPC.saveKnowledgeExport,
    denyRemotely('opens a native save dialog on the computer running geniro'),
    (_event, input: unknown) =>
      saveKnowledgeExport(knowledgeExportSaveSchema.parse(input)),
  );

  // ALLOW_REMOTELY: a paired phone presses Run too. The press names only the
  // card — main reads the folder the daemon holds for it, makes the worktree
  // under its own userData folder and starts the run on the loopback route a
  // paired device may not call.
  handle(IPC.startTaskRun, ALLOW_REMOTELY, async (_event, press: unknown) => {
    const parsed = cardPressSchema.parse(press);
    const daemon = supervisor.getHandle();
    if (daemon === null || cardRuns === undefined) {
      return { ok: false, error: SERVICE_UNREACHABLE };
    }
    return startCardPress(cardRuns, daemon, parsed, (line) => {
      void reportMainLog(daemon, 'warn', line, { source: 'worktree' });
    });
  });

  // ALLOW_REMOTELY: a phone plans and checks an epic too; the press names only the card.
  handle(IPC.startEpicRun, ALLOW_REMOTELY, async (_event, press: unknown) => {
    const parsed = epicPressSchema.parse(press);
    const daemon = supervisor.getHandle();
    if (daemon === null || cardRuns === undefined) {
      return { ok: false, error: SERVICE_UNREACHABLE };
    }
    return startEpicPress(cardRuns, daemon, parsed);
  });

  // ALLOW_REMOTELY: read before the press above, and names only the card too.
  handle(
    IPC.getTaskStartPlace,
    ALLOW_REMOTELY,
    async (_event, taskId: unknown): Promise<TaskStartPlaceResult> => {
      const parsed = taskIdSchema.parse(taskId);
      const daemon = supervisor.getHandle();
      if (daemon === null || cardRuns === undefined) {
        return { ok: false, error: SERVICE_UNREACHABLE };
      }
      try {
        return {
          ok: true,
          place: await readStartPlace(cardRuns, daemon, parsed),
        };
      } catch (error) {
        return { ok: false, error: refusalTextOf(error) };
      }
    },
  );

  // Whose work the daemon calls finished, asked right before a removal.
  const finished = finishedOracles(() => supervisor.getHandle());
  handle(IPC.nudgeSchedules, ALLOW_REMOTELY, () => {
    nudgeSchedules?.();
  });
  handle(
    IPC.nudgeAutopilot,
    denyRemotely('the Mac window hears every project change and asks itself'),
    () => {
      nudgeAutopilot?.();
    },
  );
  handle(IPC.pruneTaskWorktree, ALLOW_REMOTELY, (_event, taskId: unknown) =>
    pruneDeletedCardWorktree(taskIdSchema.parse(taskId), finished.task),
  );

  handle(IPC.settleTaskWorktree, ALLOW_REMOTELY, (_event, taskId: unknown) =>
    settleFinishedWorktree(taskIdSchema.parse(taskId), finished.task),
  );
  handle(IPC.readKeptWorktrees, ALLOW_REMOTELY, () => readKeptReasons());

  // All three mutate the USER's own checkout — not an app-owned worktree — with
  // no one at the Mac to notice files changing under an editor that has that
  // folder open. `startTaskRun`/`settleTaskWorktree` above are the safe half
  // of this same list: they act on a directory this app made under its own
  // data folder, which is why they stay allowed.
  handle(
    IPC.switchBranch,
    denyGuests(
      "switches the branch checked out in the user's own working folder on the computer running geniro",
    ),
    (_event, dir: unknown, branch: unknown) =>
      switchBranch(gitDirSchema.parse(dir), branchNameSchema.parse(branch)),
  );
  handle(
    IPC.pullBranch,
    denyGuests(
      "pulls into the user's own working folder on the computer running geniro",
    ),
    (_event, dir: unknown) => pullBranch(gitDirSchema.parse(dir)),
  );
  handle(
    IPC.carryChangesToBranch,
    denyGuests(
      "switches the branch checked out in the user's own working folder on the computer running geniro",
    ),
    (_event, dir: unknown, branch: unknown) =>
      carryChangesToBranch(
        gitDirSchema.parse(dir),
        branchNameSchema.parse(branch),
      ),
  );

  // Reveals, never opens, and only inside the daemon's log directory — the
  // confinement lives in `revealPath` beside the reason for it.
  handle(
    IPC.revealPath,
    denyRemotely('opens a Finder window on the computer running geniro'),
    (_event, path: unknown) => revealPath(revealPathSchema.parse(path)),
  );

  // A path an agent named, from its page's button or a chat link: opens a plain
  // folder, reveals anything else.
  handle(
    IPC.showInFinder,
    denyRemotely('opens a Finder window on the computer running geniro'),
    (_event, path: unknown) => showInFinder(finderPathSchema.parse(path)),
  );

  // A text file an agent named, in the user's text editor (`open -t`), which
  // shows a script as text rather than running it.
  handle(
    IPC.openInTextEditor,
    denyRemotely('opens an editor on the computer running geniro'),
    (_event, path: unknown) => openInTextEditor(finderPathSchema.parse(path)),
  );

  // Settings → Storage. Every name is one segment the schema bounds, joined
  // onto the data folder by main; a phone may not delete the Mac's files.
  handle(
    IPC.getAppStorage,
    denyGuests("reads the computer running geniro's own files"),
    (_event, unclaimed: unknown) =>
      readAppStorage(
        app.getPath('userData'),
        storageEntryNamesSchema.parse(unclaimed),
        finished.task,
      ),
  );
  handle(
    IPC.countStorageWorktrees,
    denyRemotely("reads the computer running geniro's own files"),
    (_event, names: unknown) =>
      countWorktrees(
        app.getPath('userData'),
        storageEntryNamesSchema.parse(names),
      ),
  );
  handle(
    IPC.removeStorageWorktree,
    denyGuests('deletes files on the computer running geniro'),
    (_event, name: unknown) =>
      removeWorktreeOnRequest(storageEntryNameSchema.parse(name), finished),
  );
  handle(
    IPC.clearBrowserCache,
    denyGuests('deletes files on the computer running geniro'),
    () => clearBrowserCache(app.getPath('userData')),
  );
  handle(
    IPC.restartDaemon,
    denyGuests(
      'restarts the service every chat on the computer running geniro runs in',
    ),
    async () => {
      if (await supervisor.isServingWork()) {
        throw new Error(
          'an agent started working — Geniro compacts the database at its next start instead',
        );
      }
      await restartAndNotify();
    },
  );

  // No schema: there is no input. Acts on the SENDER's own WebContents rather
  // than on a looked-up window, so this cannot be aimed at another window.
  handle(
    IPC.toggleDevTools,
    denyRemotely(
      "toggles DevTools on the calling window's own WebContents — there is no window behind a remote call",
    ),
    (event) => {
      event.sender.toggleDevTools();
    },
  );

  handle(
    IPC.closeWindow,
    denyRemotely(
      'closes the calling window — there is no window behind a remote call',
    ),
    (event) => {
      BrowserWindow.fromWebContents(event.sender)?.close();
    },
  );

  handle(
    IPC.takeKeyboard,
    denyRemotely(
      'moves the keyboard inside the calling window — there is no window behind a remote call',
    ),
    (event) => {
      giveKeyboardTo(BrowserWindow.fromWebContents(event.sender), event.sender);
    },
  );

  // Whether this becomes a banner is the notifications module's call, reading
  // the setting at the moment of the post — the renderer reports the event and
  // never the verdict. Acts on the SENDER's own window, like toggleDevTools: a
  // notification cannot be aimed at another window, and the click has to raise
  // the window whose renderer asked for it.
  const notificationTargetOf = (
    event: IpcMainInvokeEvent,
  ): NotificationTarget => ({
    window: BrowserWindow.fromWebContents(event.sender),
    onActivate: (activation) => {
      // Back into the same renderer, so it can open what the banner named.
      // Guarded: the window can be gone by the time a banner posted minutes ago
      // is clicked, and a send into that gap throws.
      if (!event.sender.isDestroyed()) {
        event.sender.send(IPC.onNotificationActivated, activation);
      }
    },
  });

  handle(
    IPC.notify,
    denyRemotely(
      "posts a notification owned by the calling window and reports its click back to that window's WebContents",
    ),
    (event, input: unknown) => {
      notifications.post(
        notificationSchema.parse(input),
        notificationTargetOf(event),
      );
    },
  );

  // No gate on the setting: withdrawing a banner the switch never let through
  // finds nothing to withdraw, and one posted before the switch was flipped
  // off is still worth taking back.
  handle(IPC.retractNotification, ALLOW_REMOTELY, (_event, input: unknown) => {
    notifications.retract(retractNotificationSchema.parse(input));
  });

  // No input, and the SENDER's own window for the same reason `notify` uses it:
  // a test banner's click must raise the window that asked for it.
  handle(
    IPC.testNotification,
    denyRemotely(
      "posts a notification owned by the calling window and reports its click back to that window's WebContents",
    ),
    (event) => notifications.testPost(notificationTargetOf(event)),
  );

  handle(
    IPC.notifySearchModelFailed,
    denyRemotely(
      "posts a notification owned by the calling window and reports its click back to that window's WebContents",
    ),
    (event, reason: unknown) => {
      notifications.postSearchModelFailure(
        searchModelFailureSchema.parse(reason),
        notificationTargetOf(event),
      );
    },
  );

  // No input at all, and that is the point — see the module's own doc block.
  // The renderer asks for THE notifications pane, not for a URL of its choosing.
  handle(
    IPC.openNotificationSettings,
    denyRemotely(
      'opens the macOS Notifications settings pane on the computer running geniro',
    ),
    () => openNotificationSettings((url) => shell.openExternal(url)),
  );

  handle(
    IPC.getNotificationPermission,
    denyRemotely('reads what macOS answered on the computer running geniro'),
    () => notifications.readPermission(),
  );

  handle(
    IPC.setDockBadge,
    denyRemotely('draws on the Dock icon of the computer running geniro'),
    (_event, count: unknown) => dockBadge.set(dockBadgeSchema.parse(count)),
  );

  // Throws rather than answering a fabricated empty state: a call reaching
  // here before `index.ts` has wired the real `RemoteAccess` is a startup
  // ordering bug, and a plausible-looking zero state would hide it instead
  // of failing the request that exposed it.
  const getRemoteAccess = (): RemoteAccess => {
    if (!remoteAccess) {
      throw new Error('remote access is not wired for this launch');
    }
    return remoteAccess();
  };

  // ALLOW_REMOTELY on all three: a paired phone reads its own gateway's state
  // and may revoke a paired device (itself or another), and none of the three acts
  // on the calling WebContents the way `toggleDevTools`/`notify` do. Each is
  // redacted, not merely allowed — see `redactRemoteAccessForRemote`.
  const remoteAccessRemotePolicy = allowRemotelyRedacted(
    redactRemoteAccessForRemote,
  );
  handle(IPC.getRemoteAccess, remoteAccessRemotePolicy, () =>
    getRemoteAccess().state(),
  );
  handle(IPC.regenerateRemotePairingCode, remoteAccessRemotePolicy, () =>
    getRemoteAccess().regenerateCode(),
  );
  handle(
    IPC.revokeRemoteDevice,
    allowRemotelyRedacted(redactRemoteAccessForRemote, ([deviceId]) =>
      getRemoteAccess().isOwnerDevice(String(deviceId))
        ? "ends the owner's own session, which only they may do"
        : null,
    ),
    (_event, deviceId: unknown) =>
      getRemoteAccess().revokeDevice(remoteDeviceIdSchema.parse(deviceId)),
  );

  handle(IPC.listMachines, ALLOW_REMOTELY, () => machines?.().list() ?? []);
  handle(
    IPC.addMachine,
    denyRemotely(
      'lets the computer running geniro into another machine and keeps its key there',
    ),
    (_event, input: unknown) =>
      getMachines().add(addMachineSchema.parse(input)),
  );
  handle(
    IPC.removeMachine,
    denyRemotely('forgets a machine on the computer running geniro'),
    (_event, id: unknown) => getMachines().remove(machineIdSchema.parse(id)),
  );
  handle(
    IPC.renameMachine,
    denyRemotely('renames a machine on the computer running geniro'),
    (_event, ...asked: unknown[]) =>
      getMachines().rename(...renameMachineSchema.parse(asked)),
  );
  handle(
    IPC.forgetUnendedSignIn,
    denyRemotely('takes a record off the list of this computer'),
    (_event, id: unknown) =>
      getMachines().dismissUnended(unendedSignInIdSchema.parse(id)),
  );
  handle(
    IPC.openMachine,
    denyRemotely('opens a window on the computer running geniro'),
    (_event, id: unknown) => getMachines().open(machineIdSchema.parse(id)),
  );
  // The machine checks the arguments and, for a paired device, its rights.
  handle(
    IPC.callMachine,
    ALLOW_REMOTELY,
    (_event, id: unknown, method: unknown, args: unknown) =>
      getMachines().call(
        machineIdSchema.parse(id),
        folderMethodSchema.parse(method),
        folderArgsSchema.parse(args),
        isGuestAsking(),
      ),
  );
  handle(
    IPC.getMachineFiles,
    anyThreadsFolder,
    async (_event, dir: unknown) => {
      const folder = await codeFolderOf(gitDirSchema.parse(dir));
      return {
        files: (await localFilesOf(folder)).files,
        allowed: readSettings().machineFiles[projectRootOf(folder)] ?? null,
      };
    },
  );
  handle(
    IPC.allowMachineFiles,
    ALLOW_REMOTELY,
    async (_event, dir: unknown, allowed: unknown) => {
      const answer = z.boolean().nullable().parse(allowed);
      let project = gitDirSchema.parse(dir);
      if (readSettings().machineFiles[project] === undefined) {
        if (isGuestAsking() && !(await isAnyThreadsFolder(project))) {
          throw new Error('No chat of Geniro works in that folder');
        }
        project = projectRootOf(await codeFolderOf(project));
      }
      const answers = Object.entries(readSettings().machineFiles).filter(
        ([known]) => known !== project,
      );
      if (answer !== null) {
        answers.push([project, answer]);
      }
      updateSettings({
        machineFiles: Object.fromEntries(
          answers.slice(-MAX_MACHINE_FILE_ANSWERS),
        ),
      });
    },
  );
  const forAnotherGeniro = denyGuests(
    'prepares a folder for a chat of the owner’s other Geniro',
  );
  handle(
    MACHINE_IPC.prepareChat,
    forAnotherGeniro,
    async (_event, input: unknown) =>
      prepareChatPlace(input, await runningDaemon()),
  );
  handle(MACHINE_IPC.putCode, forAnotherGeniro, (_event, input: unknown) =>
    putChatCode(input),
  );
  handle(
    MACHINE_IPC.placeChat,
    forAnotherGeniro,
    async (_event, input: unknown) => placeChat(input, await runningDaemon()),
  );
  handle(MACHINE_IPC.packChat, forAnotherGeniro, (_event, input: unknown) =>
    packChat(input),
  );
  handle(MACHINE_IPC.readCode, forAnotherGeniro, (_event, input: unknown) =>
    readChatCode(input),
  );
  handle(MACHINE_IPC.releaseChat, forAnotherGeniro, (_event, runId: unknown) =>
    releaseChat(z.uuid().parse(runId), () => supervisor.getHandle()),
  );

  const getAccessKeys = (): AccessKeysService => {
    if (!accessKeys) {
      throw new Error('access keys are not set up yet');
    }
    return accessKeys();
  };
  handle(IPC.getAccessKeys, ALLOW_REMOTELY, () => getAccessKeys().state());
  handle(
    IPC.createAccessKey,
    denyGuests('makes a key that runs agents on the computer running geniro'),
    (_event, name: unknown, right: unknown) =>
      getAccessKeys().create(
        accessKeyNameSchema.parse(name),
        accessKeyRightSchema.parse(right),
      ),
  );
  handle(IPC.revokeAccessKey, ALLOW_REMOTELY, (_event, id: unknown) =>
    getAccessKeys().revoke(accessKeyIdSchema.parse(id)),
  );

  handle(
    IPC.removeOldRemoteDevices,
    denyGuests('signs out several devices at once'),
    (_event, deviceIds: unknown) =>
      getRemoteAccess().removeOldDevices(
        remoteDeviceIdsSchema.parse(deviceIds),
      ),
  );

  // DENIED REMOTELY, unlike the first three above, and the difference is the point.
  // Those read a gateway a caller has already been let into, or evict a device
  // from it. These two change WHERE this machine is reachable from — opening
  // one takes the app off the Wi-Fi and onto the open internet — and that is a
  // decision for somebody sitting at the Mac, not for whoever holds a paired
  // phone's cookie. A stolen phone must not be able to publish its owner's
  // agents.
  const tunnelDenial =
    'opens or closes a PUBLIC address for this machine — a decision for the computer running geniro, never for a device that merely paired with it';
  handle(IPC.startRemoteTunnel, denyRemotely(tunnelDenial), () =>
    getRemoteAccess().startTunnel(),
  );
  handle(IPC.stopRemoteTunnel, denyRemotely(tunnelDenial), () =>
    getRemoteAccess().stopTunnel(),
  );

  const getBrowser = (): BrowserService => {
    if (!browser) {
      throw new Error('the browser is not available for this launch');
    }
    return browser();
  };
  const browserDenial =
    'drives the in-app browser, whose pages and cookies live on the computer running geniro — never for a paired device';
  handle(
    IPC.browserState,
    denyRemotely(browserDenial),
    (_event, runId: unknown) =>
      getBrowser().state(browserRunIdSchema.parse(runId)),
  );
  handle(
    IPC.browserOpenTab,
    denyRemotely(browserDenial),
    (_event, runId: unknown, url: unknown) => {
      const address = browserOpenUrlSchema.parse(url);
      const run = browserRunIdSchema.parse(runId);
      const resolved = address === null ? null : resolveAddress(address);
      if (resolved !== null) {
        getBrowser().noteUserAddress(run, resolved);
      }
      return getBrowser().openTab(run, resolved, { openedBy: null });
    },
  );
  handle(
    IPC.browserNavigate,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown, input: unknown) => {
      getBrowser().navigate(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
        browserAddressSchema.parse(input),
      );
    },
  );
  handle(
    IPC.browserHistory,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown, action: unknown) => {
      getBrowser().history(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
        browserHistoryActionSchema.parse(action),
      );
    },
  );
  handle(
    IPC.browserCloseTab,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown) =>
      getBrowser().closeTab(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
      ),
  );
  handle(
    IPC.browserSelectTab,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown) => {
      getBrowser().selectTab(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
      );
    },
  );
  handle(
    IPC.browserSetBounds,
    denyRemotely(browserDenial),
    (event, runId: unknown, bounds: unknown) => {
      getBrowser().setBounds(
        browserRunIdSchema.parse(runId),
        browserBoundsSchema.parse(bounds),
        BrowserWindow.fromWebContents(event.sender),
      );
    },
  );
  handle(
    IPC.browserPopOut,
    denyRemotely(browserDenial),
    (_event, runId: unknown, title: unknown) => {
      getBrowser().popOut(
        browserRunIdSchema.parse(runId),
        browserPopOutTitleSchema.parse(title),
      );
    },
  );
  handle(
    IPC.browserDock,
    denyRemotely(browserDenial),
    (_event, runId: unknown) => {
      getBrowser().dock(browserRunIdSchema.parse(runId));
    },
  );
  handle(
    IPC.browserTabAction,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown, action: unknown) =>
      getBrowser().tabAction(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
        browserTabActionSchema.parse(action),
      ),
  );
  handle(
    IPC.browserContinueInsecure,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown) => {
      getBrowser().continueInsecure(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
      );
    },
  );
  handle(
    IPC.browserAnswerAuth,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown, credentials: unknown) => {
      getBrowser().answerAuth(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
        browserCredentialsSchema.parse(credentials),
      );
    },
  );
  handle(
    IPC.browserCapture,
    denyRemotely(browserDenial),
    (_event, runId: unknown) =>
      getBrowser().capture(browserRunIdSchema.parse(runId)),
  );
  handle(
    IPC.browserFocus,
    denyRemotely(browserDenial),
    (_event, runId: unknown) =>
      getBrowser().focusActiveTab(browserRunIdSchema.parse(runId)),
  );
  handle(
    IPC.browserPaneInUse,
    denyRemotely(browserDenial),
    (event, runId: unknown) =>
      getBrowser().setPaneInUse(
        browserRunIdSchema.nullable().parse(runId),
        event.sender,
      ),
  );
  handle(
    IPC.browserForgetRun,
    denyRemotely(browserDenial),
    (_event, runId: unknown) =>
      getBrowser().forgetRun(browserRunIdSchema.parse(runId)),
  );
  handle(
    IPC.browserStopAgent,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown) => {
      getBrowser().stopAgent(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
      );
    },
  );
  handle(
    IPC.browserLabelTab,
    denyRemotely(browserDenial),
    (_event, runId: unknown, tabId: unknown, label: unknown) => {
      getBrowser().labelTab(
        browserRunIdSchema.parse(runId),
        browserTabIdSchema.parse(tabId),
        browserTabLabelSchema.parse(label),
        'user',
      );
    },
  );
  handle(
    IPC.browserAgentRequest,
    denyRemotely(browserDenial),
    (event, request: unknown) =>
      runBrowserAgentRequest(getBrowser(), request, event.sender),
  );
  handle(
    IPC.browserAgentCancel,
    denyRemotely(browserDenial),
    (_event, id: unknown) => {
      if (typeof id === 'string') {
        cancelBrowserAgentRequest(id);
      }
    },
  );

  handle(
    IPC.completeOnboarding,
    denyRemotely(
      'the first-launch setup flow on the computer running geniro — a phone is never the FIRST device to run it',
    ),
    async (_event, input: unknown) => {
      const { cliPaths, lastChatTarget } = onboardingInputSchema.parse(input);
      // Merge over existing overrides so a re-run of onboarding never clears a
      // previously-set agent path the user didn't touch this time.
      const current = readSettings();
      const settings = updateSettings({
        onboardingComplete: true,
        onboardingProgress: null,
        featureGuideShown: true,
        practice: { ...current.practice, offerShown: true },
        ...(lastChatTarget ? { lastChatTarget } : {}),
        cliPaths: { ...current.cliPaths, ...(cliPaths ?? {}) },
      });
      if (!current.onboardingComplete) {
        try {
          await restartAndNotify();
        } catch (err) {
          updateSettings({
            onboardingComplete: false,
            onboardingProgress: current.onboardingProgress,
            featureGuideShown: current.featureGuideShown,
            practice: current.practice,
          });
          throw err;
        }
      }
      return settings;
    },
  );

  return registry;
}
