import { defineSettings } from '../settings-catalog';

export const SHARING_SETTINGS = defineSettings('sharing', {
  agentsShare: {
    label: 'Let agents share pages',
    description: 'Agents may upload a page as an encrypted link themselves.',
    desktopOnly: true,
    hint: 'An encrypted link lets someone outside Geniro open a page an agent made, such as a report. Here you decide whether agents may create those links themselves. Leave it off and only you can share, with the Share button on a page.\n\nWhen this is on, you can ask an agent in a chat to share a page and it will upload it and hand you the link. Agents are told to share only when you or their instructions ask, but nothing else stops one that shares anyway — leave it off if your chats read pages or files you do not trust. When it is off, agents are told they cannot share, and only your own Share button works.',
  },
  defaultPlace: {
    label: 'Default place to share to',
    desktopOnly: true,
    hint: 'The default place. Pressing Share on a page, or an agent sharing one, uploads it here. You can keep several places and switch the default at any time; links already shared stay where they were uploaded.',
  },
  autoRevoke: {
    label: 'Revoke shared pages',
    desktopOnly: true,
    hint: 'A shared link works until you revoke it. This can revoke old ones for you, so a page does not stay open to anyone with the link forever.\n\nPick how long a page stays shared. Once it is older than that, Geniro deletes the uploaded copy and the link stops opening for everyone. It cannot be undone, so leave it on Never if you want links to last until you decide.',
  },
});
