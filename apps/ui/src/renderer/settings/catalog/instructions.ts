import { defineSettings } from '../settings-catalog';

export const INSTRUCTIONS_SETTINGS = defineSettings('instructions', {
  replyLanguage: {
    label: 'Reply language',
    description: 'Every agent answers you in this language.',
    hint: 'Agents usually answer in the language of your message. Write a language here, such as Russian, and every agent answers you in it even when the code, files and tools around it are in English. Leave it empty to let the agent choose.',
  },
  customInstructions: {
    label: 'For every agent',
    description:
      'Handed to every agent at the start of each new chat or team run — one already running keeps what it started with.',
    hint: 'Text you write here is handed to every agent at the start of every new chat and team run, before your first message — a good place for how you like to work ("prefer small diffs", "answer briefly").\n\nA chat that is already running keeps what it started with. Remove from existing chats takes it out of those too.',
  },
  commandCenter: {
    label: 'Command center instructions',
    hint: "Text you write here is added to the command center manager's brief. Empty adds nothing.",
  },
});
