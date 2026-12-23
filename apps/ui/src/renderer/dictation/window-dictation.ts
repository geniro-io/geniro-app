import { Dictation } from './dictation';
import { startRecorder } from './recorder';
import {
  hearRecording,
  prepareSpeech,
  transcribeRecording,
} from './transcribe';
import { voiceSettingsNow } from './voice-input';

/** What dictation needs from the app around it, given by `DictationHost`. */
export interface DictationSurroundings {
  showHomeless: (spoken: string) => void;
  showUnseenFailure: (key: string) => void;
  openVoiceSettings: () => void;
}

const NOWHERE: DictationSurroundings = {
  showHomeless: () => undefined,
  showUnseenFailure: () => undefined,
  openVoiceSettings: () => undefined,
};

let surroundings = NOWHERE;

export function setDictationSurroundings(
  next: DictationSurroundings | null,
): void {
  surroundings = next ?? NOWHERE;
}

export function openVoiceSettings(): void {
  surroundings.openVoiceSettings();
}

/** The one recording this window can make. */
export const dictation = new Dictation({
  startRecorder,
  transcribe: transcribeRecording,
  hear: hearRecording,
  prepare: prepareSpeech,
  askAccess: () => window.geniro.askMicrophoneAccess(),
  settings: voiceSettingsNow,
  onHomeless: (spoken) => surroundings.showHomeless(spoken),
  onUnseenFailure: (key) => surroundings.showUnseenFailure(key),
});
