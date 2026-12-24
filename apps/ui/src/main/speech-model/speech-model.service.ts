import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  SpeechModelState,
  SpeechModelUpdate,
  VoiceInputSettings,
} from '../../shared/contracts';
import {
  dirBytes,
  DISCARD_PARTIALS,
  failureReasonOf,
  type ModelFolder,
  modelFolderName,
  type ModelManifest,
  PAUSE_DOWNLOAD,
  readyFolders,
  type SearchModelDownload,
  totalBytesOf,
} from '../search-model/search-model-downloader';

/** Names the model whose update the user pressed, so that a quit under it goes on at the next launch, and no other does. */
export const UPDATE_MARK = 'update-pressed';

const OLD_MODEL_POLL_MS = 1_000;

export interface SpeechModelServiceDeps {
  manifest: ModelManifest;
  /** `<userData>/speech-models`, read when used: the service is built before the app's paths are set. */
  modelsDir: () => string;
  readMode: () => VoiceInputSettings['mode'];
  writeMode: (mode: VoiceInputSettings['mode']) => void;
  download: (
    manifest: ModelManifest,
    input: SearchModelDownload,
  ) => Promise<string>;
  /** Hands the daemon the switch and the model's folder. True once it holds them. */
  pushConfig: () => Promise<boolean>;
  /** The folder a recording is being turned into text with, null when there is none; undefined when the daemon did not say. */
  busyModelDir: () => Promise<string | null | undefined>;
  broadcast: (state: SpeechModelState) => void;
  log: (
    level: 'info' | 'warn' | 'error',
    message: string,
    context: Record<string, string>,
  ) => void;
  /** How often to ask whether the old model is free. */
  pollMs?: number;
}

type RunKind = 'install' | 'update';

interface Run {
  kind: RunKind;
  controller: AbortController;
  done: Promise<void>;
  /** The model is whole and taking over: there is nothing left to stop. */
  arrived: boolean;
}

/**
 * The one place that decides what voice input is doing: the model on disk, its
 * download, and the settings' `mode`, which follows both. Bytes move only
 * after the user's press; a download the app was quit under goes on at the next
 * launch, because the press left the mode at `on`, or its mark on disk.
 *
 * A model on disk that this build does not pin goes on serving, whatever its id
 * or revision, until the pinned one is whole beside it.
 */
export class SpeechModelService {
  private state: SpeechModelState;
  private folder: ModelFolder | null = null;
  private run: Run | null = null;
  private clearing: Promise<void> | null = null;

  constructor(private readonly deps: SpeechModelServiceDeps) {
    this.state = {
      phase: 'absent',
      receivedBytes: 0,
      totalBytes: totalBytesOf(deps.manifest),
      reason: null,
      modelBytes: 0,
      leftoverBytes: 0,
      update: null,
    };
  }

  getState(): SpeechModelState {
    return this.state;
  }

  /** The folder the daemon loads from; null while there is no whole model. */
  modelDir(): string | null {
    return this.folder?.dir ?? null;
  }

  /** Reads the folders on disk, and goes on with a download the app was quit under. */
  async start(): Promise<void> {
    await this.read();
    if (this.deps.readMode() === 'on') {
      if (this.folder === null) {
        this.startRun('install');
      } else if (this.state.update !== null && (await this.updatePressed())) {
        this.startRun('update');
      }
    }
    await this.deps.pushConfig();
    this.clearOthers();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    if (!enabled) {
      this.deps.writeMode('off');
      await this.stopRun(PAUSE_DOWNLOAD);
    } else if (this.deps.readMode() === 'off') {
      this.deps.writeMode(this.folder === null ? 'offer' : 'on');
    }
    this.set({ update: this.offeredUpdate() });
    await this.deps.pushConfig();
  }

  /** The user said yes to the offer: with a model here already, that only turns dictation on. */
  async download(): Promise<SpeechModelState> {
    if (this.run === null) {
      this.deps.writeMode('on');
      if (this.folder === null) {
        this.startRun('install');
      } else {
        this.set({ update: this.offeredUpdate() });
        await this.deps.pushConfig();
      }
    }
    return this.state;
  }

  /** Downloads the pinned model while the one on disk goes on serving. */
  async update(): Promise<SpeechModelState> {
    if (this.run === null && this.offeredUpdate() !== null) {
      await writeFile(
        join(this.deps.modelsDir(), UPDATE_MARK),
        modelFolderName(this.deps.manifest),
      );
      this.startRun('update');
    }
    return this.state;
  }

  async cancel(): Promise<SpeechModelState> {
    if (this.run !== null) {
      const { kind } = this.run;
      await this.stopRun(DISCARD_PARTIALS);
      if (kind === 'install') {
        this.offerAgain();
      }
      await this.measure();
    }
    return this.state;
  }

  async deleteModel(): Promise<SpeechModelState> {
    await this.stopRun(DISCARD_PARTIALS);
    this.folder = null;
    this.offerAgain();
    await this.deps.pushConfig();
    await rm(this.deps.modelsDir(), { recursive: true, force: true });
    this.set({
      phase: 'absent',
      receivedBytes: 0,
      reason: null,
      modelBytes: 0,
      leftoverBytes: 0,
      update: null,
    });
    return this.state;
  }

  /** Resolves once no download is running and no old model waits to be removed. */
  async settled(): Promise<void> {
    await this.run?.done;
    await this.clearing;
  }

  private offerAgain(): void {
    if (this.deps.readMode() === 'on') {
      this.deps.writeMode('offer');
    }
  }

  private isPinned(folder: ModelFolder): boolean {
    const { id, revision } = this.deps.manifest;
    return folder.id === id && folder.revision === revision;
  }

