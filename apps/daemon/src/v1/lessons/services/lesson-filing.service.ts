import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import type { AnalysisTurn } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { hasHiddenText } from '../../agents/utils/hidden-text';
import { instructionPlace } from '../../agents/utils/instruction-policy';
import { quoteIn } from '../../agents/utils/memory-check-prompt';
import { librarySlugOf } from '../../agents/utils/run-kind';
import { redactSecrets } from '../../diagnostics/utils/redact';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { placeKeyOf } from '../../knowledge/utils/knowledge-text';
import {
  type MemoryActor,
  memoryHandle,
  type MemoryReflectionEffect,
  type MemorySaveOutcome,
  parseMemoryHandle,
} from '../../memory/memory.types';
import { MemoryService } from '../../memory/services/memory.service';
import { memoryBodyOf } from '../../memory/utils/lesson-body';
import { nearDuplicate } from '../../memory/utils/memory-duplicates';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { AgentKind } from '../../runs/runs.types';
import { LessonProposalDao } from '../dao/lesson-proposal.dao';
import { LessonSegmentDao } from '../dao/lesson-segment.dao';
import { LessonProposal } from '../entity/lesson-proposal.entity';
import type { LessonSegment } from '../entity/lesson-segment.entity';
import {
  LESSON_EFFECT_REASON_MAX_CHARS,
  LESSON_EFFECTS_MAX,
  type LessonAutoApplied,
  type LessonDedup,
  type LessonEffect,
  type LessonOutcomePayload,
  type LessonPlaces,
  type LessonProposalCard,
  LESSONS_PER_REFLECTION_MAX,
  type LessonsFiled,
  type LessonSignalKind,
  type LessonsPayload,
  type LessonTarget,
} from '../lessons.types';
import { lessonPlacement } from '../utils/lesson-placement';
import { placesOfRun } from '../utils/lesson-places';
import { lessonTextProblems } from '../utils/lesson-text';
import { placesOf } from './lesson-proposal.service';
import { LessonRowWriter } from './lesson-row.writer';
import { LessonsConfigService } from './lessons-config.service';
import { LessonsEventBus } from './lessons-events.bus';

interface ReflectionFacts {
  id: string;
  agentKind: AgentKind | null;
  model: string | null;
}

/** One lesson as `propose_lessons` hands it over, already shape-checked. */
export interface ProposedLesson {
  title: string;
  rule: string;
  why: string;
  signalKind: LessonSignalKind;
  evidence: { seq: number; quote: string };
  target: LessonTarget;
  dedup: LessonDedup;
}

/** What a reflection saw one memory entry do, as `propose_lessons` hands it over. */
export interface ProposedEffect {
  handle: string;
  effect: LessonEffect;
  seq: number;
  reason: string;
}

const MARK_OF_EFFECT: Record<LessonEffect, MemoryReflectionEffect['verdict']> =
  {
    followed: 'helped',
    misled: 'misleading',
    broken: 'broken',
  };

export type LessonRefusalCode =
  | 'NOT_A_REFLECTION'
  | 'ALREADY_FILED'
  | 'SOURCE_GONE'
  | 'TOO_MANY'
  | 'TOO_LONG'
  | 'EVIDENCE_OUT_OF_SEGMENT'
  | 'QUOTE_NOT_FOUND'
  | 'CONTAINS_SECRET'
  | 'UNKNOWN_HANDLE'
  | 'NOT_SEEN'
  | 'NEAR_DUPLICATE'
  | 'NO_PLACE_FOR_TARGET'
  | 'UNKNOWN_MEMBER'
  | 'UNKNOWN_DOCUMENT'
  | 'HIDDEN_TEXT';

export type LessonFiled =
  | { status: 'recorded'; count: number }
  | {
      status: 'refused';
      problems: { code: LessonRefusalCode; reason: string }[];
    };

/** The model behind a check, as a lessons card's footer names it. */
export interface LessonCheckFacts {
  runId: string;
  agentKind: AgentKind;
  model: string | null;
}

/** Hands proposals to the second-model check; registered by `LessonCheckService`. */
export type LessonCheckStarter = (
  segment: LessonSegment,
  proposals: readonly LessonProposal[],
) => Promise<void>;

