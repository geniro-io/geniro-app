import { defineSettings } from '../settings-catalog';

export const SEARCH_SETTINGS = defineSettings('search', {
  searchByMeaning: {
    label: 'Search by meaning',
    description:
      'Find notes, documents and chats that mean the same, in any language.',
    hint: 'Off: agents and the app search by words only, exactly as before. On: a note, document or chat that means the same thing is found too.',
  },
  memoryNotes: {
    label: 'Memory notes',
    hint: 'Turning this off leaves your notes in place; word search keeps finding them.',
  },
  knowledgeDocuments: {
    label: 'Knowledge documents',
    hint: 'Turning this off leaves the documents in place; word search keeps finding them.',
  },
  chatMessages: {
    label: 'Chat messages',
    hint: 'Chats outside the window below leave the meaning index; word search still finds them.',
  },
  indexChatsFrom: {
    label: 'Index chats from',
    hint: 'Pick a period, or Custom for any number of whole days.',
  },
});
