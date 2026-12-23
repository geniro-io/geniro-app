import type { VoiceInputSettings } from '../../shared/contracts';
import { createDaemonApis, type DaemonApis } from '../daemon-api';
import { DICTATION_SAMPLE_RATE } from './recorder';

/**
 * The daemon gives up first, so the reason it logs is its own.
 * TWIN: `transcribeTimeoutMs` in `apps/daemon/src/v1/speech/speech.types.ts`.
 */
export function transcribeWaitMs(seconds: number): number {
  return 120_000 + Math.ceil(seconds) * 2_000 + 10_000;
}

const BASE64_STEP = 0x8000;

export function pcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  for (let at = 0; at < bytes.length; at += BASE64_STEP) {
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_STEP));
  }
  return btoa(binary);
}

async function apis(): Promise<DaemonApis> {
  const handle = await window.geniro.getDaemonHandle();
  if (handle === null) {
    throw new Error('the daemon is not running');
  }
  return createDaemonApis(handle);
}

/** Reads the model into memory while the user is still talking. */
export async function prepareSpeech(): Promise<void> {
  await (await apis()).speech.prepareSpeech();
}

/** The words in a recording, or null when nobody spoke in it. */
export async function transcribeRecording(
  pcm: Int16Array,
  { language, words }: Pick<VoiceInputSettings, 'language' | 'words'>,
  cancelled: AbortSignal,
): Promise<string | null> {
  const seconds = pcm.length / DICTATION_SAMPLE_RATE;
  const answer = await (
    await apis()
  ).speech.transcribeSpeech(
    { transcribeSpeechDto: { pcm: pcmToBase64(pcm), language, words } },
    {
      signal: AbortSignal.any([
        cancelled,
        AbortSignal.timeout(transcribeWaitMs(seconds)),
      ]),
    },
  );
  return answer.outcome === 'text' && answer.text !== '' ? answer.text : null;
}
