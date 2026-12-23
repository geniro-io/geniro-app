import { describe, expect, it } from 'vitest';

import { levelOf, recorderFailureOf, toPcm16 } from './recorder';
import { pcmToBase64, transcribeWaitMs } from './transcribe';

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
