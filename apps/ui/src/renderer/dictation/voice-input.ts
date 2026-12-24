import { useEffect } from 'react';

import {
  DEFAULT_VOICE_INPUT,
  type SpeechModelState,
  type VoiceInputSettings,
} from '../../shared/contracts';
import { createLiveValue, useLiveValue } from '../components/live-value';
import { describeDaemonError } from '../daemon-api';
import { isRemoteRuntime } from '../remote/remote-session';

export interface VoiceInput {
  /** The defaults until the settings are read. */
  settings: VoiceInputSettings;
  /** Null until main has answered. */
  model: SpeechModelState | null;
  readError: string | null;
}

const voiceInput = createLiveValue<VoiceInput>({
  settings: DEFAULT_VOICE_INPUT,
  model: null,
  readError: null,
});

let following = false;

/** Reads the settings and the model once a window, then follows the model. */
function follow(): void {
  if (following || isRemoteRuntime()) {
    return;
  }
  following = true;
  window.geniro.onSpeechModelState((model) =>
    voiceInput.set((now) => ({ ...now, model })),
  );
  window.geniro.onSettingsChanged(
    () => void readVoiceSettings().catch(() => undefined),
  );
  void readVoiceInput();
}

let writing = 0;

async function readVoiceSettings(): Promise<void> {
  const settings = (await window.geniro.getSettings()).voiceInput;
  if (writing === 0) {
    voiceInput.set((now) => ({ ...now, settings }));
  }
}

export async function readVoiceInput(): Promise<void> {
  try {
    const [model] = await Promise.all([
      window.geniro.getSpeechModelState(),
      readVoiceSettings(),
    ]);
    voiceInput.set((now) => ({ ...now, model, readError: null }));
  } catch (err) {
    voiceInput.set((now) => ({ ...now, readError: describeDaemonError(err) }));
  }
}

export function useVoiceInput(): VoiceInput {
  useEffect(follow, []);
  return useLiveValue(voiceInput);
}

export function voiceSettingsNow(): VoiceInputSettings {
  return voiceInput.get().settings;
}

export function voiceInputReady({ settings, model }: VoiceInput): boolean {
  return settings.mode === 'on' && model?.phase === 'ready';
}

export function isVoiceInputReady(): boolean {
  return voiceInputReady(voiceInput.get());
}

export async function saveVoiceInput(
  patch: Partial<Omit<VoiceInputSettings, 'mode'>>,
): Promise<void> {
  const next = { ...voiceInput.get().settings, ...patch };
  voiceInput.set((now) => ({ ...now, settings: next }));
  writing += 1;
  try {
    await window.geniro.updateSettings({ voiceInput: next });
  } finally {
    writing -= 1;
    await readVoiceSettings();
  }
}

export async function setVoiceInputOn(on: boolean): Promise<void> {
  const saved = await window.geniro.setVoiceInputEnabled(on);
  voiceInput.set((now) => ({ ...now, settings: saved.voiceInput }));
}

/** Turns dictation on: downloads the model, or only switches it on when the model is here already. */
export async function downloadSpeechModel(): Promise<void> {
  const model = await window.geniro.downloadSpeechModel();
  voiceInput.set((now) => ({ ...now, model }));
  await readVoiceSettings();
}

/** Moves to the model this build pins; dictation goes on with the one on disk meanwhile. */
export async function updateSpeechModel(): Promise<void> {
  const model = await window.geniro.updateSpeechModel();
  voiceInput.set((now) => ({ ...now, model }));
}

export async function cancelSpeechModelDownload(): Promise<void> {
  const model = await window.geniro.cancelSpeechModelDownload();
  voiceInput.set((now) => ({ ...now, model }));
  await readVoiceSettings();
}

export async function deleteSpeechModel(): Promise<void> {
  const model = await window.geniro.deleteSpeechModel();
  voiceInput.set((now) => ({ ...now, model }));
  await readVoiceSettings();
}
