import { defineSettings } from '../settings-catalog';

export const SEARCH_SETTINGS = defineSettings('knowledge', {
  searchByMeaning: {
    label: 'Find the same thing in other words',
    words: 'search by meaning semantic embedding model language',
    help: 'Off, agents and the app search by words only. On, a note, document or chat that means the same is found too, in any language.\n\nTurning it on downloads the search model once, from Geniro’s releases, and it runs on this Mac. Chats are indexed in the background, about four hours of processor time for your current history and then about ten minutes a day; the index grows about 150 MB a month, and chats pause while the Mac runs on battery.',
  },
  memoryNotes: {
    label: 'In notes',
    within: 'Search by meaning',
    words: 'memory notes search by meaning',
    desktopOnly: true,
  },
  knowledgeDocuments: {
    label: 'In documents',
    within: 'Search by meaning',
    words: 'knowledge documents search by meaning',
    desktopOnly: true,
  },
  chatMessages: {
    label: 'In chats',
    within: 'Search by meaning',
    description: 'Takes the most processor time and disk.',
    words: 'chat messages search by meaning',
    desktopOnly: true,
  },
  indexChatsFrom: {
    label: 'Chats from',
    within: 'Search by meaning',
    words: 'index chats from period days all time search by meaning',
    desktopOnly: true,
  },
});
