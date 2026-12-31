import { defineSettings } from '../settings-catalog';

export const STORAGE_SETTINGS = defineSettings('storage', {
  total: {
    label: 'Space used',
    words: 'in use total disk measure again data folder size',
    desktopOnly: true,
  },
  canBeFreed: {
    label: 'Can be freed',
    words: 'clean up delete free space',
    desktopOnly: true,
  },
  everythingElse: {
    label: 'Everything else',
    words: 'chats teams app in use',
    desktopOnly: true,
  },
  archivedChats: {
    label: 'Archived chats',
    words:
      'delete archived chats older than days all in the archive transcripts files agent conversations',
    desktopOnly: true,
  },
  finishedCopies: {
    label: 'Worktrees of finished tasks',
    words: 'task worktrees checkouts remove git branch',
    desktopOnly: true,
  },
  oldLogs: {
    label: 'Old logs',
    words: 'logs delete debug log',
    desktopOnly: true,
  },
  unusedChatFiles: {
    label: 'Unused chat files',
    words: 'orphaned chat folders pictures artifacts pages uploads delete',
    desktopOnly: true,
  },
  unusedTaskFiles: {
    label: 'Unused task files',
    words: 'orphaned task files board card pictures delete',
    desktopOnly: true,
  },
  teamBackups: {
    label: 'Team backups',
    words: 'old team copies delete',
    desktopOnly: true,
  },
  oldFiles: {
    label: 'Old files nobody uses',
    description: 'Written by older versions.',
    words: 'leftovers delete',
    desktopOnly: true,
  },
  oldSettingsCopies: {
    label: 'Old settings copies',
    description: 'Copies of your settings file.',
    words: 'settings copies corrupt backup delete',
    desktopOnly: true,
  },
  chatHistory: {
    label: 'Chat history',
    description: 'Your chats and their messages.',
    words: 'database compact free up space runs history restart',
    desktopOnly: true,
  },
  agentConversations: {
    label: 'Agent conversations',
    description: 'Your chats resume from these.',
    words: 'agent sessions resume',
    desktopOnly: true,
  },
  chatFiles: {
    label: 'Files from chats',
    description: 'Deleted with their chat.',
    words: 'chat files pictures artifacts pages uploads',
    desktopOnly: true,
  },
  taskFiles: {
    label: 'Task files',
    description: 'Deleted with their card.',
    words: 'board card pictures attachments',
    desktopOnly: true,
  },
  otherCopies: {
    label: 'Other worktrees',
    description: 'Of open tasks, scheduled runs and the rest.',
    words: 'task worktrees checkouts remove',
    desktopOnly: true,
  },
  speechModel: {
    label: 'Speech model',
    description: 'For dictation.',
    words: 'voice input model delete',
    desktopOnly: true,
  },
  searchModel: {
    label: 'Search model',
    description: 'For search by meaning.',
    words: 'embedding model delete',
    desktopOnly: true,
  },
  searchIndex: {
    label: 'Search index',
    description: 'Rebuilt if you delete it.',
    words: 'search by meaning index delete',
    desktopOnly: true,
  },
  appFiles: {
    label: 'App files',
    description: 'Window cache, teams, MCP servers and more.',
    words:
      'teams and app plugins mcp servers connections agent caches app state window data logs clear cache',
    desktopOnly: true,
  },
  teams: {
    label: 'Teams',
    description: 'Your team library.',
    words: 'app files',
    desktopOnly: true,
  },
  plugins: {
    label: 'Plugins',
    description: 'Managed in Settings → Plugins.',
    words: 'approved copies earlier versions',
    desktopOnly: true,
  },
  pluginData: {
    label: 'Plugin data',
    description: 'What your plugins remember between runs.',
    words: 'saved records not needed deleted plugin',
    desktopOnly: true,
  },
  connections: {
    label: 'MCP servers',
    description: 'Your servers and their approved copies.',
    words: 'mcp servers',
    desktopOnly: true,
  },
  agentCaches: {
    label: 'Agent caches',
    description: 'Rebuilt whenever they are missing.',
    words: 'probes listings',
    desktopOnly: true,
  },
  appState: {
    label: 'App state',
    description: 'Needed to run Geniro, so it is kept.',
    words: 'app files',
    desktopOnly: true,
  },
  debugLog: {
    label: 'Debug log',
    description: 'The log being written stays.',
    words: 'logs',
    desktopOnly: true,
  },
  windowData: {
    label: 'Window data',
    description: 'Settings and pairings, so it is kept.',
    words: 'browser data local storage',
    desktopOnly: true,
  },
  windowCache: {
    label: 'Window cache',
    description: 'Refills as you use the app.',
    words: 'clear cache browser cache',
    desktopOnly: true,
  },
});
