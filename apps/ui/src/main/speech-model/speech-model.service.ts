import { rm } from 'node:fs/promises';

import type {
  SpeechModelState,
  VoiceInputSettings,
} from '../../shared/contracts';
import {
  dirBytes,
  DISCARD_PARTIALS,
  failureReasonOf,
  type ModelFolder,
  type ModelManifest,
  PAUSE_DOWNLOAD,
  readyFolders,
  type SearchModelDownload,
  totalBytesOf,
} from '../search-model/search-model-downloader';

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
  /** Hands the daemon the switch and the model's folder. */
  pushConfig: () => Promise<boolean>;
  broadcast: (state: SpeechModelState) => void;
  log: (
    level: 'info' | 'warn' | 'error',
    message: string,
    context: Record<string, string>,
  ) => void;
}

/**
 * The one place that decides what voice input is doing: the model on disk, its
 * download, and the settings' `mode`, which follows both. Bytes move only
 * after the user's press; a download the app was quit under goes on at the next
 * launch, because the press left the mode at `on`.
 */
export class SpeechModelService {
  private state: SpeechModelState;
  private folder: ModelFolder | null = null;
  private run: { controller: AbortController; done: Promise<void> } | null =
    null;

  constructor(private readonly deps: SpeechModelServiceDeps) {
    this.state = {
      phase: 'absent',
      receivedBytes: 0,
      totalBytes: totalBytesOf(deps.manifest),
      reason: null,
      modelBytes: 0,
    };
  }

  getState(): SpeechModelState {
    return this.state;
  }

  /** The folder the daemon loads from; null while there is no whole model. */
  modelDir(): string | null {
    return this.folder?.dir ?? null;
  }

  /** Reads the folder on disk, and goes on with a download the app was quit under. */
  async start(): Promise<void> {
    await this.read();
    if (this.folder === null && this.deps.readMode() === 'on') {
      this.startRun();
    }
    await this.deps.pushConfig();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    if (!enabled) {
      this.deps.writeMode('off');
      await this.stopRun(PAUSE_DOWNLOAD);
    } else if (this.deps.readMode() === 'off') {
      this.deps.writeMode(this.folder === null ? 'offer' : 'on');
    }
    await this.deps.pushConfig();
  }

  /** The user said yes to the offer: with the model here already, that only turns dictation on. */
  async download(): Promise<SpeechModelState> {
    if (this.run === null) {
      this.deps.writeMode('on');
      if (this.folder === null) {
        this.startRun();
      } else {
        await this.deps.pushConfig();
      }
    }
    return this.state;
  }

  async cancel(): Promise<SpeechModelState> {
    if (this.run !== null) {
      await this.stopRun(DISCARD_PARTIALS);
      this.offerAgain();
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
    });
    return this.state;
  }

  /** Resolves once no download is running. */
  async waitForRun(): Promise<void> {
    await this.run?.done;
  }

  private offerAgain(): void {
    if (this.deps.readMode() === 'on') {
      this.deps.writeMode('offer');
    }
  }

  private async read(): Promise<void> {
    const { manifest } = this.deps;
    const ready = await readyFolders(this.deps.modelsDir(), manifest.id);
    this.folder =
      ready.find((folder) => folder.revision === manifest.revision) ??
      ready[0] ??
      null;
    this.set({
      phase: this.folder === null ? 'absent' : 'ready',
      receivedBytes: 0,
      reason: null,
      modelBytes: this.folder === null ? 0 : await dirBytes(this.folder.dir),
    });
  }

  private startRun(): void {
    const controller = new AbortController();
    const done = this.runDownload(controller.signal).finally(() => {
      if (this.run?.done === done) {
        this.run = null;
      }
    });
    this.run = { controller, done };
  }

  private async stopRun(reason: string): Promise<void> {
    if (this.run === null) {
      return;
    }
    this.run.controller.abort(reason);
    await this.waitForRun();
    this.set({ phase: 'absent', receivedBytes: 0, reason: null });
  }

  private async runDownload(signal: AbortSignal): Promise<void> {
    let lastPercent = -1;
    this.set({ phase: 'downloading', receivedBytes: 0, reason: null });
    try {
      await this.deps.download(this.deps.manifest, {
        signal,
        onProgress: ({ phase, receivedBytes, totalBytes }) => {
          const percent = Math.floor((receivedBytes * 100) / totalBytes);
          if (phase === 'checking' || percent !== lastPercent) {
            lastPercent = percent;
            this.set({ phase, receivedBytes });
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
        `the speech model download failed: ${err instanceof Error ? err.message : String(err)}`,
        { kind: 'speech-model-failed', reason },
      );
      this.offerAgain();
      this.set({ phase: 'failed', receivedBytes: 0, reason });
      return;
    }
    if (signal.aborted) {
      return;
    }
    await this.read();
    await this.deps.pushConfig();
  }

  private set(patch: Partial<SpeechModelState>): void {
    const next = { ...this.state, ...patch };
    const changed = (Object.keys(next) as (keyof SpeechModelState)[]).some(
      (key) => next[key] !== this.state[key],
    );
    if (changed) {
      this.state = next;
      this.deps.broadcast(next);
    }
  }
}
