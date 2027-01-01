import { randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';

import type { AgentKind } from '../../runs/runs.types';
import type { AgentCommandOptions } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import { childProcessHandle } from '../utils/child-handle';
import {
  ModelVocabularyCache,
  volatile,
  type VolatileAnswer,
} from '../utils/model-vocabulary-cache';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import type { AgentVersionService } from './agent-version.service';
import type { ProcessRegistry } from './process-registry';

/** Constructor options — test seams, not user config. */
export interface ModelVocabularyServiceOptions {
  /** How long a cached answer stays fresh. */
  ttlMs?: number;
  /** Clock (test seam). */
  now?: () => number;
}

/**
 * Re-ask no more than this often. What a model can be run with moves only when
 * the CLI or the account changes, and asking cursor costs a real handshake.
 */
const DEFAULT_TTL_MS = 10 * 60_000;

/**
 * One listing of what ONE MODEL of a CLI can be run with. The adapter answers
 * the question ({@link ask}); this routes it, caches the answer per (CLI, model,
 * account, binary version) and never asks twice at once
 * (`ModelVocabularyCache`).
 */
export abstract class ModelVocabularyService<T> {
  private readonly logger = new Logger(this.constructor.name);
  protected readonly cache: ModelVocabularyCache<T>;
  /** What is listed: words the log line, and with dashes names the processes. */
  protected abstract readonly noun: string;

  constructor(
    protected readonly adapters: AgentAdapterRegistry,
    private readonly processes: ProcessRegistry,
    private readonly versions: AgentVersionService,
    options: ModelVocabularyServiceOptions = {},
  ) {
    this.cache = new ModelVocabularyCache({
      ttlMs: options.ttlMs ?? DEFAULT_TTL_MS,
      now: options.now ?? Date.now,
    });
  }

  protected abstract ask(
    adapter: AgentAdapter,
    model: string | null,
    options: AgentCommandOptions,
  ): Promise<T | VolatileAnswer<T>>;

  /** What a picker gets when the CLI could not be asked and nothing is held. */
  protected abstract standIn(adapter: AgentAdapter, kind: AgentKind): T;

  async list(
    kind: AgentKind,
    model: string | null = null,
    configDir: string | null = null,
  ): Promise<T> {
    const version = await this.versions.resolve(kind, {
      onSpawn: this.registrar('version'),
    });
    // Keyed by the PROFILE as well, because this is an account fact — the
    // adapter says whether its own account is a directory at all.
    const profile = this.adapters.for(kind).vocabularyProfile(configDir);
    return this.cache.read(kind, model, profile, version, (previous) =>
      this.fetch(kind, model, configDir, previous),
    );
  }

  /** Forget every cached answer, and say how many went — see `CacheResetService`. */
  clearCache(): number {
    return this.cache.clear();
  }

  /**
   * Forget ONE agent's cached answers, because it is now a different account —
   * see `CacheResetService.forgetAgent` and `ModelVocabularyCache.forget`.
   */
  forgetAgent(kind: AgentKind): number {
    return this.cache.forget(kind);
  }

  private async fetch(
    kind: AgentKind,
    model: string | null,
    configDir: string | null,
    previous: T | undefined,
  ): Promise<T | VolatileAnswer<T>> {
    const adapter = this.adapters.for(kind);
    try {
      return await this.ask(adapter, model, {
        configDir,
        onSpawn: this.registrar('list'),
      });
    } catch (err) {
      // An adapter must not throw here, but a picker with no rows is a dead
      // control — keep the last good answer rather than propagate.
      //
      // VOLATILE, so the cache serves this without storing it: nothing was
      // learned about the model, and remembering the stand-in would answer
      // every request for the rest of the TTL instead of re-asking on the next.
      this.logger.warn(
        `listing ${kind} ${this.noun} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return volatile(previous ?? this.standIn(adapter, kind));
    }
  }

  private registrar(
    step: 'version' | 'list',
  ): NonNullable<AgentCommandOptions['onSpawn']> {
    return (child, spawnInfo) =>
      this.processes.register(
        `${this.noun.replaceAll(' ', '-')}:${step}:${randomUUID()}`,
        childProcessHandle(child, spawnInfo),
      );
  }
}
