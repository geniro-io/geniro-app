// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_VOICE_INPUT } from '../../shared/contracts';
import { DICTATION_MAX_SECONDS } from '../../shared/dictation';
import {
  DICTATION_SAMPLE_RATE,
  levelOf,
  recorderFailureOf,
  startRecorder,
  toPcm16,
} from './recorder';
import {
  pcmToBase64,
  transcribeRecording,
  transcribeWaitMs,
} from './transcribe';

const speech = vi.hoisted(() => ({
  transcribeSpeech: vi.fn(),
  getSpeechStatus: vi.fn(),
}));

vi.mock('../daemon-api', () => ({ createDaemonApis: () => ({ speech }) }));

const named = (name: string): Error =>
  Object.assign(new Error('refused'), { name });

describe('recorderFailureOf', () => {
  it.each([
    ['NotAllowedError', 'denied'],
    ['NotFoundError', 'no-microphone'],
    ['NotReadableError', 'not-started'],
    ['OverconstrainedError', 'not-started'],
  ])('%s reads as %s', (name, failure) => {
    expect(recorderFailureOf(named(name))).toBe(failure);
  });
});

describe('levelOf', () => {
  it('is 0 for silence, 1 for a shout and in between for speech', () => {
    expect(levelOf(new Float32Array(100))).toBe(0);
    expect(levelOf(new Float32Array(100).fill(1))).toBe(1);
    expect(levelOf(new Float32Array(100).fill(0.03))).toBeCloseTo(0.27, 2);
    expect(levelOf(new Float32Array(0))).toBe(0);
  });
});

describe('the recording on its way to the daemon', () => {
  it('is 16-bit, clipped, in the order it was heard', () => {
    expect([
      ...toPcm16([
        new Float32Array([0, 1, -1]),
        new Float32Array([2, -2, 0.5]),
      ]),
    ]).toEqual([0, 32767, -32768, 32767, -32768, 16384]);
  });

  it('goes as base64 of its little-endian bytes, however long it is', () => {
    const pcm = Int16Array.from(
      { length: 40_000 },
      (_, index) => index - 20_000,
    );
    const bytes = Uint8Array.from(atob(pcmToBase64(pcm)), (char) =>
      char.charCodeAt(0),
    );
    expect(new Int16Array(bytes.buffer)).toEqual(pcm);
  });

  it('is waited for longer than the daemon works on it', () => {
    const daemonLimit = (seconds: number): number =>
      120_000 + Math.ceil(seconds) * 2_000;
    for (const seconds of [0.4, 60, 300]) {
      expect(transcribeWaitMs(seconds)).toBeGreaterThan(daemonLimit(seconds));
    }
  });
});

