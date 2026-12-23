import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SpeechModelState } from '../../shared/contracts';
import { SEARCH_MODEL_DIR_NAME } from '../../shared/search-model';
import {
  type ModelManifest,
  READY_FILE,
  type SearchModelDownload,
  SearchModelFailure,
} from '../search-model/search-model-downloader';
import manifest from './speech-model.manifest.json';
import { SpeechModelService } from './speech-model.service';

const SMALL: ModelManifest = {
  ...manifest,
  files: [{ name: 'a.gguf', source: 'a.gguf', bytes: 3, sha256: 'x' }],
};

describe('SpeechModelService', () => {
  let userData: string;
  let mode: 'offer' | 'on' | 'off';
  let states: SpeechModelState[];
  let pushed: { mode: string; dir: string | null }[];
  let download: (input: SearchModelDownload) => Promise<void>;

  beforeEach(async () => {
    userData = await mkdtemp(join(tmpdir(), 'speech-model-'));
    mode = 'offer';
    states = [];
    pushed = [];
    download = () => {
      writeModel();
      return Promise.resolve();
    };
  });

  afterEach(async () => {
    await rm(userData, { recursive: true, force: true });
  });

  const modelsDir = (): string => join(userData, 'speech-models');
  function writeModel(): void {
    const dir = join(modelsDir(), 'model');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.gguf'), 'abc');
    writeFileSync(
      join(dir, READY_FILE),
      JSON.stringify({
        id: SMALL.id,
        revision: SMALL.revision,
        files: ['a.gguf'],
      }),
    );
  }
  function build(): SpeechModelService {
    const service: SpeechModelService = new SpeechModelService({
      manifest: SMALL,
      modelsDir,
      readMode: () => mode,
      writeMode: (next) => {
        mode = next;
      },
      download: async (_manifest, input) => {
        await download(input);
        return modelsDir();
      },
      pushConfig: () => {
        pushed.push({ mode, dir: service.modelDir() });
        return Promise.resolve(true);
      },
      broadcast: (state) => states.push(state),
      log: vi.fn(),
    });
    return service;
  }

  it('downloads nothing by itself: a launch on a fresh profile only offers', async () => {
    const asked = vi.fn();
    download = () => {
      asked();
      return Promise.resolve();
    };
    const service = build();

    await service.start();
    await service.setEnabled(false);
    await service.setEnabled(true);

    expect(asked).not.toHaveBeenCalled();
    expect(mode).toBe('offer');
  });

  it('hands the daemon the model once the pressed download is whole', async () => {
    const service = build();
    await service.start();

    await service.download();
    await service.waitForRun();

    expect(service.getState().phase).toBe('ready');
    expect(pushed.at(-1)).toEqual({
      mode: 'on',
      dir: join(modelsDir(), 'model'),
    });
  });

  it('goes on at the next launch with a download the app was quit under', async () => {
    mode = 'on';
    const service = build();

    await service.start();
    await service.waitForRun();

    expect(service.getState().phase).toBe('ready');
  });

  it('a failed download says why, offers again, and a second press works', async () => {
    const service = build();
    download = () =>
      Promise.reject(new SearchModelFailure('disk-full', 'full'));
    await service.download();
    await service.waitForRun();
    expect(service.getState()).toMatchObject({
      phase: 'failed',
      reason: 'disk-full',
    });
    expect(mode).toBe('offer');

    download = () => {
      writeModel();
      return Promise.resolve();
    };
    await service.download();
    await service.waitForRun();
    expect(service.getState().phase).toBe('ready');
    expect(mode).toBe('on');
  });

  it('Cancel stops the download and offers again', async () => {
    download = ({ signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const service = build();
    await service.download();

    await service.cancel();

    expect(service.getState().phase).toBe('absent');
    expect(mode).toBe('offer');
  });

  it('switched off keeps the model, and on again needs no download', async () => {
    writeModel();
    mode = 'on';
    const service = build();
    await service.start();

    await service.setEnabled(false);
    expect(pushed.at(-1)?.mode).toBe('off');
    expect(existsSync(join(modelsDir(), 'model'))).toBe(true);
    await service.setEnabled(true);
    expect(mode).toBe('on');
  });

  it("deletes its own folder and leaves the search model's alone", async () => {
    writeModel();
    const search = join(userData, SEARCH_MODEL_DIR_NAME, 'embedding');
    mkdirSync(search, { recursive: true });
    mode = 'on';
    const service = build();
    await service.start();

    await service.deleteModel();

    expect(existsSync(modelsDir())).toBe(false);
    expect(existsSync(search)).toBe(true);
    expect(mode).toBe('offer');
    expect(pushed.at(-1)).toEqual({ mode: 'offer', dir: null });
  });
});
