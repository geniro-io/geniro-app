import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import { overLimit } from '../../../utils/over-limit';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { isAnalysisRun } from '../../agents/utils/analysed-runs';
import {
  anyWordMatchQuery,
  chatTextMatchQuery,
  matchEveryWordElseAny,
} from '../../agents/utils/chat-text-query';
import { hasHiddenText } from '../../agents/utils/hidden-text';
import {
  instructionPlace,
  samePlace,
} from '../../agents/utils/instruction-policy';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  type DocumentSourceProvider,
  EMBEDDING_MEANING_CANDIDATES,
} from '../../embeddings/embeddings.types';
import { EmbeddingIndexService } from '../../embeddings/services/embedding-index.service';
import { fuseRanks } from '../../embeddings/utils/rrf';
import { ProjectDao } from '../../projects/dao/project.dao';
import type {
  ProjectMemoryFate,
  ProjectMemoryRemoval,
  RunPlace,
  RunPlaceFacts,
} from '../../projects/projects.types';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { HomeStoreLookup, RunHome } from '../../runs/runs.types';
import { MemoryDao, type MemoryRankedMatch } from '../dao/memory.dao';
import { MemoryReviewFindingDao } from '../dao/memory-review-finding.dao';
import { Memory } from '../entity/memory.entity';
import {
  DEFAULT_MEMORY_CONFIG,
  MEMORY_AUTO_BATCH_PREFIX,
  MEMORY_BODY_MAX_BYTES,
  MEMORY_BRIEF_MATCHES,
  MEMORY_BRIEF_MAX_BYTES,
  MEMORY_EXPIRED_LESSON_BATCH_PREFIX,
  MEMORY_FEEDBACK_REASON_MAX_CHARS,
  MEMORY_FORGET_BATCH_MAX,
  MEMORY_FORGET_REASON_MAX_CHARS,
  MEMORY_INDEX_MATCH_CANDIDATES,
  MEMORY_LESSON_EXPIRY_DAYS,
  MEMORY_LIST_LIMIT_DEFAULT,
  MEMORY_MARKS_BATCH_PREFIX,
  MEMORY_READ_MAX,
  MEMORY_RULE_PURGE_AFTER_DAYS,
  MEMORY_SEARCH_CANDIDATES,
  MEMORY_SEARCH_MAX,
  MEMORY_STATUSES,
  MEMORY_TITLE_MAX_CHARS,
  type MemoryActor,
  type MemoryChange,
  type MemoryConfig,
  type MemoryCreateInput,
  type MemoryEdit,
  type MemoryEntry,
  type MemoryExport,
  type MemoryFeedbackOutcome,
  type MemoryFeedbackVerdict,
  type MemoryForgetAll,
  type MemoryForgetBatchResult,
  type MemoryForgetOutcome,
  memoryHandle,
  type MemoryHit,
  type MemoryImportNote,
  type MemoryImportResult,
  type MemoryIndexPreview,
  type MemoryKeepResult,
  type MemoryLessonApplied,
  type MemoryLessonChange,
  type MemoryLessonSource,
  type MemoryList,
  type MemoryListQuery,
  type MemoryMergeOutcome,
  type MemoryMergeRefusal,
  type MemoryMergeRequest,
  type MemoryPatch,
  type MemoryPurgeResult,
  type MemoryReflectionEffect,
  type MemoryRefusalCode,
  type MemoryRestoreBatchResult,
  type MemoryRunSnapshot,
  type MemorySaveInput,
  type MemorySaveOutcome,
  type MemoryStatus,
  type MemoryStatusOutcome,
  type MemoryUserStatus,
  parseMemoryHandle,
  type TeamMemoryFate,
} from '../memory.types';
import { autoForgetFilterOf } from '../utils/memory-auto-forget';
import {
  nearDuplicate,
  nearDuplicateCandidatesQuery,
  type NoteText,
} from '../utils/memory-duplicates';
import { memoryExportMarkdown } from '../utils/memory-export';
import { markForgotten, markRestored } from '../utils/memory-forget-stamp';
import {
  forgetsByMarks,
  marksForgetReason,
  type MemoryMarkTally,
  promotesLesson,
} from '../utils/memory-marks-fold';
import { NEAR_DUPLICATE_PREFIX } from '../utils/memory-outcome';
import { memoryTextHash } from '../utils/memory-pairs';
import { markPaths, stampSource } from '../utils/memory-row-stamp';
import {
  type MemorySearchCandidate,
  rankSearchCandidates,
  relevanceOfRanks,
} from '../utils/memory-search-rank';
import {
  excerptOf,
  importedText,
  importedTextHash,
  indexMatchQuery,
  memoryBriefText,
  memoryIndexOf,
  relevantFirst,
} from '../utils/memory-text';
import { DAY_MS } from '../utils/memory-usage-day';
import { MemoryEventBus } from './memory-events.bus';
import { MemoryMarksService } from './memory-marks.service';
import {
  MEMORY_USAGE_BACKFILL_VERSION,
  MemoryUsageService,
} from './memory-usage.service';

/** Near-duplicate candidates read per write before their text is compared. */
const DUPLICATE_CANDIDATES = 20;

const AUTO_FORGET_FIRST_RUN_MS = 5 * 60 * 1000;
const EXPIRED_LESSON_REASON = `An auto lesson no thread marked helped in ${MEMORY_LESSON_EXPIRY_DAYS} days`;
const AUTO_FORGET_EVERY_MS = DAY_MS;

type Refusal = Extract<MemorySaveOutcome, { kind: 'refused' }>;

const MERGE_SOURCE_GONE =
  'an entry to merge was forgotten or removed meanwhile';

/** Rolls a merge's transaction back with the outcome to answer. */
class MergeRefused extends Error {
  constructor(readonly outcome: MemoryMergeRefusal) {
    super(outcome.kind);
  }
}

/** What a write stores, whoever writes it. */
type MemoryText = Pick<
  MemorySaveInput,
  'title' | 'body' | 'type' | 'notDuplicateOf' | 'isRule'
>;

interface WriteOptions {
  /** The place whose view bounds the near-duplicate check; null for the user, who sees every scope. */
  viewer: RunPlace | null;
  announce?: boolean;
  lesson?: MemoryLessonSource;
}

const USER: MemoryActor = { kind: 'user' };
const ANY_AGENT: MemoryActor = {
  kind: 'agent',
  runId: '',
  agentKind: null,
  model: null,
};

/** The writer the import preview checks a note as: never an agent. */
const IMPORT_CHECK: MemoryActor = { kind: 'import', importedFrom: '' };

/**
 * The memory every agent shares, on every CLI. Every write is made here — an
 * agent's {@link save} / {@link forget}, the user's {@link create},
 * {@link edit}, {@link setStatus} and {@link forgetAll}, and
 * {@link importNotes} — and each holds the limits: size, secrets,
 * near-duplicates, stale revisions and the review policy for agent writes.
 *
 * Writes are serialized, so a handle is allocated and a duplicate checked
 * against a table no other write is changing.
 */
