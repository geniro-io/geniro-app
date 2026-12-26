import { AGENTS_MICROPHONE_NOTICE } from '../../../shared/dictation';
import { defineSettings } from '../settings-catalog';

export const VOICE_SETTINGS = defineSettings('voice', {
  voiceInput: {
    label: 'Voice input',
    description: 'Adds a microphone to the fields you write in.',
    hint: 'Messages, answers to questions, queued messages, card descriptions and schedules. The words appear where the caret stands while you speak. Speech is turned into text on this Mac: the sound never leaves it and is not saved.',
    desktopOnly: true,
  },
  model: {
    label: 'Speech model',
    hint: 'Whisper large-v3-turbo, downloaded once from Geniro’s releases. Deleting it frees the space; dictation offers the download again.',
    desktopOnly: true,
  },
  microphone: {
    label: 'Microphone',
    hint: 'A microphone picked here is used while it is connected. Without it Geniro records from the one macOS uses.',
    desktopOnly: true,
  },
  access: {
    label: 'Microphone access',
    description: AGENTS_MICROPHONE_NOTICE,
    hint: 'macOS gives the microphone to Geniro as a whole, and counts the commands your agents run as part of it. Turn Geniro off in System Settings → Privacy & Security → Microphone to take it back from both.',
    desktopOnly: true,
  },
  language: {
    label: 'Language',
    hint: 'Auto works it out from each recording. Pick one when short phrases come out in the wrong language.',
    desktopOnly: true,
  },
  words: {
    label: 'Words to recognise',
    description: 'Names and terms to spell your way, separated by commas.',
    hint: 'They are given to the model as a hint, so it writes them as you do instead of as they sound.',
    desktopOnly: true,
  },
  projectWords: {
    label: 'Add names from the project',
    description: 'The project, branch, team members and changed files.',
    hint: 'Those of the thread, card or schedule you dictate into. They follow your own words in the hint, as many as fit. They stay on this Mac and are not written to the log.',
    desktopOnly: true,
  },
  sendAfterPause: {
    label: 'Send after a pause',
    description: 'Sends without letting you check the recognised text.',
    hint: 'After a short press and 3 seconds of silence, the message goes out as Enter would send it. Never when you hold the key, type meanwhile, finish it yourself, or when some of the speech got no text. Other fields only get the words.',
    desktopOnly: true,
  },
  shortcut: {
    label: 'Shortcut',
    description: 'Press to start and stop, or hold to talk.',
    hint: 'Works in the field with the caret, or in the open thread’s field. Enter finishes the recording and leaves its words, Esc takes them out again.',
    desktopOnly: true,
  },
  otherDictation: {
    label: 'Other dictation',
    description:
      'macOS Dictation and other dictation apps work in these fields too. Stop them with the same key you started with: Esc also stops the agent.',
    hint: 'macOS Dictation is turned on in System Settings → Keyboard.',
    desktopOnly: true,
  },
});