  private offeredUpdate(): SpeechModelUpdate | null {
    return this.folder === null ||
      this.isPinned(this.folder) ||
      this.deps.readMode() === 'off'
      ? null
      : { phase: 'available', receivedBytes: 0, reason: null };
  }

  private async read(): Promise<void> {
    const ready = await readyFolders(this.deps.modelsDir());
    this.folder =
      ready.find((folder) => this.isPinned(folder)) ?? ready[0] ?? null;
    this.set({
      phase: this.folder === null ? 'absent' : 'ready',
      receivedBytes: 0,
      reason: null,
      update: this.offeredUpdate(),
    });
    await this.measure();
  }

  private async measure(): Promise<void> {
    const { folder } = this;
    if (folder === null) {
      this.set({ modelBytes: 0, leftoverBytes: 0 });
      return;
    }
    const modelBytes = await dirBytes(folder.dir);
    this.set({
      modelBytes,
      leftoverBytes: (await dirBytes(this.deps.modelsDir())) - modelBytes,
    });
  }

  private startRun(kind: RunKind): void {
    const controller = new AbortController();
    const done = this.runDownload(kind, controller.signal).finally(() => {
      if (this.run?.done === done) {
        this.run = null;
      }
    });
    this.run = { kind, controller, done, arrived: false };
  }

  private async stopRun(reason: string): Promise<void> {
    if (this.run === null) {
      return;
    }
    const { kind, controller, done, arrived } = this.run;
    if (arrived) {
      await done;
      return;
    }
    controller.abort(reason);
    await done;
    if (reason === DISCARD_PARTIALS) {
      await rm(
        join(this.deps.modelsDir(), modelFolderName(this.deps.manifest)),
        { recursive: true, force: true },
      );
    }
    if (kind === 'install') {
      this.set({ phase: 'absent', receivedBytes: 0, reason: null });
      return;
    }
    await this.forgetPress();
    this.set({ update: this.offeredUpdate() });
  }

  private async runDownload(kind: RunKind, signal: AbortSignal): Promise<void> {
    let lastPercent = -1;
    this.show(kind, 'downloading', 0);
    try {
      await this.deps.download(this.deps.manifest, {
        signal,
        onProgress: ({ phase, receivedBytes, totalBytes }) => {
          const percent = Math.floor((receivedBytes * 100) / totalBytes);
          if (phase === 'checking' || percent !== lastPercent) {
            lastPercent = percent;
            this.show(kind, phase, receivedBytes);
          }
        },
      });
    } catch (err) {
      if (signal.aborted) {
        return;
      }
      const reason = failureReasonOf(err);
      this.deps.log(
        'warn',
        `the speech model ${kind} failed: ${err instanceof Error ? err.message : String(err)}`,
        { kind: 'speech-model-failed', reason },
      );
      if (kind === 'install') {
        this.offerAgain();
      } else {
        await this.forgetPress();
      }
      this.show(kind, 'failed', 0, reason);
      await this.measure();
      return;
    }
    if (signal.aborted) {
      return;
    }
    if (this.run !== null) {
      this.run.arrived = true;
    }
    await this.read();
    await this.deps.pushConfig();
    this.clearOthers();
  }

  private show(
    kind: RunKind,
    phase: 'downloading' | 'checking' | 'failed',
    receivedBytes: number,
    reason: SpeechModelUpdate['reason'] = null,
  ): void {
    const progress = { phase, receivedBytes, reason };
    this.set(kind === 'install' ? progress : { update: progress });
  }

  private async updatePressed(): Promise<boolean> {
    try {
      const pressed = await readFile(
        join(this.deps.modelsDir(), UPDATE_MARK),
        'utf8',
      );
      return pressed === modelFolderName(this.deps.manifest);
    } catch {
      return false;
    }
  }

  private forgetPress(): Promise<void> {
    return rm(join(this.deps.modelsDir(), UPDATE_MARK), { force: true });
  }

  /** Once the pinned model serves, everything else in the folder goes: the model before it, and what an unfinished download left. */
  private clearOthers(): void {
    if (this.clearing !== null) {
      return;
    }
    const clearing = this.clear()
      .catch((err: unknown) =>
        this.deps.log(
          'error',
          `the old speech model could not be removed: ${err instanceof Error ? err.message : String(err)}`,
          { kind: 'speech-model-old' },
        ),
      )
      .finally(() => {
        this.clearing = null;
      });
    this.clearing = clearing;
  }

  private async clear(): Promise<void> {
    const pinned = modelFolderName(this.deps.manifest);
    for (;;) {
      const { folder } = this;
      if (folder === null || !this.isPinned(folder)) {
        return;
      }
      const others = (await readdir(this.deps.modelsDir())).filter(
        (name) => name !== pinned,
      );
      if (others.length === 0) {
        return;
      }
      if ((await this.deps.pushConfig()) && (await this.oldModelIsFree())) {
        for (const name of others) {
          await rm(join(this.deps.modelsDir(), name), {
            recursive: true,
            force: true,
          });
        }
        await this.measure();
        return;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, this.deps.pollMs ?? OLD_MODEL_POLL_MS).unref();
      });
    }
  }

  private async oldModelIsFree(): Promise<boolean> {
    const busy = await this.deps.busyModelDir().catch(() => undefined);
    return busy === null || busy === this.folder?.dir;
  }

  private set(patch: Partial<SpeechModelState>): void {
    const next = { ...this.state, ...patch };
    if (JSON.stringify(next) !== JSON.stringify(this.state)) {
      this.state = next;
      this.deps.broadcast(next);
    }
  }
}
