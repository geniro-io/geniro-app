import type { EntityManager } from '@mikro-orm/sqlite';

import type { SessionResumableInput } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { ItemDao } from '../dao/item.dao';

/**
 * The stored session a turn resumes, or null when its CLI never saved it: a
 * turn stopped before the CLI recorded the first prompt leaves an id that names
 * nothing, and resuming it fails for good. Asked only of a conversation whose
 * agent never answered, so one lost from the CLI's store still fails out loud
 * rather than starting over without its history.
 */
export async function reopenableSession(
  {
    itemDao,
    adapter,
  }: {
    itemDao: Pick<ItemDao, 'agentWorkedAfter'>;
    adapter: Pick<AgentAdapter, 'sessionResumable'>;
  },
  conversation: { runId: string; memberId: string | null },
  session: Omit<SessionResumableInput, 'prompts'>,
  em: EntityManager,
): Promise<string | null> {
  const { runId, memberId } = conversation;
  if (await itemDao.agentWorkedAfter(runId, memberId, -1, em)) {
    return session.sessionId;
  }
  const resumability = await adapter.sessionResumable({
    ...session,
    prompts: [],
  });
  return resumability === 'unsaved' ? null : session.sessionId;
}
