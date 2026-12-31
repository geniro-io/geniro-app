import { defineSettings } from '../settings-catalog';

export const SHARING_SETTINGS = defineSettings('sharing', {
  agentsShare: {
    label: 'Agents may share artifacts by link',
    description: 'The artifact is encrypted; only its link opens it.',
    words: 'let agents share artifacts pages encrypted',
    desktopOnly: true,
    why: 'An encrypted link lets someone outside Geniro open an artifact an agent made, such as a report. Here you decide whether agents may create those links themselves. Leave it off and only you can share, with the Share button on an artifact.\n\nWhen this is on, you can ask an agent in a chat to share an artifact and it will upload it and hand you the link. Agents are told to share only when you or their instructions ask, but nothing else stops one that shares anyway: leave it off if your chats read pages or files you do not trust. When it is off, agents are told they cannot share, and only your own Share button works.',
  },
  places: {
    label: 'Where shared artifacts are stored',
    words:
      'places to share to destinations add a place check sign in remove google cloud storage amazon s3 bucket upload command',
    desktopOnly: true,
  },
  defaultPlace: {
    label: 'Used by default',
    words: 'default place to share to',
    desktopOnly: true,
  },
  shared: {
    label: 'Shared now',
    words: 'shared artifacts pages revoke get link copy link stop sharing',
    desktopOnly: true,
  },
  autoRevoke: {
    label: 'Stop sharing automatically',
    description: 'Counted from the first share; the link stops opening.',
    words: 'revoke shared artifacts pages after days expiry',
    desktopOnly: true,
  },
});
