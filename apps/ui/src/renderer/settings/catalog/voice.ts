import { AGENTS_MICROPHONE_NOTICE } from '../../../shared/dictation';
import { primaryKeys } from '../../../shared/shortcuts';
import { defineSettings } from '../settings-catalog';

export const VOICE_SETTINGS = defineSettings('voice', {
  voiceInput: {
    label: 'Voice input',
    description: 'Adds a microphone to the fields you write in.',
    words: 'dictation speech to text record talk privacy on this mac',
    desktopOnly: true,
  },
  model: {
    label: 'Speech model',
    words: 'whisper download delete update dictation',
    desktopOnly: true,
  },
  listening: {
    label: 'Listening',
    words: 'dictation microphone language keys',
    desktopOnly: true,
  },
  microphone: {
    label: 'Microphone',
    words: 'input device headset',
    desktopOnly: true,
  },
  access: {
    label: 'Microphone access',
    description: AGENTS_MICROPHONE_NOTICE,
    words: 'system settings privacy security macos permission',
    desktopOnly: true,
  },
  language: {
    label: 'Language',
    words: 'auto russian english dictation',
    desktopOnly: true,
  },
  sendAfterPause: {
    label: 'Send after a pause',
    description: 'Sends without letting you check the recognised text.',
    words: 'silence enter send automatically',
    desktopOnly: true,
  },
  shortcut: {
    label: 'Voice typing shortcut',
    description: `Press ${primaryKeys('dictate')} to start and press again to stop. Or hold ${primaryKeys('dictate')} while you speak.`,
    words: 'keys keyboard push to talk dictate other macos dictation',
    desktopOnly: true,
  },
  wordsGroup: {
    label: 'Words it should know',
    words: 'words to recognise hints',
    desktopOnly: true,
  },
  projectWords: {
    label: 'Names from the project',
    description: 'Project, branch, agent and file names.',
    words: 'add names from the project team members changed files',
    desktopOnly: true,
  },
  words: {
    label: 'My words',
    description: 'Names and terms to spell your way, separated by commas.',
    words: 'words to recognise terms spelling hints',
    desktopOnly: true,
  },
});