@Injectable()
export class MemoryService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(MemoryService.name);
  private config: MemoryConfig = DEFAULT_MEMORY_CONFIG;
  private teamPlace: ((slug: string) => Promise<string | null>) | null = null;
  private homes: HomeStoreLookup<MemoryService> | null = null;
  private configured = false;
  private writes: Promise<unknown> = Promise.resolve();
  private sweepFirst: ReturnType<typeof setTimeout> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly memories: MemoryDao,
    private readonly runs: RunDao,
    private readonly nodeStates: NodeStateDao,
    private readonly projects: ProjectDao,
    private readonly scope: ProjectScopeService,
    private readonly events: MemoryEventBus,
    private readonly usage: MemoryUsageService,
    private readonly findings: MemoryReviewFindingDao,
    private readonly marks: MemoryMarksService,
    @Optional() private readonly embeddings?: EmbeddingIndexService,
  ) {}

  /**
   * The team a name's entries are kept with: itself, the team it is based on,
   * or null for one the library does not hold. Registered by the teams module,
   * which this module may not import.
   */
  useTeamPlace(lookup: (slug: string) => Promise<string | null>): void {
    this.teamPlace = lookup;
  }

  /** Registered where the stores of the user's other Geniros are kept. */
  useHomes(homes: HomeStoreLookup<MemoryService>): void {
    this.homes = homes;
  }

  /** The memory a run of `home` works with; null is a run of this Geniro's own. */
  at(home: RunHome | null | undefined): MemoryService {
    return home ? (this.homes?.at(home) ?? this) : this;
  }

  /** {@link at} for a run that is there. */
  ofRun(runId: string): MemoryService {
    return this.homes?.ofRun(runId) ?? this;
  }

  /** Whether the memory a run works with is there and switched on. */
  isOnFor(runId: string): boolean {
    return this.homes?.isGone(runId) !== true && this.ofRun(runId).enabled;
  }

  private async onBaseTeam<T extends { teamSlug?: string | null }>(
    input: T,
  ): Promise<T> {
    const slug = input.teamSlug ?? null;
    const base = slug === null ? null : await this.teamPlace?.(slug);
    return base ? { ...input, teamSlug: base } : input;
  }

  /**
   * A while after the start, so a Mac that slept through a day still sweeps,
   * then once a day. Never on a settings push: arming the sweep forgets
   * nothing in the same gesture.
   */
  onModuleInit(): void {
    this.embeddings?.registerDocuments(this.embeddingSource());
    this.sweepFirst = setTimeout(() => {
      void this.sweepColdQuietly();
    }, AUTO_FORGET_FIRST_RUN_MS);
    this.sweepFirst.unref?.();
    this.sweepTimer = setInterval(() => {
      void this.sweepColdQuietly();
    }, AUTO_FORGET_EVERY_MS);
    this.sweepTimer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.sweepFirst !== null) {
      clearTimeout(this.sweepFirst);
      this.sweepFirst = null;
    }
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  /**
   * Forget, as one batch, every cold entry the user's window takes — never a
   * kept, warned or waiting one, nor one filed in a dormant scope. Null when
   * the sweep may not run: memory off, no window armed, the settings not
   * pushed yet, or the usage history still being counted, which would make
   * every entry look unread.
   */
  sweepCold(now = new Date()): Promise<MemoryForgetBatchResult | null> {
    const days = this.config.autoForgetAfterDays;
    const marker = this.usage.backfillMarker;
    if (
      !this.configured ||
      !this.enabled ||
      days === null ||
      marker?.doneVersion !== MEMORY_USAGE_BACKFILL_VERSION
    ) {
      return Promise.resolve(null);
    }
    return this.serialize(async () => {
      const em = this.em.fork();
      const filter = await autoForgetFilterOf(
        days,
        now,
        this.runs,
        this.runs.fork(),
      );
      const ids = await this.memories.autoForgetIds(
        filter,
        MEMORY_FORGET_BATCH_MAX,
        em,
      );
      return this.forgetAsBatch(ids, now, em, MEMORY_AUTO_BATCH_PREFIX);
    });
  }

  /**
   * Delete a forgotten entry for good. Its text, its forget reason and the
   * findings quoting it are erased; the row stays as an empty tombstone, so
   * its handle is never handed out again, and its usage figures stay.
   */
  purge(id: string): Promise<MemoryPurgeResult | 'missing' | 'not-forgotten'> {
    return this.serialize(() => this.purgeNow(id, new Date()));
  }

  /**
   * The daily pass over agents' marks, after the cold sweep: forget every
   * entry its marks condemn (unless the user switched that off), forget the
   * auto lessons nobody confirmed in time, delete for good what either rule
   * forgot once its hold is over, and admit the auto lessons agents found
   * helpful to the memory index. Null when memory is off or not pushed yet.
   */
  sweepMarks(now = new Date()): Promise<{
    forgotten: number;
    expired: number;
    purged: number;
    promoted: number;
  } | null> {
    if (!this.configured || !this.enabled) {
      return Promise.resolve(null);
    }
    return this.serialize(async () => {
      const em = this.em.fork();
      const tallies = await this.marks.tallies(null, now, em);
      const forgotten = this.config.removeNotUseful
        ? await this.forgetByMarks([...tallies.keys()], tallies, now, em)
        : 0;
      const promoted = await this.promoteHelped(tallies, now, em);
      const expiredIds = await this.memories.expiredLessonIds(
        new Date(now.getTime() - MEMORY_LESSON_EXPIRY_DAYS * DAY_MS),
        MEMORY_FORGET_BATCH_MAX,
        em,
      );
      const expired = (
        await this.forgetAsBatch(
          expiredIds,
          now,
          em,
          MEMORY_EXPIRED_LESSON_BATCH_PREFIX,
          EXPIRED_LESSON_REASON,
        )
      ).forgotten;
      const due = await this.memories.ruleForgottenBefore(
        this.config.removeNotUseful
          ? [MEMORY_EXPIRED_LESSON_BATCH_PREFIX, MEMORY_MARKS_BATCH_PREFIX]
          : [MEMORY_EXPIRED_LESSON_BATCH_PREFIX],
        new Date(now.getTime() - MEMORY_RULE_PURGE_AFTER_DAYS * DAY_MS),
        MEMORY_FORGET_BATCH_MAX,
        em,
      );
      let purged = 0;
      for (const id of due) {
        if (typeof (await this.purgeNow(id, now)) === 'object') {
          purged += 1;
        }
      }
      return { forgotten, expired, purged, promoted };
    });
  }

  /**
   * An agent's word on an entry its run had in front of it — listed in the
   * run's memory index or returned by its own `memory_read`. One vote per
   * thread: a later mark replaces the earlier one. `helped` stamps the entry
   * used and, for one the run only had in its index, counts the read its own
   * `memory_read` would have; a mark that tips the entry over the threshold
   * forgets it at once.
   */
  feedback(
    actor: MemoryActor,
    memberId: string | null,
    handle: string,
    verdict: MemoryFeedbackVerdict,
    reason: string,
    place: RunPlace,
  ): Promise<MemoryFeedbackOutcome> {
    return this.serialize(async () => {
      if (actor.kind !== 'agent' && actor.kind !== 'analysis') {
        return refused('USER_ONLY', 'only an agent marks entries');
      }
      if (!this.config.enabled) {
        return refused('MEMORY_DISABLED', 'the user has turned memory off');
      }
      if (await this.isReflection(actor)) {
        return refused(
          'REFLECTION_READ_ONLY',
          'a lessons reflection reports what entries did with propose_lessons',
        );
      }
      const run = await this.runs.getById(actor.runId, this.runs.fork());
      const threadId = run?.analysisSourceRunId ?? actor.runId;
      const trimmed = reason.trim();
      if (trimmed.length === 0) {
        return refused(
          'REASON_REQUIRED',
          'say in one line what the entry did for this task',
        );
      }
      if (trimmed.length > MEMORY_FEEDBACK_REASON_MAX_CHARS) {
        return refused(
          'TOO_LONG',
          overLimit(
            'the reason',
            trimmed.length,
            MEMORY_FEEDBACK_REASON_MAX_CHARS,
          ),
        );
      }
      if (hasHiddenText(trimmed, false)) {
        return refused(
          'INVALID_ENTRY',
          'the reason must be one line of plain text',
        );
      }
      if (redactSecrets(trimmed) !== trimmed) {
        return refused(
          'CONTAINS_SECRET',
          'the reason contains a secret geniro knows about; write it without one',
        );
      }
      const em = this.em.fork();
      const row = await this.findVisible(handle, place, em);
      if (!row) {
        return refused(
          'NOT_FOUND',
          `no active memory ${handle} this run can see`,
        );
      }
      const named = memoryHandle(row.handle);
      const seen = await this.marks.seenIn(actor.runId, {
        id: row.id,
        handle: named,
      });
      if (seen === null) {
        return refused(
          'NOT_SEEN',
          `${named} was not in this run's memory index and no memory_read of this run returned it — mark only an entry you read`,
        );
      }
      const now = new Date();
      await this.marks.record(
        {
          memoryId: row.id,
          threadId,
          runId: actor.runId,
          memberId,
          source: 'agent',
          verdict,
          reason: trimmed,
          evidenceSeq: null,
          agentKind: actor.agentKind,
          model: actor.model,
        },
        now,
        em,
      );
      if (verdict === 'helped') {
        await this.memories.touch([row.id], now);
        if (seen === 'index') {
          await this.usage.count([row.id], 'reads');
        }
      }
      const forgotten = await this.applyMarks([row.id], now, em);
      return {
        kind: 'marked',
        handle: named,
        verdict,
        forgotten: forgotten > 0,
      };
    });
  }

  /**
   * What a lessons reflection saw entries do in the thread it read, recorded
   * as that thread's marks. Each effect names an entry the thread's agents
   * could see; the reflection checked that it was in front of them.
   */
  markByReflection(
    reflection: Extract<MemoryActor, { kind: 'lesson' }>,
    threadId: string,
    effects: readonly (MemoryReflectionEffect & { memoryId: string })[],
  ): Promise<void> {
    if (effects.length === 0 || !this.config.enabled) {
      return Promise.resolve();
    }
    return this.serialize(async () => {
      const em = this.em.fork();
      const now = new Date();
      for (const effect of effects) {
        await this.marks.record(
          {
            memoryId: effect.memoryId,
            threadId,
            runId: reflection.runId,
            memberId: null,
            source: 'reflection',
            verdict: effect.verdict,
            reason: effect.reason,
            evidenceSeq: effect.evidenceSeq,
            agentKind: reflection.agentKind,
            model: reflection.model,
          },
          now,
          em,
        );
      }
      await this.applyMarks(
        effects.map((effect) => effect.memoryId),
        now,
        em,
      );
    });
  }

  /**
   * The active entries `place` may see that the run had in front of it —
   * listed in its memory index or returned by its own `memory_read` — at most
   * `limit`, as a lessons reflection is told about them.
   */
  async seenEntries(
    runId: string,
    place: RunPlace,
    limit: number,
  ): Promise<MemoryEntry[]> {
    const visible = await this.listVisible(place);
    const seen = await this.marks.seenBy(runId, visible);
    return visible.filter((entry) => seen.has(entry.id)).slice(0, limit);
  }

  /**
   * Auto lessons `place` may see that agents' marks or the expiry forgot,
   * newest first: a reflection is told not to file them again unasked.
   */
  async forgottenLessons(
    place: RunPlace,
    limit: number,
  ): Promise<{ title: string; reason: string | null }[]> {
    const rows = await this.memories.getInScope(
      { statuses: ['forgotten'], places: { visibleTo: place } },
      undefined,
      this.em.fork(),
    );
    return rows
      .filter(
        (row) =>
          row.sourceActor === 'lesson' &&
          row.forgetBatchId !== null &&
          (row.forgetBatchId.startsWith(MEMORY_MARKS_BATCH_PREFIX) ||
            row.forgetBatchId.startsWith(MEMORY_EXPIRED_LESSON_BATCH_PREFIX)),
      )
      .sort(
        (a, b) =>
          (b.forgottenAt?.getTime() ?? 0) - (a.forgottenAt?.getTime() ?? 0),
      )
      .slice(0, limit)
      .map((row) => ({ title: row.title, reason: row.forgetReason }));
  }

  /** Whether agents' marks may forget entries and delete them for good. */
  get removesNotUseful(): boolean {
    return this.config.removeNotUseful;
  }

  /** A copy of every entry of one team, filed with another: what a team made independent takes along. */
  copyTeam(from: string, to: string): Promise<number> {
    return this.serialize(async () => {
      const copied = await this.memories.copyTeam(from, to, this.em.fork());
      if (copied > 0) {
        this.publishSettled('global');
      }
      return copied;
    });
  }

  /** Apply what the user chose for a deleted team's entries. */
  settleDeletedTeam(
    slug: string,
    fate: TeamMemoryFate,
    forgetUpTo?: Date,
  ): Promise<number> {
    return this.serialize(async () => {
      if (fate === 'keep') {
        return 0;
      }
      const now = new Date();
      const em = this.em.fork();
      const team = { column: 'team_slug', id: slug } as const;
      const changed =
        fate === 'forget'
          ? await this.memories.forgetFiled(team, now, em, forgetUpTo)
          : await this.memories.refileAsGlobal(team, now, em);
      if (changed > 0) {
        this.publishSettled(fate);
      }
      return changed;
    });
  }

  /**
   * A removed project's entries, inside the removal's transaction: every
   * statement is on `tx`, and no write queue, because a queued write awaited
   * here would wait on the lock this transaction holds. A forgotten entry is
   * filed as global too, or a restore would bring it back where nothing reads it.
   */
  async settleRemovedProject(
    projectId: string,
    fate: ProjectMemoryFate,
    tx: EntityManager,
  ): Promise<ProjectMemoryRemoval> {
    const now = new Date();
    const project = { column: 'project_id', id: projectId } as const;
    if (fate === 'forget') {
      await this.memories.forgetFiled(project, now, tx);
    }
    const settled = await this.memories.refileAsGlobal(project, now, tx);
    return {
      announce: () => {
        if (settled > 0) {
          this.publishSettled(fate);
        }
      },
    };
  }

  private publishSettled(fate: 'global' | 'forget'): void {
    this.events.publish({
      memoryId: null,
      change: 'bulk',
      status: fate === 'forget' ? 'forgotten' : 'active',
      projectId: null,
      teamSlug: null,
    });
  }

  get enabled(): boolean {
    return this.config.enabled;
  }

  private readonly configuredListeners = new Set<() => void>();

  /** Told each time the user's memory settings arrive; the returned function stops it. */
  onConfigured(listener: () => void): () => void {
    this.configuredListeners.add(listener);
    return () => {
      this.configuredListeners.delete(listener);
    };
  }

  /**
   * Flipping the removal by marks moves the purge date of every entry those
   * marks forgot, so the lists are told to read again once it has landed.
   */
  setConfig(config: MemoryConfig): MemoryConfig {
    const flipped =
      this.configured && this.config.removeNotUseful !== config.removeNotUseful;
    this.config = { ...config };
    this.configured = true;
    for (const listener of this.configuredListeners) {
      listener();
    }
    if (flipped) {
      this.events.publish({
        memoryId: null,
        change: 'bulk',
        status: 'forgotten',
        projectId: null,
        teamSlug: null,
      });
    }
    return this.config;
  }

  /** Where a run's memory is filed (`ProjectScopeService.placeOf`). */
  async scopeOf(runId: string): Promise<RunPlace> {
    const run = await this.runs.getById(runId, this.runs.fork());
    return run ? this.scope.placeOf(run) : { projectId: null, teamSlug: null };
  }

  /** One entry by its id, whatever its scope and status; null once it is purged. */
  async entryById(id: string): Promise<MemoryEntry | null> {
    const row = await this.memories.getById(id, this.em.fork());
    return row ? toEntry(row) : null;
  }

  /** {@link scopeOf} for a run whose row does not exist yet. */
  scopeFor(facts: RunPlaceFacts): Promise<RunPlace> {
    return this.scope.placeFor(facts);
  }

  /**
   * What a new run keeps of the shared memory for its whole life. Taken once,
   * at creation: both fields reach `AgentAdapter.sessionKey`, so a live read
   * would respawn a kept CLI whenever any agent saved a note or the user
   * flipped the switch. A failed read costs the run its index, never its start.
   *
   * Until Electron's first push the daemon holds only the default, which may
   * not be the user's: a run kept for its whole life is created without
   * memory rather than with a setting nobody chose. Each CLI's own memory is
   * off only while the shared memory is on and the user switched it off (a
   * successful import does), so an agent keeps one memory without the CLIs'
   * notes being hidden before they are brought over.
   *
   * `firstMessage` is the text the run opens with, when it has one: the index
   * then lists first the entries that match its words, within half its room.
   */
  async runSnapshot(
    facts: RunPlaceFacts,
    firstMessage?: string | null,
  ): Promise<MemoryRunSnapshot> {
    const none: MemoryRunSnapshot = {
      nativeMemoryOff: false,
      memoryIndex: null,
      indexIds: [],
    };
    if (!this.configured || !this.enabled) {
      return none;
    }
    const shared = { ...none, nativeMemoryOff: this.config.nativeMemoryOff };
    try {
      const place = await this.scopeFor(facts);
      const eligible = (await this.listVisible(place)).filter(
        (entry) => entry.indexed,
      );
      const now = new Date();
      const matched = await this.firstMessageMatches(place, firstMessage);
      const index = memoryIndexOf(relevantFirst(eligible, matched, now), now);
      return { ...shared, memoryIndex: index.text, indexIds: index.ids };
    } catch (error) {
      this.logger.warn(
        `memory index not read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return shared;
    }
  }

  /**
   * The ids of the best matches of a run's first message among the entries
   * `place` may see, best first. None when the message has no word to search
   * for or the search fails, so the run keeps today's order.
   */
  private async firstMessageMatches(
    place: RunPlace,
    firstMessage: string | null | undefined,
  ): Promise<string[]> {
    const query = firstMessage ? indexMatchQuery(firstMessage) : null;
    if (query === null) {
      return [];
    }
    try {
      return await this.memories.matchIds(
        query,
        {
          statuses: ['active'],
          places: { visibleTo: place },
          reach: 'index',
        },
        MEMORY_INDEX_MATCH_CANDIDATES,
        this.em.fork(),
      );
    } catch (error) {
      this.logger.warn(
        `memory index matches not read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  /**
   * The block a call's opening message carries for the entries its brief
   * matches, each one it quotes counted as a search hit; null for none, and
   * while memory is off. Only entries the index may list are offered unasked:
   * an unreviewed agent note stays reachable through `memory_search` alone.
   */
  async briefText(runId: string, brief: string): Promise<string | null> {
    if (!this.configured || !this.enabled) {
      return null;
    }
    const block = memoryBriefText(
      await this.briefMatches(runId, brief, MEMORY_BRIEF_MATCHES),
      MEMORY_BRIEF_MAX_BYTES,
    );
    if (block === null) {
      return null;
    }
    await this.usage.count(block.ids, 'searchHits');
    return block.text;
  }

  /**
   * The entries a brief matches among those a run in `runId`'s place may have
   * in its index, best first, at most `limit`.
   */
  private async briefMatches(
    runId: string,
    brief: string,
    limit: number,
  ): Promise<MemoryHit[]> {
    const place = await this.scopeOf(runId);
    const ids = (await this.firstMessageMatches(place, brief)).slice(0, limit);
    if (ids.length === 0) {
      return [];
    }
    const rows = new Map(
      (await this.memories.getByIds(ids, this.em.fork())).map((row) => [
        row.id,
        row,
      ]),
    );
    return ids
      .map((id) => rows.get(id))
      .filter((row): row is Memory => row !== undefined)
      .map(toHit);
  }

  /**
   * Count a new run's memory index as shown to it — called by the run builders
   * once the run row exists, never from {@link runSnapshot}, which also
   * measures instruction sizes for no run. Never throws.
   */
  countIndexShows(indexIds: readonly string[]): Promise<void> {
    return this.usage.count(indexIds, 'indexShows');
  }

  /**
   * Who a tool call on this run and member is: the member's own agent in a
   * team, else the chat's. An analysis chat writes as `analysis`, held to
   * the same review rule as any agent.
   */
  async actorOf(runId: string, memberId: string): Promise<MemoryActor> {
    const em = this.runs.fork();
    const run = await this.runs.getById(runId, em);
    const state = await this.nodeStates.getByRunNode(runId, memberId, em);
    const kind = run !== null && isAnalysisRun(run) ? 'analysis' : 'agent';
    return {
      kind,
      runId,
      agentKind: state?.agentKind ?? run?.agentKind ?? null,
      model: state?.model ?? run?.model ?? null,
    };
  }

  /** Whether the actor is a lessons reflection, which proposes lessons and writes no memory itself. */
  private async isReflection(actor: MemoryActor): Promise<boolean> {
    if (actor.kind !== 'analysis') {
      return false;
    }
    const run = await this.runs.getById(actor.runId, this.runs.fork());
    return (
      run?.analysisPurpose === 'lessons' ||
      run?.analysisPurpose === 'lessons_check'
    );
  }

  /**
   * The best active entries a run in `place` may see, best first: those
   * matching every word, or, when none does, any word, ranked by how well
   * they match and then by their marks, their recent reads and their scope.
   */
  async search(
    query: string,
    place: RunPlace,
    limit: number,
  ): Promise<MemoryHit[]> {
    const em = this.em.fork();
    const candidates =
      (await this.meaningCandidates(query, place, em)) ??
      (await this.wordCandidates(query, place, em));
    const signals = await this.marks.searchSignals(
      candidates.map((candidate) => candidate.id),
      new Date(),
      em,
    );
    const ids = rankSearchCandidates(
      candidates,
      signals,
      Math.min(Math.max(limit, 1), MEMORY_SEARCH_MAX),
    );
    const rows = new Map(
      (await this.memories.getByIds(ids, em)).map((row) => [row.id, row]),
    );
    const found = ids
      .map((id) => rows.get(id))
      .filter((row): row is Memory => row !== undefined);
    await this.usage.count(
      found.map((row) => row.id),
      'searchHits',
    );
    return found.map(toHit);
  }

  /** What `search` leaves to words while search by meaning is on, or null. */
  meaningNote(): string | null {
    return this.embeddings?.meaningNote('memory') ?? null;
  }

  /** Today's word search: every word, else any word, ranked by bm25 relevance. */
  private async wordCandidates(
    query: string,
    place: RunPlace,
    em: EntityManager,
  ): Promise<MemorySearchCandidate[]> {
    const matches = await matchEveryWordElseAny(query, (match) =>
      this.memories.matchRanked(
        match,
        { statuses: ['active'], places: { visibleTo: place } },
        MEMORY_SEARCH_CANDIDATES,
        em,
      ),
    );
    const relevance = relevanceOfRanks(matches);
    return matches.map((match, index) =>
      candidateOf(match, relevance[index] ?? 0),
    );
  }

  /**
   * Word matches fused with meaning matches, or null when search by meaning
   * is off or cannot answer — the caller then keeps {@link wordCandidates}.
   */
  private async meaningCandidates(
    query: string,
    place: RunPlace,
    em: EntityManager,
  ): Promise<MemorySearchCandidate[] | null> {
    const every = chatTextMatchQuery(query);
    if (!this.embeddings?.enabled || every === null) {
      return null;
    }
    const scope = {
      statuses: ['active'] as const,
      places: { visibleTo: place },
    };
    const visible = await this.memories.idsInScope(scope, em);
    const meaning = await this.embeddings
      .scoreDocuments('memory', query, visible, EMBEDDING_MEANING_CANDIDATES)
      .catch(() => null);
    if (meaning === null) {
      return null;
    }
    const strict = await this.memories.matchRanked(
      every,
      scope,
      MEMORY_SEARCH_CANDIDATES,
      em,
    );
    const anyQuery = anyWordMatchQuery(query);
    const any =
      anyQuery === null || anyQuery === every
        ? []
        : await this.memories.matchRanked(
            anyQuery,
            scope,
            MEMORY_SEARCH_CANDIDATES,
            em,
          );
    const relevance = fuseRanks([
      { ids: strict.map((match) => match.id), weight: 1 },
      { ids: meaning.map((hit) => hit.sourceId), weight: 1 },
      { ids: any.map((match) => match.id), weight: 0.5 },
    ]);
    const known = new Map<string, Omit<MemoryRankedMatch, 'rank'>>(
      [...strict, ...any].map((match) => [match.id, match]),
    );
    const unknown = [...relevance.keys()].filter((id) => !known.has(id));
    for (const row of await this.memories.getByIds(unknown, em)) {
      known.set(row.id, row);
    }
    return [...relevance].flatMap(([id, score]) => {
      const match = known.get(id);
      return match ? [candidateOf(match, score)] : [];
    });
  }

  /** Memory as search by meaning reads it: every live entry with text. */
  private embeddingSource(): DocumentSourceProvider {
    const documentsOf = (rows: { id: string; title: string; body: string }[]) =>
      rows.map((row) => ({
        sourceId: row.id,
        textHash: memoryTextHash(row.title, row.body),
        chunks: [`${row.title}\n${row.body}`],
      }));
    return {
      source: 'memory',
      inventory: async () =>
        documentsOf(
          await this.memories.embeddingTexts(null, this.em.fork()),
        ).map(({ sourceId, textHash }) => ({ sourceId, textHash })),
      documents: async (ids) =>
        documentsOf(await this.memories.embeddingTexts(ids, this.em.fork())),
    };
  }

  /**
   * Whole entries by handle, each one only if it is active and visible to
   * `place`; the rest come back as `missing`. Reading stamps `lastUsedAt`.
   */
  async read(
    handles: readonly string[],
    place: RunPlace,
  ): Promise<{ entries: MemoryEntry[]; missing: string[] }> {
    const wanted = handles.slice(0, MEMORY_READ_MAX);
    const numbers = wanted
      .map(parseMemoryHandle)
      .filter((n): n is number => n !== null);
    const byHandle = new Map(
      (
        await this.memories.getInScope(
          { statuses: ['active'], places: { visibleTo: place } },
          numbers,
          this.em.fork(),
        )
      ).map((row) => [row.handle, row]),
    );
    const entries: MemoryEntry[] = [];
    const missing: string[] = [];
    for (const handle of wanted) {
      const number = parseMemoryHandle(handle);
      const row = number === null ? undefined : byHandle.get(number);
      if (row) {
        entries.push(toEntry(row));
      } else {
        missing.push(handle);
      }
    }
    const read = entries.map((entry) => entry.id);
    try {
      await this.memories.touch(read, new Date());
    } catch (error) {
      this.logger.warn(
        `memory last use not stamped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    await this.usage.count(read, 'reads');
    return { entries, missing };
  }

  /**
   * Create an entry, or update one in place when `input.handle` names it.
   * While the user reviews agent writes, an agent's new entry lands `pending`
   * and its update of an existing one is refused, so reviewed text is never
   * replaced unseen. `place` is the writer's own scope: an agent sees and
   * writes global entries plus its run's project and team.
   */
  save(
    actor: MemoryActor,
    input: MemorySaveInput,
    place: RunPlace,
  ): Promise<MemorySaveOutcome> {
    return this.serialize(() => this.saveNow(actor, input, place));
  }

  /**
   * Hide an entry from every agent, keeping it restorable. Refused to an agent
   * while the user reviews agent writes, like an update.
   */
  forget(
    actor: MemoryActor,
    handle: string,
    reason: string,
    place: RunPlace,
  ): Promise<MemoryForgetOutcome> {
    return this.serialize(() => this.forgetNow(actor, handle, reason, place));
  }

  /**
   * The user's own status change — approve an entry, restore a forgotten one
   * to the status it had, or forget one — on any entry, whatever its scope.
   * Refused to an agent: approving is the review itself.
   */
  setStatus(
    actor: MemoryActor,
    id: string,
    status: MemoryUserStatus,
    from?: MemoryStatus,
  ): Promise<MemoryStatusOutcome> {
    return this.serialize(async () => {
      if (isAgent(actor)) {
        return refused('USER_ONLY', 'only the user changes an entry’s status');
      }
      const em = this.em.fork();
      const row = await this.memories.getById(id, em);
      if (!row) {
        return refused('NOT_FOUND', `no memory ${id}`);
      }
      if (from !== undefined && row.status !== from) {
        return { kind: 'stale', current: toEntry(row) };
      }
      const change = applyStatus(row, status, new Date());
      if (change !== null) {
        row.rev += 1;
        await em.flush();
        this.publish(row, change);
      }
      return { kind: 'changed', entry: toEntry(row) };
    });
  }

  /**
   * Move an active entry into every new run's memory index, or keep an agent's
   * one to search only. The user's own and imported entries are always
   * indexed, so they cannot be taken out.
   */
  setIndexed(
    actor: MemoryActor,
    id: string,
    indexed: boolean,
  ): Promise<MemoryStatusOutcome> {
    return this.serialize(async () => {
      if (isAgent(actor)) {
        return refused(
          'USER_ONLY',
          'only the user moves an entry in or out of the index',
        );
      }
      const em = this.em.fork();
      const row = await this.memories.getById(id, em);
      if (!row) {
        return refused('NOT_FOUND', `no memory ${id}`);
      }
      if (row.status !== 'active') {
        return refused(
          'NOT_ACTIVE',
          row.status === 'pending'
            ? 'approve the entry first'
            : 'restore the entry first',
        );
      }
      if (!indexed && alwaysIndexed(row)) {
        return refused(
          'ALWAYS_INDEXED',
          'an entry you wrote or imported is always in the index — forget it to take it out',
        );
      }
      if (indexable(row) === indexed) {
        return { kind: 'changed', entry: toEntry(row) };
      }
      const now = new Date();
      row.approvedAt = indexed ? now : null;
      if (!indexed && row.sourceActor === 'lesson') {
        row.promotedAt = null;
        row.restoredAt = now;
      }
      row.rev += 1;
      await em.flush();
      this.publish(row, indexed ? 'approved' : 'updated');
      return { kind: 'changed', entry: toEntry(row) };
    });
  }

  /**
   * How many of the entries a new run in `place` may list fit in its memory
   * index, cut as {@link runSnapshot} cuts it for a run with no first message.
   */
  async indexPreview(place: RunPlace): Promise<MemoryIndexPreview> {
    const eligible = (await this.listVisible(place)).filter(
      (entry) => entry.indexed,
    );
    const { ids } = memoryIndexOf(eligible, new Date());
    return { listed: ids.length, eligible: eligible.length, ids };
  }

  /**
   * Every active entry a run in `place` may see, its team's first, then its
   * project's, then global, each group most recently used first — what a run's
   * memory index is cut from.
   */
  async listVisible(place: RunPlace): Promise<MemoryEntry[]> {
    const rows = await this.memories.getInScope(
      { statuses: ['active'], places: { visibleTo: place } },
      undefined,
      this.em.fork(),
    );
    return rows
      .sort(
        (a, b) =>
          placeRank(a, place) - placeRank(b, place) || usedAt(b) - usedAt(a),
      )
      .map(toEntry);
  }

  /** One page of the user's list, newest edit first. */
  async list(query: MemoryListQuery): Promise<MemoryList> {
    const limit = query.limit ?? MEMORY_LIST_LIMIT_DEFAULT;
    let match: string | undefined;
    if (query.q !== undefined) {
      const ready = chatTextMatchQuery(query.q);
      if (ready === null) {
        return { memories: [], tracks: [], next: null };
      }
      match = ready;
    }
    const rows = await this.memories.page(
      {
        statuses: query.status
          ? [query.status]
          : query.handle !== undefined
            ? MEMORY_STATUSES
            : ['active', 'pending'],
        handle:
          query.handle === undefined
            ? undefined
            : (parseMemoryHandle(query.handle) ?? undefined),
        places:
          query.scope === 'global'
            ? { exactly: { projectId: null, teamSlug: null } }
            : query.scope === 'project' && query.projectId !== undefined
              ? { exactly: { projectId: query.projectId, teamSlug: null } }
              : query.scope === 'team' && query.teamSlug !== undefined
                ? { exactly: { projectId: null, teamSlug: query.teamSlug } }
                : { any: true },
        type: query.type,
        reach: query.reach,
        match,
        before:
          query.beforeUpdatedAt !== undefined && query.beforeId !== undefined
            ? { updatedAt: new Date(query.beforeUpdatedAt), id: query.beforeId }
            : undefined,
        limit,
      },
      this.em.fork(),
    );
    const last = rows.at(-1);
    return {
      memories: rows.map((row) => entryOf(row, this.removesNotUseful)),
      tracks: await this.marks.trackRecords(
        rows.map((row) => row.id),
        new Date(),
        this.em.fork(),
      ),
      next:
        rows.length === limit && last
          ? {
              beforeUpdatedAt: last.updatedAt.toISOString(),
              beforeId: last.id,
            }
          : null,
    };
  }

  /** Which of these lesson proposals, or of all with null, own an entry that still waits for the user's review. */
  pendingLessonProposals(
    proposalIds: readonly string[] | null,
  ): Promise<Set<string>> {
    return this.memories.pendingLessonProposalIds(proposalIds, this.em.fork());
  }

  /** One entry by id, whatever its status or scope — the user's read. */
  async get(id: string): Promise<MemoryEntry | null> {
    const row = await this.memories.getById(id, this.em.fork());
    return row ? entryOf(row, this.removesNotUseful) : null;
  }

  /**
   * The user's own new entry, filed where the user chose. `lesson` names the
   * thread and the lesson proposal a saved lesson came from.
   */
  create(
    input: MemoryCreateInput,
    lesson?: MemoryLessonSource,
  ): Promise<MemorySaveOutcome> {
    return this.serialize(async () => {
      const invalid = this.refuseInvalid(USER, input);
      if (invalid) {
        return invalid;
      }
      const em = this.em.fork();
      const unknown =
        (await this.refuseUnknownProject(input.projectId, em)) ??
        (await this.refuseUnknownTeam(input.teamSlug ?? null, null));
      return (
        unknown ??
        this.writeRow(
          USER,
          input,
          placeOfInput(await this.onBaseTeam(input)),
          null,
          em,
          {
            viewer: null,
            lesson,
          },
        )
      );
    });
  }

  /**
   * A lesson a reflection filed with no human press, written into `place` as
   * an agent write: searchable at once, kept out of the memory index until
   * the user approves it, and pending while the user reviews agent writes. A
   * near duplicate of an active entry its thread could see (`viewer`) writes
   * nothing.
   */
  fileLesson(
    actor: Extract<MemoryActor, { kind: 'lesson' }>,
    input: MemoryText & { type: NonNullable<MemoryText['type']> },
    place: RunPlace,
    lesson: MemoryLessonSource,
    viewer: RunPlace,
  ): Promise<MemorySaveOutcome> {
    return this.serialize(async () => {
      const invalid = this.refuseInvalid(actor, input);
      if (invalid) {
        return invalid;
      }
      return this.writeRow(actor, input, place, null, this.em.fork(), {
        viewer,
        lesson,
      });
    });
  }

  /**
   * A refining lesson filed with no human press, applied to the active entry
   * it names (user decision 2026-12-08: an approved entry too, the user's
   * Undo standing): `refine` rewrites its text, `index` moves it into the
   * memory index. The entry keeps its writer and its place in the index. Not
   * applied while the user reviews agent writes, to an entry the index already
   * lists for `index`, or when the new text reads like another entry its
   * thread (`viewer`) sees.
   */
  applyLesson(
    actor: Extract<MemoryActor, { kind: 'lesson' }>,
    handle: string,
    change: MemoryLessonChange,
    viewer: RunPlace,
    scope: NonNullable<MemorySaveInput['scope']> = viewer.projectId !== null
      ? 'project'
      : viewer.teamSlug !== null
        ? 'team'
        : 'global',
  ): Promise<MemoryLessonApplied> {
    return this.serialize(async () => {
      if (this.underReview(actor)) {
        return notApplied('the user reviews agent writes');
      }
      const invalid =
        change.kind === 'refine'
          ? this.refuseInvalid(actor, change)
          : this.config.enabled
            ? null
            : refused('MEMORY_DISABLED', 'the user has turned memory off');
      if (invalid) {
        return notApplied(invalid.reason);
      }
      const em = this.em.fork();
      const row = await this.findVisible(handle, viewer, em);
      if (!row || row.status !== 'active') {
        return notApplied(`${handle} is not an active entry`);
      }
      const expected = instructionPlace(scope, viewer);
      if (!expected || !samePlace(expected, row)) {
        return notApplied(
          'the entry belongs to a different scope than the proposed lesson',
        );
      }
      if (change.kind === 'index' && indexable(row)) {
        return notApplied(`${handle} is already in the memory index`);
      }
      if (change.kind === 'index') {
        row.approvedAt = new Date();
        row.rev += 1;
        await em.flush();
        this.publish(row, 'approved');
        return { kind: 'applied', entry: toEntry(row), previous: null };
      }
      const duplicates = await this.nearDuplicates(
        change,
        [],
        placeOfInput(row),
        viewer,
        row,
        em,
      );
      if (duplicates.length > 0) {
        return notApplied(
          `${NEAR_DUPLICATE_PREFIX}${duplicates.map((dup) => memoryHandle(dup.handle)).join(', ')}`,
        );
      }
      const previous = { title: row.title, body: row.body };
      row.title = change.title.trim();
      row.body = change.body.trim();
      row.statesRule = true;
      markPaths(row);
      row.rev += 1;
      await em.flush();
      this.embeddings?.enqueue('memory', [row.id]);
      this.publish(row, 'updated');
      return { kind: 'applied', entry: toEntry(row), previous };
    });
  }

  /**
   * The user's Undo of a lesson's automatic rewrite: `previous` goes back on
   * the entry at the `rev` the rewrite left it at, its writer unchanged.
   */
  restoreText(
    id: string,
    rev: number,
    previous: NoteText,
  ): Promise<MemorySaveOutcome> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const row = await this.memories.getById(id, em);
      if (!row || row.status === 'forgotten') {
        return refused(
          'NOT_FOUND',
          row ? 'restore the entry before changing it' : `no memory ${id}`,
        );
      }
      if (row.rev !== rev) {
        return { kind: 'stale', current: toEntry(row) };
      }
      row.title = previous.title;
      row.body = previous.body;
      markPaths(row);
      row.rev += 1;
      await em.flush();
      this.embeddings?.enqueue('memory', [row.id]);
      this.publish(row, 'updated');
      return { kind: 'updated', entry: toEntry(row) };
    });
  }

  /**
   * The user's edit of an entry's text, type or scope at the `rev` it was read
   * at. Editing a pending entry makes it the user's own, so it is no longer
   * waiting on review; a forgotten one must be restored before it is edited.
   */
  edit(id: string, input: MemoryEdit): Promise<MemorySaveOutcome> {
    return this.serialize(async () => {
      const invalid = this.refuseInvalid(USER, input);
      if (invalid) {
        return invalid;
      }
      const em = this.em.fork();
      const row = await this.memories.getById(id, em);
      if (!row || row.status === 'forgotten') {
        return refused(
          'NOT_FOUND',
          row ? 'restore the entry before editing it' : `no memory ${id}`,
        );
      }
      if (input.rev !== row.rev) {
        return { kind: 'stale', current: toEntry(row) };
      }
      const unknown =
        (await this.refuseUnknownProject(input.projectId, em, row.projectId)) ??
        (await this.refuseUnknownTeam(input.teamSlug ?? null, row.teamSlug));
      return (
        unknown ??
        this.writeRow(
          USER,
          input,
          placeOfInput(await this.onBaseTeam(input)),
          row,
          em,
          {
            viewer: null,
          },
        )
      );
    });
  }

  /** The user's PATCH: a status change, or an edit of text and scope. */
  change(
    id: string,
    patch: MemoryPatch,
  ): Promise<MemorySaveOutcome | MemoryStatusOutcome> {
    if (patch.status !== undefined) {
      return this.setStatus(USER, id, patch.status, patch.from);
    }
    const { rev, title, body, type, projectId, teamSlug, notDuplicateOf } =
      patch;
    if (
      rev === undefined ||
      title === undefined ||
      body === undefined ||
      type === undefined ||
      projectId === undefined ||
      teamSlug === undefined
    ) {
      return Promise.resolve(
        refused(
          'INVALID_ENTRY',
          'an edit carries rev, title, body, type, projectId and teamSlug',
        ),
      );
    }
    return this.edit(id, {
      rev,
      title,
      body,
      type,
      projectId,
      teamSlug,
      notDuplicateOf,
    });
  }

  /** Forget every active and pending entry, each one restorable. */
  forgetAll(): Promise<MemoryForgetAll> {
    return this.serialize(async () => {
      const forgotten = await this.memories.forgetAll(
        new Date(),
        this.em.fork(),
      );
      if (forgotten > 0) {
        this.events.publish({
          memoryId: null,
          change: 'bulk',
          status: 'forgotten',
          projectId: null,
          teamSlug: null,
        });
      }
      return { forgotten };
    });
  }

  /**
   * Forget these entries as one cleanup batch, each restorable on its own or
   * with the batch. An entry already forgotten or gone, or one the user keeps
   * unless `includeKept` is set, is left as it is and named.
   */
  forgetBatch(
    ids: readonly string[],
    includeKept = false,
  ): Promise<MemoryForgetBatchResult> {
    return this.serialize(() =>
      this.forgetAsBatch(
        ids,
        new Date(),
        this.em.fork(),
        '',
        null,
        !includeKept,
      ),
    );
  }

  /**
   * Undo a cleanup: every entry still forgotten by it returns to its own
   * status. Undoing a merge also forgets the entry it wrote, found through the
   * sources it still holds.
   */
  restoreBatch(batchId: string): Promise<MemoryRestoreBatchResult> {
    return this.serialize(async () => {
      const now = new Date();
      const undone: Memory[] = [];
      const restored = await this.em.fork().transactional(async (tx) => {
        const merged = await this.memories.mergedInto(batchId, tx);
        const count = await this.memories.restoreBatch(batchId, now, tx);
        const writtenByMerge =
          merged.length === 0 ? [] : await this.memories.getByIds(merged, tx);
        for (const row of writtenByMerge) {
          if (applyStatus(row, 'forgotten', now) !== null) {
            row.rev += 1;
            undone.push(row);
          }
        }
        await tx.flush();
        return count;
      });
      for (const row of undone) {
        this.publish(row, 'forgotten');
      }
      if (restored > 0) {
        this.events.publish({
          memoryId: null,
          change: 'bulk',
          status: 'active',
          projectId: null,
          teamSlug: null,
          batchId,
        });
      }
      return { restored };
    });
  }

  /**
   * Write one new entry of the user's in place of several and forget those as
   * one cleanup batch, each linked to the new one. All or nothing: a refusal
   * of the new entry — a near-duplicate of a third entry the user did not
   * vouch past included — forgets nothing. The user saw and edited the whole text, so the new entry is the
   * user's own and reaches every run's index.
   */
  merge(input: MemoryMergeRequest): Promise<MemoryMergeOutcome> {
    return this.serialize(async () => {
      const invalid = this.refuseInvalid(USER, input);
      if (invalid) {
        return invalid;
      }
      const sourceIds = [...new Set(input.sourceIds)];
      if (sourceIds.length < 2) {
        return refused(
          'INVALID_ENTRY',
          'a merge takes at least two different entries',
        );
      }
      const em = this.em.fork();
      const sources = (await this.memories.getByIds(sourceIds, em)).filter(
        (row) => row.status === 'active' || row.status === 'pending',
      );
      if (sources.length !== sourceIds.length) {
        return refused('NOT_FOUND', MERGE_SOURCE_GONE);
      }
      const unknown =
        (await this.refuseUnknownProject(input.projectId, em)) ??
        (await this.refuseUnknownTeam(input.teamSlug ?? null, null));
      if (unknown) {
        return unknown;
      }
      const batchId = randomUUID();
      const text: MemoryText = {
        title: input.title,
        body: input.body,
        type: input.type,
        notDuplicateOf: [
          ...sources.map((row) => memoryHandle(row.handle)),
          ...(input.notDuplicateOf ?? []),
        ],
      };
      let written: Memory;
      try {
        written = await em.transactional(async (tx) => {
          const outcome = await this.writeRow(
            USER,
            text,
            placeOfInput(await this.onBaseTeam(input)),
            null,
            tx,
            { viewer: null, announce: false },
          );
          if (outcome.kind === 'updated') {
            throw new MergeRefused(
              refused('INVALID_ENTRY', 'a merge writes a new entry'),
            );
          }
          if (outcome.kind !== 'created') {
            throw new MergeRefused(outcome);
          }
          const taken = await this.memories.forgetBatch(
            sourceIds,
            batchId,
            new Date(),
            tx,
            outcome.entry.id,
          );
          if (taken.length !== sourceIds.length) {
            throw new MergeRefused(refused('NOT_FOUND', MERGE_SOURCE_GONE));
          }
          const row = await this.memories.getById(outcome.entry.id, tx);
          if (!row) {
            throw new MergeRefused(
              refused('NOT_FOUND', 'the merged entry was not written'),
            );
          }
          return row;
        });
      } catch (err) {
        if (err instanceof MergeRefused) {
          return err.outcome;
        }
        throw err;
      }
      this.publish(written, 'created');
      this.events.publish({
        memoryId: null,
        change: 'bulk',
        status: 'forgotten',
        projectId: null,
        teamSlug: null,
        batchId,
      });
      return {
        kind: 'merged',
        result: {
          entry: toEntry(written),
          batchId,
          forgotten: sources.map((row) => memoryHandle(row.handle)),
        },
      };
    });
  }

  /** Keep an active or pending entry out of the cleanup list, or stop keeping it. */
  setKept(id: string, kept: boolean): Promise<MemoryKeepResult | null> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const at = kept ? new Date() : null;
      if (!(await this.memories.setKept(id, at, em))) {
        return null;
      }
      const row = await this.memories.getById(id, em);
      if (row) {
        this.publish(row, 'updated');
      }
      return { id, keptAt: at?.toISOString() ?? null };
    });
  }

  /** Every active and pending entry as one Markdown document. */
  async exportMarkdown(now = new Date()): Promise<MemoryExport> {
    const em = this.em.fork();
    const rows = await this.memories.getAll(
      { status: { $in: ['active', 'pending'] } },
      { orderBy: { updatedAt: 'desc' } },
      em,
    );
    const projects = new Map(
      (await this.projects.getAll({}, undefined, em)).map((project) => [
        project.id,
        project.name,
      ]),
    );
    return {
      markdown: memoryExportMarkdown(rows.map(toEntry), projects, now),
      count: rows.length,
    };
  }

  /** Why a note could not be stored as an entry, or null when it could. */
  problemOf(note: Pick<MemorySaveInput, 'title' | 'body'>): string | null {
    return this.refuseInvalid(IMPORT_CHECK, note)?.reason ?? null;
  }

  /** Active and pending entries a run would see beside a note filed in `place` that say the same. */
  async similarTo(note: NoteText, place: RunPlace): Promise<Memory[]> {
    return this.nearDuplicates(note, [], place, null, null, this.em.fork());
  }

  /** What the active and pending imported entries say, each as `importedText`. */
  async importedTexts(
    em: EntityManager = this.em.fork(),
  ): Promise<Set<string>> {
    const rows = await this.memories.getAll(
      {
        sourceActor: 'import',
        status: { $in: ['active', 'pending'] },
      },
      { fields: ['title', 'body'] },
      em,
    );
    return new Set(rows.map((row) => importedText(row.title, row.body)));
  }

  /**
   * What the forgotten and the purged imported entries said, each as
   * `importedTextHash` — the preview's mark only: an import still writes a
   * ticked note again.
   */
  async forgottenImportedHashes(
    em: EntityManager = this.em.fork(),
  ): Promise<Set<string>> {
    const rows = await this.memories.getAll(
      { sourceActor: 'import', status: 'forgotten' },
      { fields: ['title', 'body'] },
      em,
    );
    return new Set([
      ...rows.map((row) => importedTextHash(row.title, row.body)),
      ...(await this.memories.purgedImportedHashes(em)),
    ]);
  }

  /**
   * Write the notes the user ticked in the import preview. Ticking one is the
   * user's review: each lands active and approved, past the near-duplicate
   * check the preview already showed, in one write announced as one `bulk`
   * change. A note whose text an active or pending imported entry already
   * holds is skipped, so a retried or repeated import writes it once.
   */
  importNotes(notes: readonly MemoryImportNote[]): Promise<MemoryImportResult> {
    return this.serialize(async () => {
      const em = this.em.fork();
      const projects = new Set(
        (await this.projects.getAll({}, undefined, em)).map((p) => p.id),
      );
      const held = await this.importedTexts(em);
      const skipped: MemoryImportResult['skipped'] = [];
      const now = new Date();
      const nextHandle = await this.memories.newHandles(em);
      let imported = 0;
      const written: string[] = [];
      for (const note of notes) {
        const actor: MemoryActor = {
          kind: 'import',
          importedFrom: note.importedFrom,
        };
        const refusal =
          this.refuseInvalid(actor, note) ??
          (note.projectId !== null && !projects.has(note.projectId)
            ? refused('NO_PROJECT', `no project ${note.projectId}`)
            : null);
        if (refusal) {
          skipped.push({ key: note.key, reason: refusal.reason });
          continue;
        }
        const text = importedText(note.title, note.body);
        if (held.has(text)) {
          skipped.push({ key: note.key, reason: 'already imported' });
          continue;
        }
        held.add(text);
        const row = new Memory();
        row.handle = nextHandle();
        row.title = note.title.trim();
        row.body = note.body.trim();
        markPaths(row);
        row.type = note.type;
        row.projectId = note.projectId;
        row.status = 'active';
        stampSource(row, actor);
        row.approvedAt = now;
        em.persist(row);
        written.push(row.id);
        imported += 1;
      }
      if (imported > 0) {
        await em.flush();
        this.embeddings?.enqueue('memory', written);
        this.events.publish({
          memoryId: null,
          change: 'bulk',
          status: 'active',
          projectId: null,
          teamSlug: null,
        });
      }
      return { imported, skipped };
    });
  }

  /**
   * Refuse filing an entry under a team the library does not hold. An entry
   * kept under a deleted team's slug can still be edited where it stands.
   */
  private async refuseUnknownTeam(
    teamSlug: string | null,
    current: string | null,
  ): Promise<Refusal | null> {
    if (
      teamSlug === null ||
      teamSlug === current ||
      this.teamPlace === null ||
      (await this.teamPlace(teamSlug)) !== null
    ) {
      return null;
    }
    return refused('NO_TEAM', `no team ${teamSlug}`);
  }

  /**
   * Refuse filing an entry under a project that is not there. An entry still
   * filed under a deleted project can be edited where it stands.
   */
  private async refuseUnknownProject(
    projectId: string | null,
    em: EntityManager,
    current: string | null = null,
  ): Promise<Refusal | null> {
    if (
      projectId === null ||
      projectId === current ||
      (await this.projects.getById(projectId, em))
    ) {
      return null;
    }
    return refused('NO_PROJECT', `no project ${projectId}`);
  }

  private async saveNow(
    actor: MemoryActor,
    input: MemorySaveInput,
    place: RunPlace,
  ): Promise<MemorySaveOutcome> {
    const invalid = this.refuseInvalid(actor, input);
    if (invalid) {
      return invalid;
    }
    if (await this.isReflection(actor)) {
      return refusedForReflection();
    }
    if (input.handle !== undefined && this.underReview(actor)) {
      return refused(
        'UNDER_REVIEW',
        'the user reviews agent writes, so agents can only add new entries — save yours as a new entry, or tell the user what should change',
      );
    }
    const em = this.em.fork();
    const existing =
      input.handle === undefined
        ? null
        : await this.findVisible(input.handle, place, em);
    if (input.handle !== undefined && !existing) {
      return refused(
        'NOT_FOUND',
        `no active memory ${input.handle} this run can see — search again`,
      );
    }
    if (existing && input.rev !== existing.rev) {
      return { kind: 'stale', current: toEntry(existing) };
    }
    const target = targetPlace(input, existing, place);
    if (target === undefined) {
      return input.scope === 'team'
        ? refused(
            'NO_TEAM',
            'this run is not a team run, so the entry cannot be filed under a team — save it with scope: project or global',
          )
        : refused(
            'NO_PROJECT',
            'this run works in no project, so the entry can only be global — save it with scope: global',
          );
    }
    if (existing && isAgent(actor) && !samePlace(existing, target)) {
      return refused(
        'INVALID_ENTRY',
        'An agent cannot move an existing entry to another scope. Update it in its own scope or ask the user to move it.',
      );
    }
    return this.writeRow(actor, input, target, existing, em, {
      viewer: place,
    });
  }

  private async writeRow(
    actor: MemoryActor,
    input: MemoryText,
    target: RunPlace,
    existing: Memory | null,
    em: EntityManager,
    { viewer, announce = true, lesson }: WriteOptions,
  ): Promise<MemorySaveOutcome> {
    const duplicates = await this.nearDuplicates(
      input,
      input.notDuplicateOf ?? [],
      target,
      viewer,
      existing,
      em,
    );
    const live = duplicates.filter((row) => row.status === 'active');
    // The user is the reviewer: an entry waiting on them never blocks them.
    const pending = isAgent(actor)
      ? duplicates.filter((row) => row.status === 'pending')
      : [];
    if (live.length > 0 || pending.length > 0) {
      return {
        kind: 'near_duplicate',
        candidates: live.map(toHit),
        pending: pending.map((row) => memoryHandle(row.handle)),
        updatable: !this.underReview(actor),
      };
    }
    const status = this.underReview(actor) ? 'pending' : 'active';
    const row = existing ?? new Memory();
    if (existing) {
      row.rev += 1;
    } else {
      row.handle = await this.memories.nextHandle(em);
    }
    row.title = input.title.trim();
    row.body = input.body.trim();
    markPaths(row);
    row.type = input.type ?? existing?.type ?? 'project';
    row.statesRule = input.isRule ?? existing?.statesRule ?? null;
    row.projectId = target.projectId;
    row.teamSlug = target.teamSlug;
    row.status = status;
    stampSource(row, actor, lesson);
    em.persist(row);
    await em.flush();
    this.embeddings?.enqueue('memory', [row.id]);
    if (announce) {
      this.publish(row, existing ? 'updated' : 'created');
    }
    return { kind: existing ? 'updated' : 'created', entry: toEntry(row) };
  }

  private async forgetNow(
    actor: MemoryActor,
    handle: string,
    reason: string,
    place: RunPlace,
  ): Promise<MemoryForgetOutcome> {
    if (isAgent(actor) && !this.config.enabled) {
      return refused('MEMORY_DISABLED', 'the user has turned memory off');
    }
    if (await this.isReflection(actor)) {
      return refusedForReflection();
    }
    if (this.underReview(actor)) {
      return refused(
        'UNDER_REVIEW',
        'the user reviews agent writes, so agents cannot forget entries — tell the user which entry is wrong and why',
      );
    }
    const trimmed = reason.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > MEMORY_FORGET_REASON_MAX_CHARS ||
      hasHiddenText(trimmed, false)
    ) {
      return refused(
        'INVALID_ENTRY',
        `the reason must be one line of 1–${MEMORY_FORGET_REASON_MAX_CHARS} characters`,
      );
    }
    if (redactSecrets(trimmed) !== trimmed) {
      return refused(
        'CONTAINS_SECRET',
        'the reason contains a secret geniro knows about; write it without one',
      );
    }
    const em = this.em.fork();
    const row = await this.findVisible(handle, place, em);
    if (!row) {
      return refused(
        'NOT_FOUND',
        `no active memory ${handle} this run can see`,
      );
    }
    row.statusBeforeForget = row.status;
    row.status = 'forgotten';
    row.forgetReason = trimmed;
    markForgotten(row, new Date());
    row.rev += 1;
    await em.flush();
    this.publish(row, 'forgotten');
    return { kind: 'forgotten', entry: toEntry(row) };
  }

  private refuseInvalid(
    actor: MemoryActor,
    input: Pick<MemorySaveInput, 'title' | 'body'>,
  ): Refusal | null {
    if (isAgent(actor) && !this.config.enabled) {
      return refused('MEMORY_DISABLED', 'the user has turned memory off');
    }
    const title = input.title.trim();
    const body = input.body.trim();
    const titleChars = [...title].length;
    if (titleChars > MEMORY_TITLE_MAX_CHARS) {
      return refused(
        'INVALID_ENTRY',
        overLimit('the title', titleChars, MEMORY_TITLE_MAX_CHARS),
      );
    }
    if (title.length === 0 || hasHiddenText(title, false)) {
      return refused(
        'INVALID_ENTRY',
        `the title must be one line of 1–${MEMORY_TITLE_MAX_CHARS} characters`,
      );
    }
    if (body.length === 0 || hasHiddenText(body, true)) {
      return refused(
        'INVALID_ENTRY',
        'the body must be non-empty text without control or invisible characters',
      );
    }
    const bytes = Buffer.byteLength(body, 'utf8');
    if (bytes > MEMORY_BODY_MAX_BYTES) {
      return refused(
        'INVALID_ENTRY',
        `the body is ${bytes} bytes; the limit is ${MEMORY_BODY_MAX_BYTES} — keep one fact per entry`,
      );
    }
    if (redactSecrets(title) !== title || redactSecrets(body) !== body) {
      return refused(
        'CONTAINS_SECRET',
        'the entry contains a secret geniro knows about; never store credentials in memory',
      );
    }
    return null;
  }

  get settings(): MemoryConfig {
    return this.config;
  }

  /** Why no agent may store this text here, or null when one may. */
  refusalOfAgent(text: Pick<MemorySaveInput, 'title' | 'body'>): string | null {
    return this.refuseInvalid(ANY_AGENT, text)?.reason ?? null;
  }

  /** What the marks of these entries lead to, inside the caller's own turn of {@link inOrder}. */
  settleMarks(
    memoryIds: readonly string[],
    em: EntityManager,
  ): Promise<number> {
    return this.applyMarks(memoryIds, new Date(), em);
  }

  /** Whether this writer's changes wait for the user's review. */
  private underReview(actor: MemoryActor): boolean {
    return isAgent(actor) && this.config.agentWrites === 'pending';
  }

  /** Tells of a write made inside {@link inOrder}. */
  announce(row: Memory, change: MemoryChange): void {
    if (change === 'created' || change === 'updated') {
      this.embeddings?.enqueue('memory', [row.id]);
    }
    this.publish(row, change);
  }

  private publish(row: Memory, change: MemoryChange): void {
    this.events.publish({
      memoryId: row.id,
      change,
      status: row.status,
      projectId: row.projectId,
      teamSlug: row.teamSlug,
    });
  }

  private async findVisible(
    handle: string,
    place: RunPlace,
    em: EntityManager,
  ): Promise<Memory | null> {
    const number = parseMemoryHandle(handle);
    if (number === null) {
      return null;
    }
    const [row] = await this.memories.getInScope(
      { statuses: ['active'], places: { visibleTo: place } },
      [number],
      em,
    );
    return row ?? null;
  }

  /**
   * Live entries that say the same as `text` among those a run sees beside an
   * entry filed in `target` — every scope for a global one, else global plus
   * that project or that team — within what `viewer` may see, minus the entry
   * being updated and the ones the writer vouched for.
   */
  private async nearDuplicates(
    text: NoteText,
    notDuplicateOf: readonly string[],
    target: RunPlace,
    viewer: RunPlace | null,
    existing: Memory | null,
    em: EntityManager,
  ): Promise<Memory[]> {
    const query = nearDuplicateCandidatesQuery(text);
    if (query === null) {
      return [];
    }
    const vouched = new Set(
      notDuplicateOf
        .map(parseMemoryHandle)
        .filter((n): n is number => n !== null),
    );
    const global = target.projectId === null && target.teamSlug === null;
    const seenBy = global ? viewer : target;
    const ids = await this.memories.matchIds(
      query,
      {
        statuses: ['active', 'pending'],
        places: seenBy === null ? { any: true } : { visibleTo: seenBy },
      },
      DUPLICATE_CANDIDATES,
      em,
    );
    return (await this.memories.getByIds(ids, em)).filter(
      (row) =>
        row.id !== existing?.id &&
        !vouched.has(row.handle) &&
        nearDuplicate(row, text),
    );
  }

  private async forgetAsBatch(
    ids: readonly string[],
    at: Date,
    em: EntityManager,
    batchPrefix = '',
    reason: string | null = null,
    spareKept = false,
  ): Promise<MemoryForgetBatchResult> {
    const wanted = [...new Set(ids)];
    const batchId = `${batchPrefix}${randomUUID()}`;
    const taken = new Set(
      await this.memories.forgetBatch(
        wanted,
        batchId,
        at,
        em,
        null,
        reason,
        spareKept,
      ),
    );
    const left = wanted.filter((id) => !taken.has(id));
    const known = new Map(
      (await this.memories.getByIds(left, em)).map((row) => [row.id, row]),
    );
    const skipped = left.map((id) => {
      const row = known.get(id);
      return {
        id,
        handle: row ? memoryHandle(row.handle) : null,
        reason:
          row === undefined
            ? 'no such entry'
            : row.status === 'forgotten'
              ? 'already forgotten'
              : 'kept by the user',
      };
    });
    if (taken.size === 0) {
      return { batchId: null, forgotten: 0, skipped };
    }
    this.events.publish({
      memoryId: null,
      change: 'bulk',
      status: 'forgotten',
      projectId: null,
      teamSlug: null,
      batchId,
    });
    return { batchId, forgotten: taken.size, skipped };
  }

  private async sweepColdQuietly(): Promise<void> {
    try {
      const result = await this.sweepCold();
      if (result !== null && result.forgotten > 0) {
        this.logger.log(
          `auto-forgot ${result.forgotten} cold memory entr${result.forgotten === 1 ? 'y' : 'ies'}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `memory auto-forget failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    try {
      const result = await this.sweepMarks();
      if (result !== null) {
        this.logger.log(
          `memory marks pass: forgot ${result.forgotten}, expired ${result.expired}, purged ${result.purged}, promoted ${result.promoted}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `memory marks pass failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Act on these entries' marks now: forget each one they condemn as a batch
   * of its own (unless switched off), and promote each auto lesson they
   * vouch for. Returns how many were forgotten.
   */
  private async applyMarks(
    memoryIds: readonly string[],
    now: Date,
    em: EntityManager,
  ): Promise<number> {
    const tallies = await this.marks.tallies(memoryIds, now, em);
    const forgotten = this.config.removeNotUseful
      ? await this.forgetByMarks(memoryIds, tallies, now, em)
      : 0;
    await this.promoteHelped(tallies, now, em);
    return forgotten;
  }

  private async forgetByMarks(
    memoryIds: readonly string[],
    tallies: ReadonlyMap<string, MemoryMarkTally>,
    now: Date,
    em: EntityManager,
  ): Promise<number> {
    const condemned = memoryIds.filter((id) => {
      const tally = tallies.get(id);
      return tally !== undefined && forgetsByMarks(tally);
    });
    if (condemned.length === 0) {
      return 0;
    }
    const titles = await this.marks.threadTitles(
      condemned.flatMap((id) =>
        tallies.get(id)!.notUsefulThreads.map((vote) => vote.threadId),
      ),
    );
    let forgotten = 0;
    for (const id of condemned) {
      const reason = marksForgetReason(
        tallies.get(id)!,
        (threadId) => titles.get(threadId) ?? null,
      );
      forgotten += (
        await this.forgetAsBatch(
          [id],
          now,
          em,
          MEMORY_MARKS_BATCH_PREFIX,
          reason,
        )
      ).forgotten;
    }
    return forgotten;
  }

  private async promoteHelped(
    tallies: ReadonlyMap<string, MemoryMarkTally>,
    now: Date,
    em: EntityManager,
  ): Promise<number> {
    const due = [...tallies]
      .filter(([, tally]) => promotesLesson(tally))
      .map(([id]) => id);
    const promoted = await this.memories.promote(due, now, em);
    for (const id of promoted) {
      this.events.publish({
        memoryId: id,
        change: 'updated',
        status: 'active',
        projectId: null,
        teamSlug: null,
      });
    }
    return promoted.length;
  }

  private async purgeNow(
    id: string,
    at: Date,
  ): Promise<MemoryPurgeResult | 'missing' | 'not-forgotten'> {
    const em = this.em.fork();
    const row = await this.memories.getById(id, em);
    if (!row) {
      return 'missing';
    }
    const hash =
      row.sourceActor === 'import'
        ? importedTextHash(row.title, row.body)
        : null;
    const purged = await em.transactional(async (tx) => {
      if (!(await this.memories.purge(id, hash, at, tx))) {
        return false;
      }
      await this.findings.deleteNaming(id, tx);
      await this.marks.deleteFor(id, tx);
      return true;
    });
    if (!purged) {
      return 'not-forgotten';
    }
    await this.embeddings?.deleteDocuments('memory', [id]);
    this.events.publish({
      memoryId: null,
      change: 'bulk',
      status: 'forgotten',
      projectId: row.projectId,
      teamSlug: row.teamSlug,
    });
    return { id, handle: memoryHandle(row.handle) };
  }

  /** Runs `work` alone among this memory's writes, as each of them runs. */
  inOrder<T>(work: () => Promise<T>): Promise<T> {
    return this.serialize(work);
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.writes.then(work, work);
    this.writes = next.catch(() => undefined);
    return next;
  }
}

/**
 * Whether an active entry may sit in a run's instructions: the user's own, an
 * import's, one the user approved, or an auto lesson agents' `helped` marks
 * promoted. An agent's unreviewed entry is reached
 * only through `memory_search`, a tool result framed as data — one an agent
 * was steered into saving must not speak in every later run's instructions.
 *
 * TWIN: `reachExpression` in `apps/daemon/src/v1/memory/dao/memory.dao.ts`.
 */
function indexable(row: Memory): boolean {
  return (
    row.status === 'active' &&
    (alwaysIndexed(row) || row.approvedAt !== null || row.promotedAt !== null)
  );
}

function alwaysIndexed(row: Memory): boolean {
  return row.sourceActor === 'user' || row.sourceActor === 'import';
}

/**
 * Move `row` to the user's chosen status and name what that did, or null when
 * it changes nothing. Forgetting keeps what the entry was, so a restore puts
 * it back there — a pending entry waits for review again — and approval stays
 * a press of its own.
 */
function applyStatus(
  row: Memory,
  status: MemoryUserStatus,
  now: Date,
): MemoryChange | null {
  if (status === 'forgotten') {
    if (row.status === 'forgotten') {
      return null;
    }
    row.statusBeforeForget = row.status;
    row.status = 'forgotten';
    markForgotten(row, now);
    return 'forgotten';
  }
  if (row.status === 'forgotten') {
    row.status = row.statusBeforeForget ?? 'active';
    row.statusBeforeForget = null;
    row.forgetReason = null;
    markRestored(row, now);
    return 'restored';
  }
  if (row.status === 'active' && row.approvedAt !== null) {
    return null;
  }
  row.status = 'active';
  row.approvedAt ??= now;
  return 'approved';
}

function isAgent(actor: MemoryActor): boolean {
  return (
    actor.kind === 'agent' ||
    actor.kind === 'analysis' ||
    actor.kind === 'lesson'
  );
}

function placeRank(row: Memory, place: RunPlace): number {
  if (place.teamSlug !== null && row.teamSlug === place.teamSlug) {
    return 0;
  }
  return place.projectId !== null && row.projectId === place.projectId ? 1 : 2;
}

function placeOfInput(input: {
  projectId: string | null;
  teamSlug?: string | null;
}): RunPlace {
  return { projectId: input.projectId, teamSlug: input.teamSlug ?? null };
}

function usedAt(row: Memory): number {
  return (row.lastUsedAt ?? row.updatedAt).getTime();
}

function refused(code: MemoryRefusalCode, reason: string): Refusal {
  return { kind: 'refused', code, reason };
}

function notApplied(reason: string): MemoryLessonApplied {
  return { kind: 'not_applied', reason };
}

/**
 * Where the entry is filed: the scope asked for, else where it already is,
 * else the writer's project, then team, then Global. Undefined when a project scope
 * was asked for by a writer with no project, or a team scope by a writer with
 * no team.
 */
function targetPlace(
  input: MemorySaveInput,
  existing: Memory | null,
  place: RunPlace,
): RunPlace | undefined {
  if (input.scope !== undefined) {
    return instructionPlace(input.scope, place);
  }
  if (existing) {
    return { projectId: existing.projectId, teamSlug: existing.teamSlug };
  }
  return instructionPlace(
    place.projectId !== null
      ? 'project'
      : place.teamSlug !== null
        ? 'team'
        : 'global',
    place,
  );
}

function refusedForReflection(): Refusal {
  return refused(
    'REFLECTION_READ_ONLY',
    'a lessons reflection proposes lessons with propose_lessons; the user saves them',
  );
}

/**
 * When a rule that forgot this row deletes it for good: agents' marks only
 * while that removal is switched on, the auto-lesson expiry always.
 */
function purgeAtOf(row: Memory, marksPurge: boolean): string | null {
  const batch = row.forgetBatchId;
  if (
    row.status !== 'forgotten' ||
    row.forgottenAt === null ||
    batch === null
  ) {
    return null;
  }
  const byRule =
    batch.startsWith(MEMORY_EXPIRED_LESSON_BATCH_PREFIX) ||
    (marksPurge && batch.startsWith(MEMORY_MARKS_BATCH_PREFIX));
  return byRule
    ? new Date(
        row.forgottenAt.getTime() + MEMORY_RULE_PURGE_AFTER_DAYS * DAY_MS,
      ).toISOString()
    : null;
}

export function toEntry(row: Memory): MemoryEntry {
  return entryOf(row, true);
}

/** {@link toEntry}, its purge date as the user's switch for removal by marks has it. */
export function entryOf(row: Memory, marksPurge: boolean): MemoryEntry {
  const source = {
    actor: row.sourceActor,
    agentKind: row.sourceAgentKind,
    model: row.sourceModel,
    runId: row.sourceRunId,
    importedFrom: row.sourceImportedFrom,
  };
  const approvedAt = row.approvedAt?.toISOString() ?? null;
  const promotedAt = row.promotedAt?.toISOString() ?? null;
  return {
    id: row.id,
    handle: memoryHandle(row.handle),
    title: row.title,
    body: row.body,
    type: row.type,
    projectId: row.projectId,
    teamSlug: row.teamSlug,
    status: row.status,
    rev: row.rev,
    source,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    approvedAt,
    promotedAt,
    indexed: indexable(row),
    forgetReason: row.forgetReason,
    purgeAt: purgeAtOf(row, marksPurge),
  };
}

function candidateOf(
  match: Pick<Memory, 'id' | 'handle' | 'projectId' | 'teamSlug'>,
  relevance: number,
): MemorySearchCandidate {
  return {
    id: match.id,
    handle: match.handle,
    relevance,
    projectId: match.projectId,
    teamSlug: match.teamSlug,
  };
}

/**
 * The excerpt is masked BEFORE it is cut: a secret registered after the entry
 * was saved could otherwise straddle the cut and leave as an unmasked prefix.
 */
function toHit(row: Memory): MemoryHit {
  const { body, ...rest } = toEntry(row);
  return { ...rest, excerpt: excerptOf(redactSecrets(body)) };
}