/**
 * Where `propose_lessons` lands: checks every lesson against the stretch the
 * reflection was started on, records the proposals and moves the thread's
 * watermark. Nothing is recorded unless every lesson passes, so the model
 * corrects and sends the whole set again.
 *
 * Then each lesson is filed into shared memory at once, as a `lesson` write
 * (searchable, outside the memory index until approved) — or, with "Check
 * found lessons with" set, held until the second model's verdicts. The
 * lessons card and an outcome row per lesson go into the thread last. An
 * automatic reflection that found nothing writes no card.
 */
@Injectable()
export class LessonFilingService {
  private readonly logger = new Logger(LessonFilingService.name);
  private checkStarter: LessonCheckStarter | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly memory: MemoryService,
    private readonly projectScope: ProjectScopeService,
    private readonly segments: LessonSegmentDao,
    private readonly proposals: LessonProposalDao,
    private readonly rows: LessonRowWriter,
    private readonly config: LessonsConfigService,
    private readonly events: LessonsEventBus,
    private readonly knowledge: KnowledgeService,
  ) {}

  private stopApplyingWaiting: (() => void) | null = null;

  onModuleInit(): void {
    this.stopApplyingWaiting = this.memory.onConfigured(() => {
      void this.applyWaiting().catch((error: unknown) => {
        this.logger.warn(
          `waiting lessons not applied: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  }

  onModuleDestroy(): void {
    this.stopApplyingWaiting?.();
    this.stopApplyingWaiting = null;
  }

  /**
   * Lessons still waiting on a card that refine an entry, or were broken again
   * for it, applied as a new reflection's are (user decision 2026-12-08), each
   * with its outcome row in its thread. Lessons for instructions, knowledge or
   * a new entry keep waiting.
   */
  async applyWaiting(): Promise<number> {
    const em = this.em.fork();
    let applied = 0;
    for (const row of await this.proposals.getAll(
      { status: 'proposed' },
      undefined,
      em,
    )) {
      const target = JSON.parse(row.target) as LessonTarget;
      const dedup = JSON.parse(row.dedup) as LessonDedup;
      if (
        target.kind !== 'memory' ||
        dedup.reviewReason !== undefined ||
        dedup.handle === null ||
        (dedup.verdict !== 'refines' && dedup.verdict !== 'broken_again')
      ) {
        continue;
      }
      const reflection = await this.runDao.getById(row.reflectionRunId, em);
      const outcome = await this.applyToNote(
        row,
        dedup.handle,
        dedup.verdict,
        reflection,
        target.scope,
      );
      if (outcome === null) {
        continue;
      }
      await this.proposals.updateById(
        row.id,
        {
          status: row.status,
          resultRef: row.resultRef,
          decidedAt: row.decidedAt,
          autoApplied: row.autoApplied,
        },
        em,
      );
      if ((await this.runDao.getById(row.sourceRunId, em)) !== null) {
        await this.rows.write(row.sourceRunId, {
          kind: 'lesson_outcome',
          payload: outcome,
        });
      }
      this.events.publishChanged(row.sourceRunId);
      applied += 1;
    }
    return applied;
  }

  /** Register the check; the returned function unregisters it. */
  useCheck(starter: LessonCheckStarter): () => void {
    this.checkStarter = starter;
    return () => {
      if (this.checkStarter === starter) {
        this.checkStarter = null;
      }
    };
  }

  async file(
    turn: AnalysisTurn,
    lessons: readonly ProposedLesson[],
    effects: readonly ProposedEffect[] = [],
  ): Promise<LessonFiled> {
    if (turn.purpose !== 'lessons') {
      return refusedWith(
        'NOT_A_REFLECTION',
        'only a lessons reflection files lessons',
      );
    }
    const em = this.em.fork();
    const segment = await this.segments.ofReflection(turn.analysisRunId, em);
    if (segment === null) {
      return refusedWith(
        'NOT_A_REFLECTION',
        'this reflection was started on no stretch of the thread',
      );
    }
    if (segment.status !== 'reflecting') {
      return refusedWith(
        'ALREADY_FILED',
        'this reflection has already filed its lessons',
      );
    }
    const source = await this.runDao.getById(turn.sourceRunId, em);
    if (source === null) {
      return refusedWith('SOURCE_GONE', 'the thread has been deleted');
    }
    if (lessons.length > LESSONS_PER_REFLECTION_MAX) {
      return refusedWith(
        'TOO_MANY',
        `at most ${LESSONS_PER_REFLECTION_MAX} lessons — keep the ones with the hardest signals`,
      );
    }
    const project = await this.projectScope.projectOfRun(source);
    const place = {
      projectId: project?.id ?? null,
      teamSlug: librarySlugOf(source.teamId),
    };
    const places = placesOfRun(place, source, project?.teamSlug);
    const visible = await this.memory.listVisible(place);
    const seen = new Set(
      effects.length === 0
        ? []
        : (await this.memory.seenEntries(source.id, place, visible.length)).map(
            (entry) => entry.id,
          ),
    );
    const problems: { code: LessonRefusalCode; reason: string }[] = [];
    for (const [index, lesson] of lessons.entries()) {
      const at = `lessons[${index}]`;
      for (const problem of lessonTextProblems(lesson)) {
        problems.push({
          code: problem.code,
          reason: `${at}: ${problem.reason}`,
        });
      }
      const misplaced = await this.targetProblem(lesson.target, places);
      if (misplaced !== null) {
        problems.push({
          code: misplaced.code,
          reason: `${at}: ${misplaced.reason}`,
        });
      }
      const { seq, quote } = lesson.evidence;
      if (seq <= segment.fromSeq || seq > segment.toSeq) {
        problems.push({
          code: 'EVIDENCE_OUT_OF_SEGMENT',
          reason: `${at}: seq ${seq} is outside this reflection's stretch — after ${segment.fromSeq} up to ${segment.toSeq}`,
        });
      } else if (!quoteIn(quote, await this.itemText(source.id, seq, em))) {
        problems.push({
          code: 'QUOTE_NOT_FOUND',
          reason: `${at}: the quote is not in row ${seq} — copy 8–200 characters of it exactly (view=item seq=${seq})`,
        });
      }
      const handle = lesson.dedup.handle;
      const named = handle === null ? null : parseMemoryHandle(handle);
      if (
        lesson.dedup.verdict !== 'new' &&
        (named === null ||
          !visible.some((entry) => entry.handle === memoryHandle(named)))
      ) {
        problems.push({
          code: 'UNKNOWN_HANDLE',
          reason: `${at}: ${lesson.dedup.verdict} names ${handle ?? 'no entry'}, which is not an active memory entry this thread's agents can see`,
        });
      }
      const same = visible.find((entry) =>
        nearDuplicate(entry, { title: lesson.title, body: lesson.rule }),
      );
      if (same !== undefined && lesson.dedup.verdict === 'new') {
        problems.push({
          code: 'NEAR_DUPLICATE',
          reason: `${at}: ${same.handle} already says this — drop the lesson, or mark it refines ${same.handle} if yours says it better`,
        });
      }
    }
    if (effects.length > LESSON_EFFECTS_MAX) {
      problems.push({
        code: 'TOO_MANY',
        reason: `effects: at most ${LESSON_EFFECTS_MAX} — keep the clearest`,
      });
    }
    const marks: (MemoryReflectionEffect & { memoryId: string })[] = [];
    for (const [index, effect] of effects.entries()) {
      const at = `effects[${index}]`;
      const reason = effect.reason.trim();
      if (
        reason.length === 0 ||
        reason.length > LESSON_EFFECT_REASON_MAX_CHARS
      ) {
        problems.push({
          code: 'TOO_LONG',
          reason: `${at}: the reason must be 1–${LESSON_EFFECT_REASON_MAX_CHARS} characters`,
        });
      } else if (hasHiddenText(reason, false)) {
        problems.push({
          code: 'HIDDEN_TEXT',
          reason: `${at}: the reason must be one line of plain text`,
        });
      } else if (redactSecrets(reason) !== reason) {
        problems.push({
          code: 'CONTAINS_SECRET',
          reason: `${at}: the reason contains a secret; write it without one`,
        });
      }
      if (effect.seq <= segment.fromSeq || effect.seq > segment.toSeq) {
        problems.push({
          code: 'EVIDENCE_OUT_OF_SEGMENT',
          reason: `${at}: seq ${effect.seq} is outside this reflection's stretch — after ${segment.fromSeq} up to ${segment.toSeq}`,
        });
      }
      const number = parseMemoryHandle(effect.handle);
      const entry =
        number === null
          ? undefined
          : visible.find(
              (candidate) => candidate.handle === memoryHandle(number),
            );
      if (entry === undefined) {
        problems.push({
          code: 'UNKNOWN_HANDLE',
          reason: `${at}: ${effect.handle} is not an active memory entry this thread's agents can see`,
        });
        continue;
      }
      if (!seen.has(entry.id)) {
        problems.push({
          code: 'NOT_SEEN',
          reason: `${at}: ${entry.handle} was neither in this thread's memory index nor returned by its memory_read — report only entries your brief lists`,
        });
        continue;
      }
      marks.push({
        memoryId: entry.id,
        handle: entry.handle,
        verdict: MARK_OF_EFFECT[effect.effect],
        reason,
        evidenceSeq: effect.seq,
      });
    }
    if (problems.length > 0) {
      return { status: 'refused', problems };
    }
    const checking =
      lessons.length > 0 &&
      this.checkStarter !== null &&
      this.config.checkPlace(null, null) !== null;
    const placement = lessonPlacement(
      source,
      this.knowledge.enabled && lessons.length > 0
        ? await this.knowledge.visibleHeads(place, em)
        : [],
    );
    const rows = lessons.map((lesson) => {
      const reviewReason = placement(lesson.title, lesson.rule);
      return Object.assign(new LessonProposal(), {
        sourceRunId: source.id,
        sourceTitle: source.title,
        reflectionRunId: turn.analysisRunId,
        segmentId: segment.id,
        projectId: place.projectId,
        teamSlug: place.teamSlug,
        title: lesson.title.trim(),
        rule: lesson.rule.trim(),
        why: lesson.why.trim(),
        signalKind: lesson.signalKind,
        evidenceSeq: lesson.evidence.seq,
        evidenceQuote: lesson.evidence.quote,
        target: JSON.stringify(lesson.target),
        dedup: JSON.stringify({
          ...lesson.dedup,
          ...(reviewReason ? { reviewReason } : {}),
        }),
        places: JSON.stringify(places),
        status: checking ? ('checking' as const) : ('proposed' as const),
      });
    });
    const status =
      rows.length === 0 ? 'empty' : checking ? 'checking' : 'reflected';
    await em.transactional(async (tx) => {
      for (const row of rows) {
        tx.persist(row);
      }
      await this.segments.updateById(
        segment.id,
        { status, leaseUntil: checking ? segment.leaseUntil : null },
        tx,
      );
      if ((source.reflectedThroughSeq ?? -1) < segment.toSeq) {
        await this.runDao.updateById(
          source.id,
          { reflectedThroughSeq: segment.toSeq },
          tx,
        );
      }
    });
    if (marks.length > 0) {
      await this.recordEffects(turn.analysisRunId, source.id, marks);
    }
    if (rows.length === 0) {
      if (segment.closedBy === 'manual') {
        await this.writeCard(
          segment,
          turn.analysisRunId,
          rows,
          null,
          NOTHING_FILED,
        );
      } else {
        this.events.publishChanged(source.id);
      }
      return { status: 'recorded', count: 0 };
    }
    if (checking) {
      this.events.publishChanged(source.id);
      await this.checkStarter!(
        Object.assign(segment, { status: 'checking' as const }),
        rows,
      );
      return { status: 'recorded', count: rows.length };
    }
    await this.deliver(segment, rows, null);
    return { status: 'recorded', count: rows.length };
  }

  /**
   * The effects as the thread's marks. The lessons are already recorded, so a
   * failed write costs only the marks, never the card or the filing.
   */
  private async recordEffects(
    reflectionRunId: string,
    threadId: string,
    marks: readonly (MemoryReflectionEffect & { memoryId: string })[],
  ): Promise<void> {
    try {
      const reflection = await this.runDao.getById(
        reflectionRunId,
        this.em.fork(),
      );
      await this.memory.markByReflection(
        {
          kind: 'lesson',
          runId: reflectionRunId,
          agentKind: reflection?.agentKind ?? null,
          model: reflection?.model ?? null,
        },
        threadId,
        marks,
      );
    } catch (error) {
      this.logger.warn(
        `reflection marks not recorded for ${threadId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * File every proposal still to file into memory, then put the lessons card
   * and the outcome rows into the thread and end the stretch `reflected`.
   * Proposals the check dropped are on the card with their reason.
   */
  async deliver(
    segment: LessonSegment,
    rows: readonly LessonProposal[],
    check: LessonCheckFacts | null,
  ): Promise<void> {
    const em = this.em.fork();
    const reflection =
      rows[0] === undefined
        ? null
        : await this.runDao.getById(rows[0].reflectionRunId, em);
    const rewritten = rows.find((row) => row.checkVerdict === 'rewrite');
    if (rewritten) {
      const source = await this.runDao.getById(segment.runId, em);
      const placement =
        source &&
        lessonPlacement(
          source,
          this.knowledge.enabled
            ? await this.knowledge.visibleHeads(
                {
                  projectId: rewritten.projectId,
                  teamSlug: rewritten.teamSlug,
                },
                em,
              )
            : [],
        );
      for (const row of rows) {
        if (row.checkVerdict !== 'rewrite') {
          continue;
        }
        const reviewReason = placement
          ? placement(row.title, row.rule)
          : 'The source thread is unavailable. Check the destination before saving.';
        if (reviewReason) {
          row.dedup = JSON.stringify({
            ...(JSON.parse(row.dedup) as LessonDedup),
            reviewReason,
          });
        }
      }
    }
    const outcomes: LessonOutcomePayload[] = [];
    for (const row of rows) {
      if (row.status === 'dropped_by_check') {
        outcomes.push(
          outcomeOf(row, 'dropped_by_check', null, row.checkReason),
        );
        continue;
      }
      const outcome = await this.fileOne(row, reflection);
      if (outcome !== null) {
        outcomes.push(outcome);
      }
    }
    for (const row of rows) {
      await this.proposals.updateById(
        row.id,
        {
          status: row.status,
          resultRef: row.resultRef,
          title: row.title,
          rule: row.rule,
          dedup: row.dedup,
          decidedAt: row.decidedAt,
          autoApplied: row.autoApplied,
        },
        em,
      );
    }
    await this.segments.updateById(
      segment.id,
      { status: 'reflected', leaseUntil: null },
      em,
    );
    await this.writeCard(
      segment,
      rows[0]?.reflectionRunId ?? '',
      rows,
      check,
      filedOf(rows, outcomes),
    );
    for (const outcome of outcomes) {
      await this.rows.write(segment.runId, {
        kind: 'lesson_outcome',
        payload: outcome,
      });
    }
  }

  /**
   * The check could not judge the lessons: they wait on the card for the
   * user's Save or Reject, as in a reflection without a check.
   */
  async deliverUnchecked(
    segment: LessonSegment,
    rows: readonly LessonProposal[],
    check: LessonCheckFacts | null,
    reason: string,
  ): Promise<void> {
    const em = this.em.fork();
    for (const row of rows) {
      row.status = 'check_failed';
      await this.proposals.updateById(row.id, { status: 'check_failed' }, em);
    }
    await this.segments.updateById(
      segment.id,
      { status: 'reflected', leaseUntil: null, failReason: reason },
      em,
    );
    await this.writeCard(
      segment,
      rows[0]?.reflectionRunId ?? '',
      rows,
      check,
      filedOf(rows, []),
    );
  }

  private async fileOne(
    row: LessonProposal,
    reflection: ReflectionFacts | null,
  ): Promise<LessonOutcomePayload | null> {
    const target = JSON.parse(row.target) as LessonTarget;
    const dedup = JSON.parse(row.dedup) as LessonDedup;
    if (dedup.reviewReason !== undefined) {
      row.status = 'proposed';
      return null;
    }
    if (
      target.kind === 'memory' &&
      dedup.handle !== null &&
      (dedup.verdict === 'refines' || dedup.verdict === 'broken_again')
    ) {
      return this.applyToNote(
        row,
        dedup.handle,
        dedup.verdict,
        reflection,
        target.scope,
      );
    }
    if (target.kind !== 'memory' || dedup.verdict !== 'new') {
      row.status = 'proposed';
      return null;
    }
    const place = instructionPlace(target.scope, {
      projectId: row.projectId,
      teamSlug: row.teamSlug,
    });
    if (place === undefined) {
      row.status = 'proposed';
      return null;
    }
    const saved: MemorySaveOutcome = await this.memory.fileLesson(
      lessonActorOf(row, reflection),
      {
        title: row.title,
        body: memoryBodyOf(row, row.rule),
        type: target.type,
      },
      place,
      { sourceRunId: row.sourceRunId, proposalId: row.id },
      { projectId: row.projectId, teamSlug: row.teamSlug },
    );
    if (saved.kind === 'created' || saved.kind === 'updated') {
      row.status = 'saved';
      row.resultRef = saved.entry.handle;
      row.decidedAt = new Date();
      return outcomeOf(
        row,
        saved.entry.status === 'pending' ? 'pending' : 'saved',
        saved.entry.handle,
        null,
      );
    }
    if (saved.kind === 'near_duplicate') {
      const handle = saved.candidates[0]?.handle ?? saved.pending[0] ?? null;
      row.status = 'skipped_duplicate';
      row.resultRef = handle;
      row.decidedAt = new Date();
      return outcomeOf(
        row,
        'skipped_duplicate',
        handle,
        handle === null ? null : `${handle} already says this`,
      );
    }
    row.status = 'proposed';
    return null;
  }

  /**
   * A lesson that refines, or was broken again for, an active memory entry —
   * an approved one or the user's own included: the entry takes its text, or
   * moves into the memory index, with no press. Anything that stops it leaves
   * the lesson waiting.
   */
  private async applyToNote(
    row: LessonProposal,
    handle: string,
    verdict: 'refines' | 'broken_again',
    reflection: ReflectionFacts | null,
    scope: Extract<LessonTarget, { kind: 'memory' }>['scope'],
  ): Promise<LessonOutcomePayload | null> {
    const applied = await this.memory.applyLesson(
      lessonActorOf(row, reflection),
      handle,
      verdict === 'refines'
        ? {
            kind: 'refine',
            title: row.title,
            body: memoryBodyOf(row, row.rule),
          }
        : { kind: 'index' },
      { projectId: row.projectId, teamSlug: row.teamSlug },
      scope,
    );
    if (applied.kind !== 'applied') {
      row.status = 'proposed';
      return null;
    }
    const record: LessonAutoApplied =
      applied.previous === null
        ? { kind: 'indexed', rev: applied.entry.rev }
        : {
            kind: 'refined',
            rev: applied.entry.rev,
            previous: applied.previous,
          };
    row.status = 'saved';
    row.resultRef = applied.entry.handle;
    row.decidedAt = new Date();
    row.autoApplied = JSON.stringify(record);
    return outcomeOf(row, 'saved', applied.entry.handle, null);
  }

  private async writeCard(
    segment: LessonSegment,
    reflectionRunId: string,
    rows: readonly LessonProposal[],
    check: LessonCheckFacts | null,
    filed: LessonsFiled,
  ): Promise<void> {
    const em = this.em.fork();
    const reflection = await this.runDao.getById(reflectionRunId, em);
    const source = await this.runDao.getById(segment.runId, em);
    const project =
      source === null ? null : await this.projectScope.projectOfRun(source);
    const payload: LessonsPayload = {
      reflectionRunId,
      segmentId: segment.id,
      fromSeq: segment.fromSeq,
      toSeq: segment.toSeq,
      agentKind: reflection?.agentKind ?? AgentKind.Claude,
      model: reflection?.model ?? null,
      proposals: rows.map(cardOf),
      places:
        rows[0] === undefined
          ? placesOfRun(
              {
                projectId: project?.id ?? null,
                teamSlug: librarySlugOf(source?.teamId ?? null),
              },
              source,
              project?.teamSlug,
            )
          : placesOf(rows[0]),
      check,
    };
    await this.rows.write(segment.runId, { kind: 'lessons', payload }, filed);
  }

  /** Why the thread has no place for a lesson's target, or null when it has. */
  private async targetProblem(
    target: LessonTarget,
    places: LessonPlaces,
  ): Promise<{ code: LessonRefusalCode; reason: string } | null> {
    const missing = (reason: string) => ({
      code: 'NO_PLACE_FOR_TARGET' as const,
      reason,
    });
    if (target.kind === 'memory') {
      return null;
    }
    if (target.kind === 'team_instructions') {
      return places.team ? null : missing('No library team owns this run.');
    }
    if (target.kind === 'overlay_instructions' && !places.overlay) {
      return missing('This project does not use this team as its default.');
    }
    if (
      target.kind === 'member_instructions' ||
      target.kind === 'overlay_instructions'
    ) {
      if (target.memberId === undefined) {
        return null;
      }
      if (!places.team) {
        return {
          code: 'NO_PLACE_FOR_TARGET',
          reason: 'This thread is not a team run. Omit the lesson.',
        };
      }
      return places.members.some(({ id }) => id === target.memberId)
        ? null
        : {
            code: 'UNKNOWN_MEMBER',
            reason: `${target.memberId} is not a member of this team run — its members are ${places.members.map(({ id }) => id).join(', ') || 'unreadable'}`,
          };
    }
    const place = instructionPlace(
      target.kind === 'knowledge' ? (target.place ?? 'project') : 'project',
      { projectId: places.projectId, teamSlug: places.teamSlug ?? null },
    );
    if (!place) {
      return missing(
        'No matching place for this lesson. Do not substitute global memory.',
      );
    }
    if (target.kind === 'knowledge' && target.handle !== null) {
      const { documents } = await this.knowledge.list({
        place: [placeKeyOf(place)],
        handle: target.handle,
        status: 'active',
        limit: 1,
      });
      if (documents.length === 0) {
        return {
          code: 'UNKNOWN_DOCUMENT',
          reason: `no active document ${target.handle} in that place — choose an existing handle there or null for a new document`,
        };
      }
    }
    return null;
  }

  private async itemText(
    runId: string,
    seq: number,
    em: EntityManager,
  ): Promise<string> {
    const [item] = await this.itemDao.analysisPage(
      runId,
      { afterSeq: seq - 1, maxSeq: seq, limit: 1 },
      em,
    );
    return item === undefined ? '' : textOfPayload(item.payload);
  }
}

const NOTHING_FILED: LessonsFiled = { saved: 0, waiting: 0 };

function filedOf(
  rows: readonly LessonProposal[],
  outcomes: readonly LessonOutcomePayload[],
): LessonsFiled {
  return {
    saved: outcomes.filter(({ status }) => status === 'saved').length,
    waiting:
      rows.filter(
        ({ status }) => status === 'proposed' || status === 'check_failed',
      ).length + outcomes.filter(({ status }) => status === 'pending').length,
  };
}

function refusedWith(code: LessonRefusalCode, reason: string): LessonFiled {
  return { status: 'refused', problems: [{ code, reason }] };
}

function lessonActorOf(
  row: LessonProposal,
  reflection: ReflectionFacts | null,
): Extract<MemoryActor, { kind: 'lesson' }> {
  return {
    kind: 'lesson',
    runId: row.reflectionRunId,
    agentKind: reflection?.agentKind ?? null,
    model: reflection?.model ?? null,
  };
}

function outcomeOf(
  row: LessonProposal,
  status: LessonOutcomePayload['status'],
  memoryHandle: string | null,
  reason: string | null,
): LessonOutcomePayload {
  return {
    proposalId: row.id,
    status,
    by: 'auto',
    title: row.title,
    rule: row.rule,
    target: JSON.parse(row.target) as LessonTarget,
    memoryHandle,
    resultRef: memoryHandle,
    reason,
  };
}

function cardOf(row: LessonProposal): LessonProposalCard {
  return {
    id: row.id,
    title: row.title,
    rule: row.rule,
    why: row.why,
    signalKind: row.signalKind,
    evidence: { seq: row.evidenceSeq, quote: row.evidenceQuote },
    target: JSON.parse(row.target) as LessonTarget,
    dedup: JSON.parse(row.dedup) as LessonDedup,
  };
}

/** Every string a stored payload holds, one per line — what a quote is looked for in. */
export function textOfPayload(payload: string): string {
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    return payload;
  }
  const strings: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === 'string') {
      strings.push(node);
    } else if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (typeof node === 'object' && node !== null) {
      Object.values(node).forEach(walk);
    }
  };
  walk(value);
  return strings.join('\n');
}
