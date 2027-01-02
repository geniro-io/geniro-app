import {
  contextBridge,
  ipcRenderer,
  type IpcRendererEvent,
  webUtils,
} from 'electron';

import {
  type GeniroApi,
  IPC,
  type NotificationActivation,
  type SearchModelState,
  type SpeechModelState,
} from '../shared/contracts';

/**
 * The only bridge between the sandboxed renderer and the privileged main
 * process. Request methods forward to ipcMain.handle channels; daemon restart
 * notifications subscribe to a main-process event. The renderer never sees
 * Node or Electron directly.
 */
const api: GeniroApi = {
  getStatus: () =>
    ipcRenderer.invoke(IPC.getStatus) as ReturnType<GeniroApi['getStatus']>,
  getDaemonHandle: () =>
    ipcRenderer.invoke(IPC.getDaemonHandle) as ReturnType<
      GeniroApi['getDaemonHandle']
    >,
  ensureDaemon: () =>
    ipcRenderer.invoke(IPC.ensureDaemon) as ReturnType<
      GeniroApi['ensureDaemon']
    >,
  onDaemonRestarted: (listener) => {
    const handler = (_event: IpcRendererEvent, handle: unknown): void => {
      listener(handle as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onDaemonRestarted, handler);
    return () => ipcRenderer.removeListener(IPC.onDaemonRestarted, handler);
  },
  onDaemonStarting: (listener) => {
    const handler = (_event: IpcRendererEvent, phase: unknown): void => {
      listener(phase as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onDaemonStarting, handler);
    return () => ipcRenderer.removeListener(IPC.onDaemonStarting, handler);
  },
  onDaemonMigrating: (listener) => {
    const handler = (_event: IpcRendererEvent, migration: unknown): void => {
      listener(migration as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onDaemonMigrating, handler);
    return () => ipcRenderer.removeListener(IPC.onDaemonMigrating, handler);
  },
  onClearAgentCaches: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onClearAgentCaches, handler);
    return () => ipcRenderer.removeListener(IPC.onClearAgentCaches, handler);
  },
  onOpenGuide: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onOpenGuide, handler);
    return () => ipcRenderer.removeListener(IPC.onOpenGuide, handler);
  },
  onOpenPractice: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onOpenPractice, handler);
    return () => ipcRenderer.removeListener(IPC.onOpenPractice, handler);
  },
  onMenuCommand: (listener) => {
    const handler = (_event: IpcRendererEvent, command: unknown): void => {
      listener(command as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onMenuCommand, handler);
    return () => ipcRenderer.removeListener(IPC.onMenuCommand, handler);
  },
  onMenuChord: (listener) => {
    const handler = (_event: IpcRendererEvent, chord: unknown): void => {
      listener(chord as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onMenuChord, handler);
    return () => ipcRenderer.removeListener(IPC.onMenuChord, handler);
  },
  onSettingsChanged: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onSettingsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.onSettingsChanged, handler);
  },
  onFlushLineMeasurements: (listener) => {
    const handler = (_event: IpcRendererEvent, requestId: string): void =>
      listener(requestId);
    ipcRenderer.on(IPC.onFlushLineMeasurements, handler);
    return () =>
      ipcRenderer.removeListener(IPC.onFlushLineMeasurements, handler);
  },
  onSaveEdits: (listener) => {
    const handler = (_event: IpcRendererEvent, requestId: string): void =>
      listener(requestId);
    ipcRenderer.on(IPC.onSaveEdits, handler);
    return () => ipcRenderer.removeListener(IPC.onSaveEdits, handler);
  },
  pickProjectFolder: (defaultPath?: string) =>
    ipcRenderer.invoke(IPC.pickProjectFolder, defaultPath) as ReturnType<
      GeniroApi['pickProjectFolder']
    >,
  pickAgentBinary: () =>
    ipcRenderer.invoke(IPC.pickAgentBinary) as ReturnType<
      GeniroApi['pickAgentBinary']
    >,
  pickTaskFiles: () =>
    ipcRenderer.invoke(IPC.pickTaskFiles) as ReturnType<
      GeniroApi['pickTaskFiles']
    >,
  getSettings: () =>
    ipcRenderer.invoke(IPC.getSettings) as ReturnType<GeniroApi['getSettings']>,
  applySettingsChange: (change) =>
    ipcRenderer.invoke(IPC.applySettingsChange, change) as ReturnType<
      GeniroApi['applySettingsChange']
    >,
  updateSettings: (patch) =>
    ipcRenderer.invoke(IPC.updateSettings, patch) as ReturnType<
      GeniroApi['updateSettings']
    >,
  patchSettings: (patch) =>
    ipcRenderer.invoke(IPC.patchSettings, patch) as ReturnType<
      GeniroApi['patchSettings']
    >,
  detectClis: (options) =>
    ipcRenderer.invoke(IPC.detectClis, options) as ReturnType<
      GeniroApi['detectClis']
    >,
  updateCli: (kind) =>
    ipcRenderer.invoke(IPC.updateCli, kind) as ReturnType<
      GeniroApi['updateCli']
    >,
  getCliUpdates: () =>
    ipcRenderer.invoke(IPC.getCliUpdates) as ReturnType<
      GeniroApi['getCliUpdates']
    >,
  forgetCliUpdateResults: () =>
    ipcRenderer.invoke(IPC.forgetCliUpdateResults) as ReturnType<
      GeniroApi['forgetCliUpdateResults']
    >,
  onCliUpdates: (listener) => {
    const handler = (_event: IpcRendererEvent, state: unknown): void => {
      listener(state as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onCliUpdates, handler);
    return () => ipcRenderer.removeListener(IPC.onCliUpdates, handler);
  },
  createPracticeFolder: () =>
    ipcRenderer.invoke(IPC.createPracticeFolder) as ReturnType<
      GeniroApi['createPracticeFolder']
    >,
  removePracticeFolder: () =>
    ipcRenderer.invoke(IPC.removePracticeFolder) as ReturnType<
      GeniroApi['removePracticeFolder']
    >,
  createConfigProfileDir: (agent, name) =>
    ipcRenderer.invoke(IPC.createConfigProfileDir, agent, name) as ReturnType<
      GeniroApi['createConfigProfileDir']
    >,
  installCli: (kind) =>
    ipcRenderer.invoke(IPC.installCli, kind) as ReturnType<
      GeniroApi['installCli']
    >,
  completeOnboarding: (input) =>
    ipcRenderer.invoke(IPC.completeOnboarding, input) as ReturnType<
      GeniroApi['completeOnboarding']
    >,
  pickTeamImport: () =>
    ipcRenderer.invoke(IPC.pickTeamImport) as ReturnType<
      GeniroApi['pickTeamImport']
    >,
  pickTeamExport: (defaultName) =>
    ipcRenderer.invoke(IPC.pickTeamExport, defaultName) as ReturnType<
      GeniroApi['pickTeamExport']
    >,
  getUpdateState: () =>
    ipcRenderer.invoke(IPC.getUpdateState) as ReturnType<
      GeniroApi['getUpdateState']
    >,
  checkForUpdates: () =>
    ipcRenderer.invoke(IPC.checkForUpdates) as ReturnType<
      GeniroApi['checkForUpdates']
    >,
  installUpdate: () =>
    ipcRenderer.invoke(IPC.installUpdate) as ReturnType<
      GeniroApi['installUpdate']
    >,
  relaunchForUpdate: () =>
    ipcRenderer.invoke(IPC.relaunchForUpdate) as ReturnType<
      GeniroApi['relaunchForUpdate']
    >,
  openUpdateLog: () =>
    ipcRenderer.invoke(IPC.openUpdateLog) as ReturnType<
      GeniroApi['openUpdateLog']
    >,
  onUpdateState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: unknown): void => {
      listener(state as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onUpdateState, handler);
    return () => ipcRenderer.removeListener(IPC.onUpdateState, handler);
  },
  onWindowFullScreen: (listener) => {
    const handler = (_event: IpcRendererEvent, fullScreen: unknown): void => {
      listener(fullScreen === true);
    };
    ipcRenderer.on(IPC.onWindowFullScreen, handler);
    return () => ipcRenderer.removeListener(IPC.onWindowFullScreen, handler);
  },
  onWindowClosed: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onWindowClosed, handler);
    return () => ipcRenderer.removeListener(IPC.onWindowClosed, handler);
  },
  getSearchModelState: () =>
    ipcRenderer.invoke(IPC.getSearchModelState) as ReturnType<
      GeniroApi['getSearchModelState']
    >,
  onSearchModelState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: unknown): void => {
      listener(state as SearchModelState);
    };
    ipcRenderer.on(IPC.onSearchModelState, handler);
    return () => ipcRenderer.removeListener(IPC.onSearchModelState, handler);
  },
  setSearchByMeaning: (enabled) =>
    ipcRenderer.invoke(IPC.setSearchByMeaning, enabled) as ReturnType<
      GeniroApi['setSearchByMeaning']
    >,
  cancelSearchModelDownload: () =>
    ipcRenderer.invoke(IPC.cancelSearchModelDownload) as ReturnType<
      GeniroApi['cancelSearchModelDownload']
    >,
  retrySearchModelDownload: () =>
    ipcRenderer.invoke(IPC.retrySearchModelDownload) as ReturnType<
      GeniroApi['retrySearchModelDownload']
    >,
  updateSearchModel: () =>
    ipcRenderer.invoke(IPC.updateSearchModel) as ReturnType<
      GeniroApi['updateSearchModel']
    >,
  deleteSearchModel: () =>
    ipcRenderer.invoke(IPC.deleteSearchModel) as ReturnType<
      GeniroApi['deleteSearchModel']
    >,
  notifySearchModelFailed: (reason) =>
    ipcRenderer.invoke(IPC.notifySearchModelFailed, reason) as ReturnType<
      GeniroApi['notifySearchModelFailed']
    >,
  getSpeechModelState: () =>
    ipcRenderer.invoke(IPC.getSpeechModelState) as ReturnType<
      GeniroApi['getSpeechModelState']
    >,
  onSpeechModelState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: unknown): void => {
      listener(state as SpeechModelState);
    };
    ipcRenderer.on(IPC.onSpeechModelState, handler);
    return () => ipcRenderer.removeListener(IPC.onSpeechModelState, handler);
  },
  setVoiceInputEnabled: (enabled) =>
    ipcRenderer.invoke(IPC.setVoiceInputEnabled, enabled) as ReturnType<
      GeniroApi['setVoiceInputEnabled']
    >,
  downloadSpeechModel: () =>
    ipcRenderer.invoke(IPC.downloadSpeechModel) as ReturnType<
      GeniroApi['downloadSpeechModel']
    >,
  updateSpeechModel: () =>
    ipcRenderer.invoke(IPC.updateSpeechModel) as ReturnType<
      GeniroApi['updateSpeechModel']
    >,
  cancelSpeechModelDownload: () =>
    ipcRenderer.invoke(IPC.cancelSpeechModelDownload) as ReturnType<
      GeniroApi['cancelSpeechModelDownload']
    >,
  deleteSpeechModel: () =>
    ipcRenderer.invoke(IPC.deleteSpeechModel) as ReturnType<
      GeniroApi['deleteSpeechModel']
    >,
  askMicrophoneAccess: () =>
    ipcRenderer.invoke(IPC.askMicrophoneAccess) as ReturnType<
      GeniroApi['askMicrophoneAccess']
    >,
  openMicrophoneSettings: () =>
    ipcRenderer.invoke(IPC.openMicrophoneSettings) as ReturnType<
      GeniroApi['openMicrophoneSettings']
    >,
  readProjectCode: (dir, onBranch) =>
    ipcRenderer.invoke(IPC.readProjectCode, dir, onBranch) as ReturnType<
      GeniroApi['readProjectCode']
    >,
  getGitInfo: (dir) =>
    ipcRenderer.invoke(IPC.getGitInfo, dir) as ReturnType<
      GeniroApi['getGitInfo']
    >,
  getGitStamp: (dir) =>
    ipcRenderer.invoke(IPC.getGitStamp, dir) as ReturnType<
      GeniroApi['getGitStamp']
    >,
  getGitHead: (dir) =>
    ipcRenderer.invoke(IPC.getGitHead, dir) as ReturnType<
      GeniroApi['getGitHead']
    >,
  getThreadChanges: (request) =>
    ipcRenderer.invoke(IPC.getThreadChanges, request) as ReturnType<
      GeniroApi['getThreadChanges']
    >,
  getChangeTexts: (request) =>
    ipcRenderer.invoke(IPC.getChangeTexts, request) as ReturnType<
      GeniroApi['getChangeTexts']
    >,
  getChangesBase: (dir, sha) =>
    ipcRenderer.invoke(IPC.getChangesBase, dir, sha) as ReturnType<
      GeniroApi['getChangesBase']
    >,
  readFileLines: (request) =>
    ipcRenderer.invoke(IPC.readFileLines, request) as ReturnType<
      GeniroApi['readFileLines']
    >,
  listWorktrees: (dir, startedAtMs) =>
    ipcRenderer.invoke(IPC.listWorktrees, dir, startedAtMs) as ReturnType<
      GeniroApi['listWorktrees']
    >,
  getChangesTotals: (dir, sha) =>
    ipcRenderer.invoke(IPC.getChangesTotals, dir, sha) as ReturnType<
      GeniroApi['getChangesTotals']
    >,
  lineMeasurementsFlushed: (requestId) =>
    ipcRenderer.invoke(IPC.lineMeasurementsFlushed, requestId) as ReturnType<
      GeniroApi['lineMeasurementsFlushed']
    >,
  editsSaved: (requestId, unsaved) =>
    ipcRenderer.invoke(IPC.editsSaved, requestId, unsaved) as ReturnType<
      GeniroApi['editsSaved']
    >,
  getPullRequestsByRef: (refs) =>
    ipcRenderer.invoke(IPC.getPullRequestsByRef, refs) as ReturnType<
      GeniroApi['getPullRequestsByRef']
    >,
  getPullRequestChanges: (refs) =>
    ipcRenderer.invoke(IPC.getPullRequestChanges, refs) as ReturnType<
      GeniroApi['getPullRequestChanges']
    >,
  listCommits: (dir, baseSha, runId) =>
    ipcRenderer.invoke(IPC.listCommits, dir, baseSha, runId) as ReturnType<
      GeniroApi['listCommits']
    >,
  getPullRequestCommits: (refs) =>
    ipcRenderer.invoke(IPC.getPullRequestCommits, refs) as ReturnType<
      GeniroApi['getPullRequestCommits']
    >,
  readPullRequestMerge: (ref) =>
    ipcRenderer.invoke(IPC.readPullRequestMerge, ref) as ReturnType<
      GeniroApi['readPullRequestMerge']
    >,
  mergePullRequest: (request) =>
    ipcRenderer.invoke(IPC.mergePullRequest, request) as ReturnType<
      GeniroApi['mergePullRequest']
    >,
  openInTerminal: (input) =>
    ipcRenderer.invoke(IPC.openInTerminal, input) as ReturnType<
      GeniroApi['openInTerminal']
    >,
  terminalCreate: (input) =>
    ipcRenderer.invoke(IPC.terminalCreate, input) as ReturnType<
      GeniroApi['terminalCreate']
    >,
  terminalWrite: (id, data) =>
    ipcRenderer.invoke(IPC.terminalWrite, id, data) as ReturnType<
      GeniroApi['terminalWrite']
    >,
  terminalResize: (id, cols, rows) =>
    ipcRenderer.invoke(IPC.terminalResize, id, cols, rows) as ReturnType<
      GeniroApi['terminalResize']
    >,
  terminalAck: (id, chars) =>
    ipcRenderer.invoke(IPC.terminalAck, id, chars) as ReturnType<
      GeniroApi['terminalAck']
    >,
  terminalKill: (id) =>
    ipcRenderer.invoke(IPC.terminalKill, id) as ReturnType<
      GeniroApi['terminalKill']
    >,
  onTerminalData: (listener) => {
    const handler = (_event: IpcRendererEvent, event: unknown): void => {
      listener(event as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onTerminalData, handler);
    return () => ipcRenderer.removeListener(IPC.onTerminalData, handler);
  },
  onTerminalExit: (listener) => {
    const handler = (_event: IpcRendererEvent, event: unknown): void => {
      listener(event as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onTerminalExit, handler);
    return () => ipcRenderer.removeListener(IPC.onTerminalExit, handler);
  },
  saveChatExport: (input) =>
    ipcRenderer.invoke(IPC.saveChatExport, input) as ReturnType<
      GeniroApi['saveChatExport']
    >,
  saveArtifact: (input) =>
    ipcRenderer.invoke(IPC.saveArtifact, input) as ReturnType<
      GeniroApi['saveArtifact']
    >,
  saveMemoryExport: (markdown) =>
    ipcRenderer.invoke(IPC.saveMemoryExport, markdown) as ReturnType<
      GeniroApi['saveMemoryExport']
    >,
  saveKnowledgeExport: (input) =>
    ipcRenderer.invoke(IPC.saveKnowledgeExport, input) as ReturnType<
      GeniroApi['saveKnowledgeExport']
    >,
  startTaskRun: (press) =>
    ipcRenderer.invoke(IPC.startTaskRun, press) as ReturnType<
      GeniroApi['startTaskRun']
    >,
  startEpicRun: (press) =>
    ipcRenderer.invoke(IPC.startEpicRun, press) as ReturnType<
      GeniroApi['startEpicRun']
    >,
  getTaskStartPlace: (taskId) =>
    ipcRenderer.invoke(IPC.getTaskStartPlace, taskId) as ReturnType<
      GeniroApi['getTaskStartPlace']
    >,
  pruneTaskWorktree: (taskId) =>
    ipcRenderer.invoke(IPC.pruneTaskWorktree, taskId) as ReturnType<
      GeniroApi['pruneTaskWorktree']
    >,
  settleTaskWorktree: (taskId) =>
    ipcRenderer.invoke(IPC.settleTaskWorktree, taskId) as ReturnType<
      GeniroApi['settleTaskWorktree']
    >,
  readKeptWorktrees: () =>
    ipcRenderer.invoke(IPC.readKeptWorktrees) as ReturnType<
      GeniroApi['readKeptWorktrees']
    >,
  nudgeSchedules: () =>
    ipcRenderer.invoke(IPC.nudgeSchedules) as ReturnType<
      GeniroApi['nudgeSchedules']
    >,
  nudgeAutopilot: () =>
    ipcRenderer.invoke(IPC.nudgeAutopilot) as ReturnType<
      GeniroApi['nudgeAutopilot']
    >,
  switchBranch: (dir, branch) =>
    ipcRenderer.invoke(IPC.switchBranch, dir, branch) as ReturnType<
      GeniroApi['switchBranch']
    >,
  pullBranch: (dir) =>
    ipcRenderer.invoke(IPC.pullBranch, dir) as ReturnType<
      GeniroApi['pullBranch']
    >,
  carryChangesToBranch: (dir, branch) =>
    ipcRenderer.invoke(IPC.carryChangesToBranch, dir, branch) as ReturnType<
      GeniroApi['carryChangesToBranch']
    >,
  revealPath: (path) =>
    ipcRenderer.invoke(IPC.revealPath, path) as ReturnType<
      GeniroApi['revealPath']
    >,
  showInFinder: (path) =>
    ipcRenderer.invoke(IPC.showInFinder, path) as ReturnType<
      GeniroApi['showInFinder']
    >,
  openInTextEditor: (path) =>
    ipcRenderer.invoke(IPC.openInTextEditor, path) as ReturnType<
      GeniroApi['openInTextEditor']
    >,
  getAppStorage: (unclaimed) =>
    ipcRenderer.invoke(IPC.getAppStorage, unclaimed) as ReturnType<
      GeniroApi['getAppStorage']
    >,
  countStorageWorktrees: (names) =>
    ipcRenderer.invoke(IPC.countStorageWorktrees, names) as ReturnType<
      GeniroApi['countStorageWorktrees']
    >,
  removeStorageWorktree: (name) =>
    ipcRenderer.invoke(IPC.removeStorageWorktree, name) as ReturnType<
      GeniroApi['removeStorageWorktree']
    >,
  clearBrowserCache: () =>
    ipcRenderer.invoke(IPC.clearBrowserCache) as ReturnType<
      GeniroApi['clearBrowserCache']
    >,
  restartDaemon: () =>
    ipcRenderer.invoke(IPC.restartDaemon) as ReturnType<
      GeniroApi['restartDaemon']
    >,
  toggleDevTools: () =>
    ipcRenderer.invoke(IPC.toggleDevTools) as ReturnType<
      GeniroApi['toggleDevTools']
    >,
  closeWindow: () =>
    ipcRenderer.invoke(IPC.closeWindow) as ReturnType<GeniroApi['closeWindow']>,
  takeKeyboard: () =>
    ipcRenderer.invoke(IPC.takeKeyboard) as ReturnType<
      GeniroApi['takeKeyboard']
    >,
  notify: (notification) =>
    ipcRenderer.invoke(IPC.notify, notification) as ReturnType<
      GeniroApi['notify']
    >,
  retractNotification: (runId) =>
    ipcRenderer.invoke(IPC.retractNotification, runId) as ReturnType<
      GeniroApi['retractNotification']
    >,
  testNotification: () =>
    ipcRenderer.invoke(IPC.testNotification) as ReturnType<
      GeniroApi['testNotification']
    >,
  openNotificationSettings: () =>
    ipcRenderer.invoke(IPC.openNotificationSettings) as ReturnType<
      GeniroApi['openNotificationSettings']
    >,
  getNotificationPermission: () =>
    ipcRenderer.invoke(IPC.getNotificationPermission) as ReturnType<
      GeniroApi['getNotificationPermission']
    >,
  onNotificationPermission: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onNotificationPermission, handler);
    return () =>
      ipcRenderer.removeListener(IPC.onNotificationPermission, handler);
  },
  setDockBadge: (count) =>
    ipcRenderer.invoke(IPC.setDockBadge, count) as ReturnType<
      GeniroApi['setDockBadge']
    >,
  onNotificationActivated: (listener) => {
    const handler = (_event: IpcRendererEvent, activation: unknown): void => {
      listener(activation as NotificationActivation);
    };
    ipcRenderer.on(IPC.onNotificationActivated, handler);
    return () =>
      ipcRenderer.removeListener(IPC.onNotificationActivated, handler);
  },
  resolveFolder: (path) =>
    ipcRenderer.invoke(IPC.resolveFolder, path) as ReturnType<
      GeniroApi['resolveFolder']
    >,
  listMachines: () =>
    ipcRenderer.invoke(IPC.listMachines) as ReturnType<
      GeniroApi['listMachines']
    >,
  onKeptWorktreesChanged: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onKeptWorktreesChanged, handler);
    return () =>
      ipcRenderer.removeListener(IPC.onKeptWorktreesChanged, handler);
  },
  onMachinesChanged: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on(IPC.onMachinesChanged, handler);
    return () => ipcRenderer.removeListener(IPC.onMachinesChanged, handler);
  },
  addMachine: (input) =>
    ipcRenderer.invoke(IPC.addMachine, input) as ReturnType<
      GeniroApi['addMachine']
    >,
  removeMachine: (id) =>
    ipcRenderer.invoke(IPC.removeMachine, id) as ReturnType<
      GeniroApi['removeMachine']
    >,
  renameMachine: (id, name) =>
    ipcRenderer.invoke(IPC.renameMachine, id, name) as ReturnType<
      GeniroApi['renameMachine']
    >,
  forgetUnendedSignIn: (id) =>
    ipcRenderer.invoke(IPC.forgetUnendedSignIn, id) as ReturnType<
      GeniroApi['forgetUnendedSignIn']
    >,
  openMachine: (id) =>
    ipcRenderer.invoke(IPC.openMachine, id) as ReturnType<
      GeniroApi['openMachine']
    >,
  callMachine: (id, method, args) =>
    ipcRenderer.invoke(IPC.callMachine, id, method, args) as ReturnType<
      GeniroApi[typeof method]
    >,
  getMachineFiles: (dir) =>
    ipcRenderer.invoke(IPC.getMachineFiles, dir) as ReturnType<
      GeniroApi['getMachineFiles']
    >,
  allowMachineFiles: (dir, allowed) =>
    ipcRenderer.invoke(IPC.allowMachineFiles, dir, allowed) as ReturnType<
      GeniroApi['allowMachineFiles']
    >,
  getAccessKeys: () =>
    ipcRenderer.invoke(IPC.getAccessKeys) as ReturnType<
      GeniroApi['getAccessKeys']
    >,
  createAccessKey: (name, right) =>
    ipcRenderer.invoke(IPC.createAccessKey, name, right) as ReturnType<
      GeniroApi['createAccessKey']
    >,
  revokeAccessKey: (id) =>
    ipcRenderer.invoke(IPC.revokeAccessKey, id) as ReturnType<
      GeniroApi['revokeAccessKey']
    >,
  getRemoteAccess: () =>
    ipcRenderer.invoke(IPC.getRemoteAccess) as ReturnType<
      GeniroApi['getRemoteAccess']
    >,
  regenerateRemotePairingCode: () =>
    ipcRenderer.invoke(IPC.regenerateRemotePairingCode) as ReturnType<
      GeniroApi['regenerateRemotePairingCode']
    >,
  revokeRemoteDevice: (deviceId) =>
    ipcRenderer.invoke(IPC.revokeRemoteDevice, deviceId) as ReturnType<
      GeniroApi['revokeRemoteDevice']
    >,
  removeOldRemoteDevices: (deviceIds) =>
    ipcRenderer.invoke(IPC.removeOldRemoteDevices, deviceIds) as ReturnType<
      GeniroApi['removeOldRemoteDevices']
    >,
  startRemoteTunnel: () =>
    ipcRenderer.invoke(IPC.startRemoteTunnel) as ReturnType<
      GeniroApi['startRemoteTunnel']
    >,
  stopRemoteTunnel: () =>
    ipcRenderer.invoke(IPC.stopRemoteTunnel) as ReturnType<
      GeniroApi['stopRemoteTunnel']
    >,
  browserState: (runId) =>
    ipcRenderer.invoke(IPC.browserState, runId) as ReturnType<
      GeniroApi['browserState']
    >,
  browserOpenTab: (runId, url) =>
    ipcRenderer.invoke(IPC.browserOpenTab, runId, url) as ReturnType<
      GeniroApi['browserOpenTab']
    >,
  browserNavigate: (runId, tabId, input) =>
    ipcRenderer.invoke(IPC.browserNavigate, runId, tabId, input) as ReturnType<
      GeniroApi['browserNavigate']
    >,
  browserHistory: (runId, tabId, action) =>
    ipcRenderer.invoke(IPC.browserHistory, runId, tabId, action) as ReturnType<
      GeniroApi['browserHistory']
    >,
  browserCloseTab: (runId, tabId) =>
    ipcRenderer.invoke(IPC.browserCloseTab, runId, tabId) as ReturnType<
      GeniroApi['browserCloseTab']
    >,
  browserSelectTab: (runId, tabId) =>
    ipcRenderer.invoke(IPC.browserSelectTab, runId, tabId) as ReturnType<
      GeniroApi['browserSelectTab']
    >,
  browserSetBounds: (runId, bounds) =>
    ipcRenderer.invoke(IPC.browserSetBounds, runId, bounds) as ReturnType<
      GeniroApi['browserSetBounds']
    >,
  browserPopOut: (runId, title) =>
    ipcRenderer.invoke(IPC.browserPopOut, runId, title) as ReturnType<
      GeniroApi['browserPopOut']
    >,
  browserDock: (runId) =>
    ipcRenderer.invoke(IPC.browserDock, runId) as ReturnType<
      GeniroApi['browserDock']
    >,
  browserTabAction: (runId, tabId, action) =>
    ipcRenderer.invoke(
      IPC.browserTabAction,
      runId,
      tabId,
      action,
    ) as ReturnType<GeniroApi['browserTabAction']>,
  browserContinueInsecure: (runId, tabId) =>
    ipcRenderer.invoke(IPC.browserContinueInsecure, runId, tabId) as ReturnType<
      GeniroApi['browserContinueInsecure']
    >,
  browserAnswerAuth: (runId, tabId, credentials) =>
    ipcRenderer.invoke(
      IPC.browserAnswerAuth,
      runId,
      tabId,
      credentials,
    ) as ReturnType<GeniroApi['browserAnswerAuth']>,
  browserCapture: (runId) =>
    ipcRenderer.invoke(IPC.browserCapture, runId) as ReturnType<
      GeniroApi['browserCapture']
    >,
  browserFocus: (runId) =>
    ipcRenderer.invoke(IPC.browserFocus, runId) as ReturnType<
      GeniroApi['browserFocus']
    >,
  browserPaneInUse: (runId) =>
    ipcRenderer.invoke(IPC.browserPaneInUse, runId) as ReturnType<
      GeniroApi['browserPaneInUse']
    >,
  browserForgetRun: (runId) =>
    ipcRenderer.invoke(IPC.browserForgetRun, runId) as ReturnType<
      GeniroApi['browserForgetRun']
    >,
  browserStopAgent: (runId, tabId) =>
    ipcRenderer.invoke(IPC.browserStopAgent, runId, tabId) as ReturnType<
      GeniroApi['browserStopAgent']
    >,
  browserLabelTab: (runId, tabId, label) =>
    ipcRenderer.invoke(IPC.browserLabelTab, runId, tabId, label) as ReturnType<
      GeniroApi['browserLabelTab']
    >,
  browserAgentRequest: (request) =>
    ipcRenderer.invoke(IPC.browserAgentRequest, request) as ReturnType<
      GeniroApi['browserAgentRequest']
    >,
  browserAgentCancel: (id) =>
    ipcRenderer.invoke(IPC.browserAgentCancel, id) as ReturnType<
      GeniroApi['browserAgentCancel']
    >,
  onBrowserState: (listener) => {
    const handler = (_event: IpcRendererEvent, event: unknown): void => {
      listener(event as Parameters<typeof listener>[0]);
    };
    ipcRenderer.on(IPC.onBrowserState, handler);
    return () => ipcRenderer.removeListener(IPC.onBrowserState, handler);
  },
  // No `ipcRenderer.invoke` here: `webUtils` is a RENDERER-side module, and a
  // `File` could not cross to main anyway. Electron returns '' for a file with
  // no path on disk; the renderer wants that as an absence.
  filePath: (file) => webUtils.getPathForFile(file) || null,
};

contextBridge.exposeInMainWorld('geniro', api);
