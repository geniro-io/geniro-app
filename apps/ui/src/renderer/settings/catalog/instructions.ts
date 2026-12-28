import { defineSettings } from '../settings-catalog';

export const INSTRUCTIONS_SETTINGS = defineSettings('instructions', {
  replyLanguage: {
    label: 'Answer me in',
    words: 'reply language russian english',
    why: 'Agents usually answer in the language of your message. Write a language here, such as Russian, and every agent answers you in it even when the code, files and tools around it are in English. Leave it empty to let the agent choose.',
  },
  customInstructions: {
    label: 'For every agent',
    words: 'custom instructions rules prompt',
    why: 'Text you write here is handed to every agent at the start of every new chat and team run, before your first message: a good place for how you like to work ("prefer small diffs", "answer briefly").\n\nA chat that is already running keeps what it started with. Remove my instructions from old chats, in Settings, takes it out of those too.',
  },
  commandCenter: {
    label: 'For the Manager only',
    words: 'manager instructions command center',
  },
  hostPreamble: {
    label: 'What Geniro already tells every agent',
    words: 'geniro already tells every agent this first preamble system prompt',
  },
  removeFromOldChats: {
    label: 'Remove my instructions from old chats',
    description: 'New chats keep them.',
    words: 'remove from existing chats',
  },
});