describe('startRecorder', () => {
  const newTrack = () => Object.assign(new EventTarget(), { stop: vi.fn() });
  let track: ReturnType<typeof newTrack>;
  const getUserMedia = vi.fn();
  const close = vi.fn(async () => undefined);
  const events = { onLevel: vi.fn(), onLost: vi.fn(), onFull: vi.fn() };
  let port: {
    onmessage: ((event: { data: unknown }) => void) | null;
    postMessage: (message: string) => void;
  };
  const hears = (samples: Float32Array, last = false): void =>
    port.onmessage?.({ data: { samples, last } });

  beforeEach(() => {
    vi.clearAllMocks();
    track = newTrack();
    getUserMedia.mockResolvedValue({
      getTracks: () => [track],
      getAudioTracks: () => [track],
    });
    port = {
      onmessage: null,
      postMessage: () => hears(new Float32Array([1]), true),
    };
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal(
      'AudioContext',
      class {
        audioWorklet = { addModule: async () => undefined };
        createMediaStreamSource = () => ({ connect: () => undefined });
        resume = async () => undefined;
        close = close;
      },
    );
    vi.stubGlobal(
      'AudioWorkletNode',
      class {
        port = port;
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hands over everything it heard, the last part included, and lets the microphone go', async () => {
    const recorder = await startRecorder(null, events);
    hears(new Float32Array([0, -1]));
    expect(events.onLevel).toHaveBeenCalledWith(
      expect.any(Number),
      2 / DICTATION_SAMPLE_RATE,
    );
    expect([...(await recorder.finish())]).toEqual([0, -32768, 32767]);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('asks for a chosen microphone without insisting on it', async () => {
    await startRecorder('headset', events);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({ deviceId: { ideal: 'headset' } }),
    });
  });

  it('a discarded recording hears nothing more and lets the microphone go', async () => {
    const recorder = await startRecorder(null, events);
    recorder.discard();
    hears(new Float32Array([1]));
    track.dispatchEvent(new Event('ended'));
    expect(events.onLevel).not.toHaveBeenCalled();
    expect(events.onLost).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledTimes(1);
  });

  it('says once that the microphone went away', async () => {
    await startRecorder(null, events);
    track.dispatchEvent(new Event('ended'));
    track.dispatchEvent(new Event('ended'));
    expect(events.onLost).toHaveBeenCalledTimes(1);
  });

  it('is full at the limit and keeps no sample past it', async () => {
    const limit = DICTATION_MAX_SECONDS * DICTATION_SAMPLE_RATE;
    const recorder = await startRecorder(null, events);
    hears(new Float32Array(limit - 1));
    expect(events.onFull).not.toHaveBeenCalled();
    hears(new Float32Array(3));
    expect(events.onFull).toHaveBeenCalledTimes(1);
    expect(await recorder.finish()).toHaveLength(limit);
  });

  it('lets the microphone go when the sound cannot be read', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('no hardware');
        }
      },
    );
    await expect(startRecorder(null, events)).rejects.toMatchObject({
      failure: 'not-started',
    });
    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});

describe('transcribeRecording', () => {
  const pcm = new Int16Array([1, 2]);
  const settings = {
    ...DEFAULT_VOICE_INPUT,
    language: 'ru' as const,
    words: ['pnpm'],
  };

  beforeEach(() => {
    speech.transcribeSpeech.mockReset();
    speech.getSpeechStatus.mockReset();
    vi.stubGlobal('geniro', { getDaemonHandle: async () => ({}) });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the sound, the language and the words, and gives up when cancelled', async () => {
    speech.transcribeSpeech.mockResolvedValue({
      outcome: 'text',
      text: 'да',
      language: 'ru',
      missed: true,
    });
    const cancelled = new AbortController();
    expect(
      await transcribeRecording(pcm, settings, cancelled.signal, vi.fn()),
    ).toEqual({ text: 'да', missed: true });
    const [body, init] = speech.transcribeSpeech.mock.calls[0]!;
    expect(body).toEqual({
      transcribeSpeechDto: {
        pcm: pcmToBase64(pcm),
        language: 'ru',
        words: ['pnpm'],
      },
    });
    expect(init.signal.aborted).toBe(false);
    cancelled.abort();
    expect(init.signal.aborted).toBe(true);
  });

  it('asks how far it is while it waits, and says nothing for a short wait or after the answer', async () => {
    vi.useFakeTimers();
    try {
      const progress = { step: 'reading', seconds: 48.5 };
      let answer: (value: { text: string; missed: boolean }) => void = () =>
        undefined;
      speech.transcribeSpeech.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      speech.getSpeechStatus
        .mockResolvedValueOnce({ progress: null })
        .mockRejectedValueOnce(new Error('busy'))
        .mockResolvedValue({ progress });
      const onProgress = vi.fn();
      const text = transcribeRecording(
        pcm,
        settings,
        new AbortController().signal,
        onProgress,
      );
      await vi.advanceTimersByTimeAsync(900);
      expect(speech.getSpeechStatus).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_200);
      expect(onProgress).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(onProgress).toHaveBeenCalledExactlyOnceWith(progress);

      answer({ text: 'да', missed: false });
      await text;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(onProgress).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
