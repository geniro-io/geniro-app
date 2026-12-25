import { DICTATION_MAX_SECONDS } from '../../shared/dictation';

export const DICTATION_SAMPLE_RATE = 16_000;

/** How many level readings a second the worklet gives: its blocks are 2,000 samples long. */
export const LEVELS_PER_SECOND = 8;

const MAX_SAMPLES = DICTATION_MAX_SECONDS * DICTATION_SAMPLE_RATE;
const FLUSH_TIMEOUT_MS = 1_000;

export type RecorderFailure = 'denied' | 'no-microphone' | 'not-started';

export class RecorderStartError extends Error {
  constructor(readonly failure: RecorderFailure) {
    super(`the microphone did not start: ${failure}`);
  }
}

export interface RecorderEvents {
  /** The loudness of the newest block, 0 to 1, and how long the recording is. */
  onLevel: (level: number, seconds: number) => void;
  /** The microphone went away: unplugged, or taken by macOS. */
  onLost: () => void;
  /** The recording is as long as one may be. */
  onFull: () => void;
}

export interface Recorder {
  /** What it heard so far, from this sample on. */
  heardSince: (sample: number) => Int16Array;
  /** Stops the microphone and hands over everything it heard. */
  finish: () => Promise<Int16Array>;
  /** Stops the microphone and forgets what it heard. */
  discard: () => void;
}

export type StartRecorder = (
  microphoneId: string | null,
  events: RecorderEvents,
) => Promise<Recorder>;

export function recorderFailureOf(err: unknown): RecorderFailure {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'denied';
  }
  return name === 'NotFoundError' ? 'no-microphone' : 'not-started';
}

/** Speech sits near the bottom of a linear scale, so the reading is in decibels, -55 and quieter as 0 and -8 and louder as 1, squared to tell loud from louder. */
export function levelOf(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0;
  }
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  const decibels = 10 * Math.log10(sum / samples.length + 1e-12);
  return Math.min(1, Math.max(0, (decibels + 55) / 47)) ** 2;
}

export function toPcm16(blocks: readonly Float32Array[]): Int16Array {
  const total = blocks.reduce((sum, block) => sum + block.length, 0);
  const pcm = new Int16Array(total);
  let at = 0;
  for (const block of blocks) {
    for (const sample of block) {
      const clipped = Math.max(-1, Math.min(1, sample));
      pcm[at] = Math.round(clipped * (clipped < 0 ? 32_768 : 32_767));
      at += 1;
    }
  }
  return pcm;
}

interface WorkletBlock {
  samples: Float32Array;
  last: boolean;
}

/** Records the microphone as 16 kHz mono. A chosen microphone that is not connected falls back to the system's. */
export const startRecorder: StartRecorder = async (microphoneId, events) => {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        ...(microphoneId === null ? {} : { deviceId: { ideal: microphoneId } }),
      },
    });
  } catch (err) {
    throw new RecorderStartError(recorderFailureOf(err));
  }
  let context: AudioContext | null = null;
  const release = (): void => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    void context?.close().catch(() => undefined);
  };
  let node: AudioWorkletNode;
  try {
    context = new AudioContext({ sampleRate: DICTATION_SAMPLE_RATE });
    await context.audioWorklet.addModule(
      new URL('dictation-recorder.js', document.baseURI).href,
    );
    node = new AudioWorkletNode(context, 'dictation-recorder', {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    context.createMediaStreamSource(stream).connect(node);
    await context.resume();
  } catch {
    release();
    throw new RecorderStartError('not-started');
  }

  let blocks: Float32Array[] = [];
  let heard = 0;
  let ended = false;
  let flushed: () => void = () => undefined;
  const flush = new Promise<void>((resolve) => {
    flushed = resolve;
  });

  node.port.onmessage = ({ data }: MessageEvent<WorkletBlock>): void => {
    const room = MAX_SAMPLES - heard;
    const samples =
      data.samples.length > room ? data.samples.slice(0, room) : data.samples;
    if (samples.length > 0) {
      blocks.push(samples);
      heard += samples.length;
    }
    if (data.last) {
      flushed();
      return;
    }
    if (ended) {
      return;
    }
    events.onLevel(levelOf(samples), heard / DICTATION_SAMPLE_RATE);
    if (heard >= MAX_SAMPLES) {
      ended = true;
      events.onFull();
    }
  };
  for (const track of stream.getAudioTracks()) {
    track.addEventListener('ended', () => {
      if (!ended) {
        ended = true;
        events.onLost();
      }
    });
  }

  return {
    heardSince: (sample) => {
      let before = 0;
      const since: Float32Array[] = [];
      for (const block of blocks) {
        if (before + block.length > sample) {
          since.push(block.subarray(Math.max(0, sample - before)));
        }
        before += block.length;
      }
      return toPcm16(since);
    },
    finish: async () => {
      ended = true;
      node.port.postMessage('stop');
      await Promise.race([
        flush,
        new Promise<void>((resolve) => {
          setTimeout(resolve, FLUSH_TIMEOUT_MS);
        }),
      ]);
      release();
      return toPcm16(blocks);
    },
    discard: () => {
      ended = true;
      node.port.onmessage = null;
      blocks = [];
      release();
    },
  };
};
