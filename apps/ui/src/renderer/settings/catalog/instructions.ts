import { defineSettings } from '../settings-catalog';

export const INSTRUCTIONS_SETTINGS = defineSettings('instructions', {
  replyLanguage: {
    label: 'Reply language',
    hint: 'Agents usually answer in the language of your message. Write a language here, such as Russian, and every agent answers you in it even when the code, files and tools around it are in English. Leave it empty to let the agent choose.',
  },
});
