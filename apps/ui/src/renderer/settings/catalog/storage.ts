import { defineSettings } from '../settings-catalog';

export const STORAGE_SETTINGS = defineSettings('storage', {
  archivedChats: {
    label: 'Archived chats',
    hint: 'A chat deleted here loses its transcript, its files and its agent conversation for good. Age counts from when a chat was archived, not when it was last used; chats archived more recently than the period you pick stay. Compact the database afterwards to give the space back to the disk.',
    desktopOnly: true,
  },
});
