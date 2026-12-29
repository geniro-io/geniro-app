import { defineSettings } from '../settings-catalog';

export const GENERAL_SETTINGS = defineSettings('general', {
  theme: {
    label: 'Theme',
    description: 'System follows your device.',
    words: 'appearance look colour color light dark',
    why: 'Pick a colour theme for the whole app. System follows the light or dark appearance of macOS and switches with it, for example at sunset.',
  },
  collapseToolSteps: {
    label: 'Fold the agent’s steps',
    description: 'Show the answer, keep the work behind one line.',
    words:
      'keep intermediate steps collapsed transcript tool calls file edits open closed',
  },
  historyPageSize: {
    label: 'Messages loaded at once',
    words: 'items loaded at a time transcript history page size long chat',
  },
  archivedChats: {
    label: 'Delete archived chats',
    words: 'archive archived chats keep for ever retention auto-delete',
    why: 'Archived chats are kept until you delete them. Pick a period here and Geniro deletes each archived chat for good once it has been archived that long: its conversation, files and history. Never deletes nothing on its own. The clock starts when you archived the chat, not when you last used it.',
  },
  suggestedReplies: {
    label: 'Suggest my next message',
    description: 'A grey draft in the message field once an agent finishes.',
    words: 'suggested replies offer replies under an answer figures shown used',
    why: 'When an agent finishes and the message field is empty, a model guesses what you would write next and shows it there in grey. Tab or → puts it in the field, on a phone the Use button does; Esc hides it. Nothing is ever sent by itself. Often there is no guess worth showing, and the field stays as it is. Only the chat you are looking at is read.',
  },
  suggestedRepliesWriter: {
    label: 'Written by',
    within: 'Suggested replies',
    words: 'suggested replies model effort thinking cheapest',
    why: "Which model writes the suggestions. Geniro never picks one for you: until you do, none are written. The model gets the words of the conversation, both yours and the agent's, without commands, their output or files, and each guess is paid for by the account it runs on. One model for every chat sends the words of every agent's chats to that one model.",
  },
  updateStatus: {
    label: 'Geniro version',
    words:
      'update status check now restart to update now last update attempt failed log',
  },
  checkForUpdates: {
    label: 'Check automatically',
    description: 'Tells you about a new version; never installs by itself.',
    words: 'check for updates automatically',
    why: 'On, Geniro asks its public release page whether a newer version exists when it starts and every few minutes after, and tells you when one does. It never installs or restarts by itself: you press Update now, then Restart to update. Off, it checks only when you press Check now.',
  },
  updateChannel: {
    label: 'Which updates',
    description: 'Beta gets every change as soon as it is merged.',
    words: 'update channel stable beta release',
    desktopOnly: true,
  },
  keyboardShortcuts: {
    label: 'Keyboard shortcuts',
    words: 'all shortcuts keys hotkeys help',
  },
  runOnboarding: {
    label: 'Set up Geniro again',
    description: 'Your settings stay as they are.',
    words: 'run onboarding again setup first run tour help',
  },
  practice: {
    label: 'Practice with sample items',
    description: 'Seven short steps; nothing of yours changes.',
    words: 'practice with sample items tour chip remove sample items help',
    desktopOnly: true,
  },
  remoteWork: {
    label: 'Remote work (experimental)',
    description:
      'Open Geniro on your own machines, use chats by key, run agents in a cloud.',
    words: 'machines server linux ssh access keys api cloud experimental beta',
    help: 'On, Settings gets two pages, and Agent apps says which agents can also run in the cloud of their maker. Machines: add a Linux machine that runs Geniro as a service, and open its chats in a window of their own over your own ssh. Access keys: let your own programs use the chats of this Mac.\n\nOff, neither shows, nothing connects, no key works and no chat starts in a cloud. The machines and keys you added stay for when you turn it on again.',
    desktopOnly: true,
  },
  daemonInspect: {
    label: 'Let a debugger attach to Geniro',
    words: 'attach a debugger to the daemon diagnostics inspector chrome',
    desktopOnly: true,
  },
  debugLog: {
    label: 'Debug log',
    description: 'Lines you can copy into a bug report.',
    words: 'diagnostics logs bug report',
    desktopOnly: true,
  },
});
