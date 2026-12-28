import { defineSettings } from '../settings-catalog';

export const NOTIFICATIONS_SETTINGS = defineSettings('notifications', {
  notifications: {
    label: 'Show notifications',
    words: 'show system notifications banner macos',
    why: 'On, macOS shows a banner when an agent asks you a question or finishes; clicking the banner opens that chat. You get none for the chat you are looking at, or for a reply you stopped yourself. Which events count is set under Tell me about; other notices, such as a missed scheduled run or a finished download, follow this switch alone. Off, Geniro posts nothing and you see news only when you look at the app.',
  },
  delivery: {
    label: 'macOS lets Geniro notify you',
    words: 'macos permission allowed send a test macos settings',
  },
  dockBadge: {
    label: 'Number on the Dock icon',
    description: 'How many chats need you.',
    words: 'show a count on the dock icon badge',
    desktopOnly: true,
  },
  resourceAlerts: {
    label: 'Warn when memory or disk runs low',
    words: 'warn about memory and disk use resource alerts',
    desktopOnly: true,
    why: "Geniro watches how much memory each chat's processes (the agent, its tools, servers it started) take, how fast that grows, and how much memory and disk the Mac has left. Past a limit it shows a strip at the top of the window and posts a notification naming the chat, so you can stop it before the Mac slows down. Off, Geniro stops reading these figures at all.",
  },
  notifyQuestion: {
    label: 'Questions',
    words: 'notify me about questions',
  },
  notifyApproval: {
    label: 'Permissions',
    words: 'notify me about approvals',
  },
  notifyDecision: {
    label: 'Decisions',
    description: 'A chat leaves you something to decide.',
    words: 'notify me about decisions',
  },
  notifyFinished: {
    label: 'Finished chats',
    words: 'notify me about finished threads',
  },
  notifyFailed: {
    label: 'Failed chats',
    words: 'notify me about failed threads',
  },
  notifyMonitor: {
    label: 'What an agent is watching',
    description: 'Each time a running command wakes it.',
    words: 'notify me about monitor reports',
  },
  notifyPlugin: {
    label: 'Plugin messages',
    description: 'A plugin writes to you in the Manager’s chat.',
    words: 'notify me about plugin messages',
  },
  recentNotifications: {
    label: 'Sent lately',
    words: 'recent notifications sent not sent why',
  },
});
