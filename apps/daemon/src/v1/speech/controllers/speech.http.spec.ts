import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { HttpServerModule, setupMiddlewares } from '@packages/http-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpBootstrapModule } from '../../../__tests__/http-bootstrap.module';
import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import { MAX_REQUEST_BODY_BYTES } from '../../agents/chat.types';
import {
  SPEECH_WORKER_LAUNCH,
  SpeechProcessService,
} from '../services/speech-process.service';
import { SpeechModule } from '../speech.module';
import { SPEECH_MAX_PCM_BYTES } from '../speech.types';

const FAKE_WORKER = join(__dirname, '..', '__tests__', 'fake-speech-worker.js');
const MODEL_DIR = '/models/whisper';
const ONE_SECOND = Buffer.alloc(32_000, 1);

@Module({
  imports: [HttpBootstrapModule, HttpServerModule.forRoot({}), SpeechModule],
})
class SpeechHttpModule {}

describe('/v1/speech', () => {
  let app: NestFastifyApplication;

  beforeEach(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      {
        module: SpeechHttpModule,
        global: true,
        providers: [
          {
            provide: SPEECH_WORKER_LAUNCH,
            useValue: { command: process.execPath, args: [FAKE_WORKER] },
          },
        ],
        exports: [SPEECH_WORKER_LAUNCH],
      },
      new FastifyAdapter({ bodyLimit: MAX_REQUEST_BODY_BYTES }),
      { logger: false, abortOnError: false },
    );
    setupMiddlewares(app, {});
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  const configure = (config: { enabled: boolean; modelDir: string | null }) =>
    app.inject({ method: 'PUT', url: '/v1/speech/config', payload: config });
  const ready = () => configure({ enabled: true, modelDir: MODEL_DIR });
  const transcribe = (
    words: string[],
    { pcm = ONE_SECOND, language = 'auto' } = {},
  ) =>
    app.inject({
      method: 'POST',
      url: '/v1/speech/transcriptions',
      payload: { pcm: pcm.toString('base64'), language, words },
    });

  const progress = async () =>
    (await app.inject({ url: '/v1/speech/status' })).json<{
      progress: unknown;
    }>().progress;
  /** Once a `wait` recording is in the child's hands, which it says by its progress. */
  const held = () =>
    vi.waitFor(async () => {
      expect(await progress()).toEqual({ step: 'checking', seconds: 0.75 });
    });
  /**
   * Tells the child holding a `wait` recording its next step. It answers a
   * `step-back` after the progress, so the service has read that by then, and a
   * `release` before the recording, on which the service may stop it.
   */
  const tell = (op: 'step-back' | 'release') =>
    app.get(SpeechProcessService).request({ op } as never, 60_000);

  it('turns a recording into text with the model main pushed, the chosen language and the words', async () => {
    await ready();

    const answer = await transcribe(['pnpm', ' full-check '], {
      language: 'ru',
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toMatchObject({ outcome: 'text', language: 'ru' });
    expect(JSON.parse(answer.json<{ text: string }>().text)).toEqual({
      bytes: ONE_SECOND.byteLength,
      language: 'ru',
      words: ['pnpm', 'full-check'],
      modelDir: MODEL_DIR,
    });
  });

  it('answers no-speech when nothing was said', async () => {
    await ready();

    expect((await transcribe(['silence'])).json()).toEqual({
      outcome: 'no-speech',
      text: '',
      language: null,
      missed: false,
    });
  });

  it.each([
    ['off', { enabled: false, modelDir: MODEL_DIR }],
    ['no-model', { enabled: true, modelDir: null }],
  ])('refuses a recording while the state is %s', async (state, config) => {
    await configure(config);

    const status = await app.inject({ url: '/v1/speech/status' });
    expect(status.json()).toMatchObject({ state });
    const answer = await transcribe([]);
    expect(answer.statusCode).toBe(409);
    expect(answer.json()).toMatchObject({ code: 'SPEECH_NOT_READY' });
  });

  it('takes a recording as long as the limit and refuses a longer one', async () => {
    await ready();

    const longest = await transcribe([], {
      pcm: Buffer.alloc(SPEECH_MAX_PCM_BYTES),
    });
    expect(longest.statusCode).toBe(200);
    const longer = await transcribe([], {
      pcm: Buffer.alloc(SPEECH_MAX_PCM_BYTES + 2),
    });
    expect(longer.statusCode).toBe(413);
    expect(longer.json()).toMatchObject({ code: 'SPEECH_TOO_LONG' });
  });

  it('answers SPEECH_FAILED when the child crashes, and works again once main pushes the config', async () => {
    await ready();

    const crashed = await transcribe(['crash']);
    expect(crashed.statusCode).toBe(503);
    expect(crashed.json()).toMatchObject({ code: 'SPEECH_FAILED' });
    await ready();
    expect((await transcribe(['again'])).statusCode).toBe(200);
  });

  it('finishes a recording with the model it began with when another takes over', async () => {
    await ready();
    const stopped = vi.spyOn(app.get(SpeechProcessService), 'stop');
    const busy = async () =>
      (await app.inject({ url: '/v1/speech/status' })).json<{
        busyModelDir: string | null;
      }>().busyModelDir;

    const first = transcribe(['wait']);
    await held();
    stopped.mockClear();
    await configure({ enabled: true, modelDir: '/models/new' });
    await app.inject({ method: 'POST', url: '/v1/speech/prepare' });
    expect(await busy()).toBe(MODEL_DIR);
    expect(stopped).not.toHaveBeenCalled();

    await tell('release');
    const answer = (await first).json<{ text: string }>();
    expect(JSON.parse(answer.text)).toMatchObject({ modelDir: MODEL_DIR });
    expect(await busy()).toBeNull();
    expect(stopped).toHaveBeenCalledTimes(1);
    const next = (await transcribe([])).json<{ text: string }>();
    expect(JSON.parse(next.text)).toMatchObject({ modelDir: '/models/new' });
  });

  it('says how far the recording in hand is, never going back, and nothing once it is done', async () => {
    await ready();

    expect(await progress()).toBeNull();
    const answer = transcribe(['wait']);
    await held();
    await tell('step-back');
    expect(await progress()).toEqual({ step: 'checking', seconds: 0.75 });
    await tell('release');
    expect((await answer).statusCode).toBe(200);
    expect(await progress()).toBeNull();
  });

  const partial = (word: string) =>
    app.inject({
      method: 'POST',
      url: '/v1/speech/partials',
      payload: {
        pcm: ONE_SECOND.toString('base64'),
        language: 'auto',
        words: [word],
      },
    });

  it('hears a recording that goes on, and lets the finished one take its place', async () => {
    await ready();
    expect((await partial('one')).json()).toEqual({
      settled: 'one',
      settledSamples: 8,
      spokenSamples: 16_000,
      tail: '',
      missed: true,
    });

    const asked = vi.spyOn(app.get(SpeechProcessService), 'request');
    const slow = partial('slow');
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalled();
    });
    expect((await partial('two')).json()).toMatchObject({
      code: 'SPEECH_BUSY',
    });
    expect((await transcribe(['last'])).statusCode).toBe(200);
    expect((await slow).json()).toMatchObject({ code: 'SPEECH_CANCELLED' });
  });

  it('hears a finished recording with the new model when the old child leaves a cancel unanswered', async () => {
    await ready();
    const asked = vi.spyOn(app.get(SpeechProcessService), 'request');
    const deaf = partial('deaf');
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalled();
    });
    await configure({ enabled: true, modelDir: '/models/new' });

    const last = transcribe(['wait']);
    const cancelled = await vi.waitFor(() => {
      const at = asked.mock.calls.findIndex(([{ op }]) => op === 'cancel');
      expect(at).toBeGreaterThan(-1);
      return at;
    });
    await expect(asked.mock.results[cancelled]!.value).rejects.toThrow(
      'exited with code 0',
    );
    expect(app.get(SpeechProcessService).alive).toBe(true);
    await held();
    await tell('release');

    const answer = (await last).json<{ text: string }>();
    expect(JSON.parse(answer.text)).toMatchObject({ modelDir: '/models/new' });
    expect((await deaf).json()).toMatchObject({ code: 'SPEECH_CANCELLED' });
  });

  it('runs one recording at a time; a client that goes away frees the next at once', async () => {
    await ready();
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    const asked = vi.spyOn(app.get(SpeechProcessService), 'request');
    const leaving = new AbortController();
    const slow = fetch(`http://127.0.0.1:${port}/v1/speech/transcriptions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pcm: ONE_SECOND.toString('base64'),
        language: 'auto',
        words: ['slow'],
      }),
      signal: leaving.signal,
    });
    const left = expect(slow).rejects.toThrow();

    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalledWith(
        expect.objectContaining({ op: 'transcribe' }),
        expect.any(Number),
        expect.any(Function),
      );
    });
    expect((await transcribe([])).json()).toMatchObject({
      code: 'SPEECH_BUSY',
    });
    leaving.abort();
    await left;

    await vi.waitFor(async () => {
      expect((await transcribe([])).statusCode).toBe(200);
    });
  });

  it.each([
    ['PUT', '/v1/speech/config'],
    ['GET', '/v1/speech/status'],
    ['POST', '/v1/speech/prepare'],
    ['POST', '/v1/speech/transcriptions'],
    ['POST', '/v1/speech/partials'],
  ] as const)('refuses %s %s from a paired device', async (method, url) => {
    const answer = await app.inject({
      method,
      url,
      headers: { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE },
      ...(method === 'GET' ? {} : { payload: {} }),
    });

    expect(answer.statusCode).toBe(403);
    expect(answer.json()).toMatchObject({ code: 'DESKTOP_ONLY' });
  });

  it('writes neither the sound nor a word of it to the log', async () => {
    const written: string[] = [];
    const spies = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation((...parts) => {
        written.push(parts.map((part) => JSON.stringify(part)).join(' '));
      }),
    );
    const secret = 'Константинополь';
    try {
      await ready();
      await transcribe([secret]);
      await transcribe(['fail', secret]);
      await transcribe([secret, 'x'.repeat(80)]);
      await transcribe([secret], { pcm: Buffer.alloc(3, 1) });
      await app.inject({
        method: 'POST',
        url: '/v1/speech/partials',
        payload: {
          pcm: ONE_SECOND.toString('base64'),
          language: 'auto',
          words: [secret],
        },
      });
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }

    const log = written.join('\n');
    expect(log).toContain('1.0 s, 32000 bytes, 1 words given');
    expect(log).not.toContain(secret);
    expect(log).not.toContain('xxxx');
    expect(log).not.toContain(ONE_SECOND.toString('base64').slice(0, 40));
  });
});
