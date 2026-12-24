import { extname, join } from 'node:path';

import { Inject, Injectable, Optional } from '@nestjs/common';

import { environment } from '../../../environments';
import {
  ResidentWorker,
  type ResidentWorkerEvent,
  type ResidentWorkerLaunch,
  workerScriptLaunch,
} from '../../../utils/resident-worker';
import {
  EMBEDDING_GIVE_UP_MS,
  EMBEDDING_IDLE_UNLOAD_MS,
  EMBEDDING_RESTART_DELAYS_MS,
  type EmbeddingModelRef,
  type WorkerRequest,
  type WorkerResults,
} from '../embeddings.types';

export const EMBEDDING_WORKER_LAUNCH = Symbol('EMBEDDING_WORKER_LAUNCH');

export interface EmbeddingWorkerLaunch extends ResidentWorkerLaunch {
  dbPath: string;
}

export class EmbeddingUnavailableError extends Error {}

export function defaultWorkerLaunch(): EmbeddingWorkerLaunch {
  return {
    ...workerScriptLaunch(
      join(__dirname, '..', 'worker'),
      'embedding-worker',
      extname(__filename),
    ),
    dbPath: join(environment.userDataDir, 'embeddings.db'),
  };
}

export type EmbeddingProcessEvent = ResidentWorkerEvent;

/** Owns the one embedding child: the model sessions and `embeddings.db`. */
@Injectable()
export class EmbeddingProcessService extends ResidentWorker<
  WorkerRequest,
  WorkerResults
> {
  private readonly launch: EmbeddingWorkerLaunch;
  private models: {
    active: EmbeddingModelRef | null;
    pending: EmbeddingModelRef | null;
  } = {
    active: null,
    pending: null,
  };

  constructor(
    @Optional()
    @Inject(EMBEDDING_WORKER_LAUNCH)
    launch: EmbeddingWorkerLaunch = defaultWorkerLaunch(),
  ) {
    super(launch, {
      label: 'embedding',
      idleUnloadMs: EMBEDDING_IDLE_UNLOAD_MS,
      restartDelaysMs: EMBEDDING_RESTART_DELAYS_MS,
      giveUpMs: EMBEDDING_GIVE_UP_MS,
      workOps: new Set(['index', 'indexChats', 'score', 'searchChats']),
      logOutput: true,
      unavailable: (message) => new EmbeddingUnavailableError(message),
    });
    this.launch = launch;
  }

  get dbPath(): string {
    return this.launch.dbPath;
  }

  /** The models later requests run against; sent to a running child at once. */
  async setModels(
    active: EmbeddingModelRef | null,
    pending: EmbeddingModelRef | null,
  ): Promise<void> {
    this.models = { active, pending };
    if (this.alive) {
      await this.request({ op: 'models', active, pending }, 30_000);
    }
  }

  protected async handshake(
    send: (request: WorkerRequest, timeoutMs: number) => Promise<unknown>,
  ): Promise<void> {
    await send({ op: 'open', dbPath: this.launch.dbPath }, 30_000);
    await send(
      {
        op: 'models',
        active: this.models.active,
        pending: this.models.pending,
      },
      30_000,
    );
  }
}
