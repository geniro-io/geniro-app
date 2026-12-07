import type { EntityManager } from '@mikro-orm/sqlite';

import type { RunWire } from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import { replyAfterOutcome, type ThreadReply } from './finish-key';

/**
 * For each run with an outcome, the user's newest message to it when that came
 * after the outcome — the answer that closed what the outcome asked. One read
 * for every run.
 */
export async function readRepliesAfterOutcome(
  itemDao: ItemDao,
  runs: readonly RunWire[],
  em?: EntityManager,
): Promise<Map<string, ThreadReply>> {
  const finished = runs.filter((run) => (run.outcome ?? null) !== null);
  if (finished.length === 0) {
    return new Map();
  }
  const newest = await itemDao.newestUserMessagePerRun(
    finished.map((run) => run.id),
    em,
  );
  const replies = new Map<string, ThreadReply>();
  for (const run of finished) {
    const reply = replyAfterOutcome(run, newest.get(run.id));
    if (reply !== null) {
      replies.set(run.id, reply);
    }
  }
  return replies;
}
