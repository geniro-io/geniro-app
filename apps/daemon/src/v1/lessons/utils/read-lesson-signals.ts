import type { EntityManager } from '@mikro-orm/sqlite';

import type { AgentFlagDao } from '../../agents/dao/agent-flag.dao';
import type { GoalDao } from '../../agents/dao/goal.dao';
import type { ItemDao } from '../../agents/dao/item.dao';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { parseJsonColumn, payloadString } from '../../agents/utils/json-util';
import type { LessonSignal } from '../lessons.types';
import {
  LESSON_SIGNAL_ITEM_KINDS,
  type LessonSignalDisagreement,
  LessonSignalFold,
  type LessonSignalGoal,
  UNMET_GOAL_STATUSES,
} from './lesson-signals.fold';

const SIGNAL_PAGE_SIZE = 500;

/** The stores a stretch's signals are read from. */
export interface LessonSignalSources {
  itemDao: ItemDao;
  goalDao: GoalDao;
  flagDao: AgentFlagDao;
}

/** The learning signals of a run after `afterSeq`, up to and including `maxSeq`, paged off the store. */
export async function readLessonSignals(
  sources: LessonSignalSources,
  runId: string,
  afterSeq: number,
  maxSeq: number,
  em: EntityManager,
): Promise<LessonSignal[]> {
  const slice = eventLoopSlicer();
  const fold = new LessonSignalFold();
  let cursor = afterSeq;
  for (;;) {
    const page = await sources.itemDao.analysisPage(
      runId,
      {
        afterSeq: cursor,
        maxSeq,
        limit: SIGNAL_PAGE_SIZE,
        kinds: LESSON_SIGNAL_ITEM_KINDS,
      },
      em,
    );
    fold.add(page);
    if (page.length < SIGNAL_PAGE_SIZE) {
      break;
    }
    cursor = page[page.length - 1]!.seq;
    await slice();
  }
  return fold.finish(
    await placeUnmetGoals(sources, runId, afterSeq, maxSeq, em),
    await placeDisagreements(sources, runId, afterSeq, maxSeq, em),
  );
}

/**
 * Each disagreement an agent flagged inside the stretch, at the user's own
 * message it answers and in their words: a flag is raised on whatever row was
 * newest then. At the flag's row, in the agent's words, when the stretch holds
 * no such message.
 */
async function placeDisagreements(
  { itemDao, flagDao }: LessonSignalSources,
  runId: string,
  afterSeq: number,
  maxSeq: number,
  em: EntityManager,
): Promise<LessonSignalDisagreement[]> {
  const placed = new Map<number, LessonSignalDisagreement>();
  for (const flag of await flagDao.forRun(runId, maxSeq, em)) {
    if (flag.cost !== 'disagreement' || flag.seq <= afterSeq) {
      continue;
    }
    const said = await itemDao.userMessageBefore(
      runId,
      { afterSeq, throughSeq: flag.seq, callId: flag.callId },
      em,
    );
    const words =
      said === null
        ? null
        : payloadString(parseJsonColumn(said.payload), 'text');
    const seq = said?.seq ?? flag.seq;
    placed.set(seq, { seq, text: words || flag.summary });
  }
  return [...placed.values()];
}

/**
 * Each goal closed unmet inside the stretch, at the newest row of ANY kind written by
 * its close; a stretch that opens the thread takes one closed before its first row.
 */
async function placeUnmetGoals(
  { itemDao, goalDao }: LessonSignalSources,
  runId: string,
  afterSeq: number,
  maxSeq: number,
  em: EntityManager,
): Promise<LessonSignalGoal[]> {
  const unmet = (await goalDao.listByRun(runId, em)).filter(
    (goal) => UNMET_GOAL_STATUSES.has(goal.status) && goal.closedAt !== null,
  );
  if (unmet.length === 0) {
    return [];
  }
  const [nextRow] = await itemDao.analysisPage(
    runId,
    { afterSeq: maxSeq, maxSeq: Number.MAX_SAFE_INTEGER, limit: 1 },
    em,
  );
  const [firstRow] =
    afterSeq < 0
      ? await itemDao.analysisPage(runId, { afterSeq, maxSeq, limit: 1 }, em)
      : [];
  const placed: LessonSignalGoal[] = [];
  for (const goal of unmet) {
    const closedAt = goal.closedAt!;
    if (nextRow !== undefined && closedAt >= nextRow.createdAt) {
      continue;
    }
    const seq =
      (await itemDao.newestSeqAtOrBefore(
        runId,
        { afterSeq, maxSeq, at: closedAt },
        em,
      )) ?? firstRow?.seq;
    if (seq !== undefined) {
      placed.push({
        number: goal.number,
        text: goal.text,
        status: goal.status,
        evidence: goal.evidence,
        seq,
      });
    }
  }
  return placed;
}
