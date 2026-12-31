import type { EntityManager } from '@mikro-orm/sqlite';

import type { RunWire } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { newestAnswerAfter } from '../../agents/utils/answered-question';
import {
  type AfterOutcome,
  laterTurnAfterOutcome,
  replyAfterOutcome,
} from './finish-key';

/** Whether the outcome's needsYou is no longer open: something came after it, or the merge it asked for happened. */
export function outcomeOutdatedBy(
  run: Pick<RunWire, 'outcome'>,
  after: AfterOutcome | null,
): boolean {
  return after !== null || run.outcome?.mergedAt !== undefined;
}

/**
 * For each run with an outcome, what came after it and closed what it asked:
 * the user's newest message to it when that came after the outcome, their
 * answer to a question of its agents, and the
 * end of a later turn of its own flow that brought news
 * (`ThreadAnswerService.newsTurnAfter`). A run nothing followed is absent.
 */
export async function readAfterOutcome(
  itemDao: ItemDao,
  answers: ThreadAnswerService,
  runs: readonly Pick<RunWire, 'id' | 'outcome' | 'flag'>[],
  em?: EntityManager,
): Promise<Map<string, AfterOutcome>> {
  const finished = runs.filter((run) => (run.outcome ?? null) !== null);
  if (finished.length === 0) {
    return new Map();
  }
  const recordedAt = new Map<string, number>();
  for (const run of finished) {
    const seq = run.outcome?.seq ?? null;
    if (seq !== null && (run.flag ?? null) === null) {
      recordedAt.set(run.id, seq);
    }
  }
  const [newest, newsTurns] = await Promise.all([
    itemDao.newestUserMessagePerRun(
      finished.map((run) => run.id),
      em,
    ),
    recordedAt.size === 0
      ? Promise.resolve(new Map<string, { seq: number; at: string }>())
      : answers.newsTurnAfter(recordedAt, em),
  ]);
  const after = new Map<string, AfterOutcome>();
  for (const run of finished) {
    const reply = replyAfterOutcome(run, newest.get(run.id));
    const askedAt = recordedAt.get(run.id);
    const answer =
      reply === null &&
      askedAt !== undefined &&
      (run.outcome?.needsYou?.trim() ?? '') !== ''
        ? await newestAnswerAfter(itemDao, run.id, askedAt, em)
        : null;
    const laterTurn = laterTurnAfterOutcome(run, newsTurns.get(run.id));
    if (reply !== null || answer !== null || laterTurn !== null) {
      after.set(run.id, { reply, answer, laterTurn });
    }
  }
  return after;
}
