import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import type { SpeechModelState } from '../../shared/contracts';
import { SEARCH_MODEL_DIR_NAME } from '../../shared/search-model';
import {
  modelFolderName,
  type ModelManifest,
  READY_FILE,
  type SearchModelDownload,
  SearchModelFailure,
} from '../search-model/search-model-downloader';
import manifest from './speech-model.manifest.json';
import {
  SpeechModelService,
  type SpeechModelServiceDeps,
  UPDATE_MARK,
} from './speech-model.service';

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
  let busyModelDir: string | null | undefined;

  beforeEach(async () => {
    userData = await mkdtemp(join(tmpdir(), 'speech-model-'));
    mode = 'offer';
    states = [];
    pushed = [];
    busyModelDir = null;
    download = () => {
      writeModel();
      return Promise.resolve();
    };
  });

  afterEach(async () => {
    await rm(userData, { recursive: true, force: true });
  });

  const modelsDir = (): string => join(userData, 'speech-models');
  const PINNED = modelFolderName(SMALL);
  function writeModel(
    { id, revision }: Pick<ModelManifest, 'id' | 'revision'> = SMALL,
    name = PINNED,
  ): void {
    const dir = join(modelsDir(), name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.gguf'), 'abc');
    writeFileSync(
      join(dir, READY_FILE),
      JSON.stringify({ id, revision, files: ['a.gguf'] }),
    );
  }
  function depsOf(
    dir: () => string | null = () => null,
  ): SpeechModelServiceDeps {
    return {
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
        pushed.push({ mode, dir: dir() });
        return Promise.resolve(true);
      },
      busyModelDir: () => Promise.resolve(busyModelDir),
      broadcast: (state) => states.push(state),
      log: vi.fn(),
      pollMs: 5,
    };
  }
  function build(): SpeechModelService {
    const service: SpeechModelService = new SpeechModelService(
      depsOf(() => service.modelDir()),
    );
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
    await service.settled();

    expect(service.getState().phase).toBe('ready');
    expect(pushed.at(-1)).toEqual({
      mode: 'on',
      dir: join(modelsDir(), PINNED),
    });
  });

  it('goes on at the next launch with a download the app was quit under', async () => {
    mode = 'on';
    const service = build();

    await service.start();
    await service.settled();

    expect(service.getState().phase).toBe('ready');
  });

  it('a failed download says why, offers again, and a second press works', async () => {
    const service = build();
    download = () =>
      Promise.reject(new SearchModelFailure('disk-full', 'full'));
    await service.download();
    await service.settled();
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
    await service.settled();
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
    expect(existsSync(join(modelsDir(), PINNED))).toBe(true);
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

  describe.each([
    ['a new revision', { id: SMALL.id, revision: 'older00' }],
    ['a new model', { id: 'older-model', revision: SMALL.revision }],
  ])('when this build pins %s', (_what, older) => {
    const OLD = 'older-folder';
    const oldDir = (): string => join(modelsDir(), OLD);
    let asked: Mock<() => void>;

    beforeEach(() => {
      writeModel(older, OLD);
      mode = 'on';
      asked = vi.fn();
      download = () => {
        asked();
        writeModel();
        return Promise.resolve();
      };
    });

    const hanging = (): void => {
      download = ({ signal, onProgress }) => {
        asked();
        const dir = join(modelsDir(), PINNED);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'a.gguf.part'), 'a');
        onProgress({ phase: 'downloading', receivedBytes: 1, totalBytes: 3 });
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        });
      };
    };

    it('goes on with the old one and downloads nothing without a press', async () => {
      const service = build();
      await service.start();
      await service.settled();

      expect(asked).not.toHaveBeenCalled();
      expect(service.modelDir()).toBe(oldDir());
      expect(service.getState()).toMatchObject({
        phase: 'ready',
        update: { phase: 'available', reason: null },
      });
    });

    it('says nothing while voice input is off', async () => {
      mode = 'off';
      const service = build();
      await service.start();
      expect(service.getState().update).toBeNull();
      await service.update();
      expect(asked).not.toHaveBeenCalled();

      await service.setEnabled(true);
      expect(service.getState().update?.phase).toBe('available');
      await service.setEnabled(false);
      expect(service.getState().update).toBeNull();
    });

    it('moves to the new one on a press and then removes the old one', async () => {
      const service = build();
      await service.start();
      await service.update();
      expect(service.getState().phase).toBe('ready');
      expect(service.modelDir()).toBe(oldDir());
      await service.settled();

      expect(service.getState()).toMatchObject({
        phase: 'ready',
        update: null,
      });
      expect(pushed.at(-1)?.dir).toBe(join(modelsDir(), PINNED));
      expect(readdirSync(modelsDir())).toEqual([PINNED]);
      expect(states.every(({ phase }) => phase !== 'absent')).toBe(true);
    });

    it('keeps the old folder while a recording is read with it, or the daemon does not say', async () => {
      const service = build();
      await service.start();
      busyModelDir = oldDir();
      await service.update();
      await vi.waitFor(() =>
        expect(service.modelDir()).toBe(join(modelsDir(), PINNED)),
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });
      expect(existsSync(oldDir())).toBe(true);
      busyModelDir = undefined;
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });
      expect(existsSync(oldDir())).toBe(true);

      busyModelDir = null;
      await service.settled();
      expect(existsSync(oldDir())).toBe(false);
    });

    it('a failed update says why, keeps the old one, and is not tried again by itself', async () => {
      download = () =>
        Promise.reject(new SearchModelFailure('disk-full', 'full'));
      const service = build();
      await service.start();
      await service.update();
      await service.settled();

      expect(service.getState()).toMatchObject({
        phase: 'ready',
        update: { phase: 'failed', reason: 'disk-full' },
      });
      expect(service.modelDir()).toBe(oldDir());
      expect(mode).toBe('on');

      download = () => {
        asked();
        return Promise.resolve();
      };
      const next = build();
      await next.start();
      expect(asked).not.toHaveBeenCalled();
      expect(next.getState().update?.phase).toBe('available');
    });

    it('a damaged update counts only the installed model, and keeps the part that is whole for the next try', async () => {
      download = () => {
        const dir = join(modelsDir(), PINNED);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'a.gguf'), 'abcdefghij');
        return Promise.reject(new SearchModelFailure('checksum', 'damaged'));
      };
      const service = build();
      await service.start();
      const { modelBytes } = service.getState();
      expect(modelBytes).toBeGreaterThan(0);
      await service.update();
      await service.settled();

      expect(service.getState()).toMatchObject({
        phase: 'ready',
        modelBytes,
        leftoverBytes: 10,
        update: { phase: 'failed', reason: 'checksum' },
      });
      expect(service.modelDir()).toBe(oldDir());
      expect(existsSync(join(modelsDir(), PINNED, 'a.gguf'))).toBe(true);

      download = () => {
        writeModel();
        return Promise.resolve();
      };
      await service.update();
      await service.settled();
      expect(service.getState()).toMatchObject({
        leftoverBytes: 0,
        update: null,
      });
    });

    it('Cancel throws away what arrived and offers the update again', async () => {
      hanging();
      const service = build();
      await service.start();
      await service.update();
      await service.cancel();

      expect(service.getState().update?.phase).toBe('available');
      expect(service.modelDir()).toBe(oldDir());
      expect(mode).toBe('on');
      expect(readdirSync(modelsDir())).toEqual([OLD]);
    });

    it('Cancel pressed as the new one takes over leaves a model to dictate with', async () => {
      let pressed: Promise<unknown> | null = null;
      const service: SpeechModelService = new SpeechModelService({
        ...depsOf(),
        broadcast: ({ update }) => {
          if (update === null) {
            pressed ??= service.cancel();
          }
        },
      });
      await service.start();
      await service.update();
      await service.settled();
      await pressed;
      await service.settled();

      expect(pressed).not.toBeNull();
      expect(service.modelDir()).toBe(join(modelsDir(), PINNED));
      expect(readdirSync(modelsDir())).toEqual([PINNED]);
    });

    it('goes on at the next launch with an update the app was quit under, and only with that one', async () => {
      hanging();
      const quit = build();
      await quit.start();
      await quit.update();

      const other = new SpeechModelService({
        ...depsOf(),
        manifest: { ...SMALL, revision: 'another' },
      });
      asked.mockClear();
      await other.start();
      expect(asked).not.toHaveBeenCalled();

      download = () => {
        asked();
        writeModel();
        return Promise.resolve();
      };
      const next = build();
      await next.start();
      await next.settled();
      expect(asked).toHaveBeenCalledTimes(1);
      expect(readdirSync(modelsDir())).toEqual([PINNED]);
    });

    it('removes the old one at the next launch when the app was quit before that', async () => {
      writeModel();
      writeFileSync(join(modelsDir(), UPDATE_MARK), PINNED);
      const service = build();
      await service.start();
      expect(service.getState().update).toBeNull();
      await service.settled();
      expect(readdirSync(modelsDir())).toEqual([PINNED]);
      expect(asked).not.toHaveBeenCalled();
    });

    it('switched off mid-update keeps the old one and what arrived', async () => {
      hanging();
      const service = build();
      await service.start();
      await service.update();
      await service.setEnabled(false);
      expect(readdirSync(modelsDir()).sort()).toEqual([OLD, PINNED].sort());

      await service.setEnabled(true);
      expect(service.getState().update?.phase).toBe('available');
    });

    it('Delete removes both', async () => {
      hanging();
      const service = build();
      await service.start();
      await service.update();
      await service.deleteModel();
      expect(existsSync(modelsDir())).toBe(false);
      expect(service.getState()).toMatchObject({
        phase: 'absent',
        modelBytes: 0,
        update: null,
      });
    });
  });
});
