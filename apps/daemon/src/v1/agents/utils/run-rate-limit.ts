import type { EntityManager } from '@mikro-orm/sqlite';

import type { AgentKind } from '../../runs/runs.types';
import type { AgentTurnFailure } from '../adapters/adapter.types';
import type { ItemDao } from '../dao/item.dao';
import type { AgentAdapterRegistry } from '../services/agent-adapter.registry';
import { parseJsonColumn, payloadString } from './json-util';

/**
 * The usage limit a run's last error reports, or null when it ended for any
 * other reason. The CLI's own words decide (`AgentAdapter.failureFrom`); a
 * team run names no CLI of its own, so any CLI's reading of the row counts.
 * A spent limit is the account's state, not a fault of the work, so the
 * failure streaks that pause unattended work leave it out.
 */
export async function rateLimitEndingOf(
  itemDao: ItemDao,
  adapters: AgentAdapterRegistry,
  runId: string,
  agentKind: AgentKind | null,
  em: EntityManager,
): Promise<AgentTurnFailure | null> {
  return (
    (await rateLimitRowOf(itemDao, adapters, runId, agentKind, em))?.failure ??
    null
  );
}

/** {@link rateLimitEndingOf} with when the CLI said it: "6pm" names an instant only beside that. */
export async function rateLimitRowOf(
  itemDao: ItemDao,
  adapters: AgentAdapterRegistry,
  runId: string,
  agentKind: AgentKind | null,
  em: EntityManager,
): Promise<{ failure: AgentTurnFailure; at: Date } | null> {
  const last = await itemDao.getOne(
    { runId, kind: 'error' },
    { orderBy: { seq: 'desc' }, disableIdentityMap: true },
    em,
  );
  const message = payloadString(parseJsonColumn(last?.payload), 'message');
  if (message === null) {
    return null;
  }
  const readers =
    agentKind !== null
      ? [adapters.for(agentKind)]
      : [...adapters.all().values()];
  const failure = readers
    .map((adapter) => adapter.failureFrom(message))
    .find((candidate) => candidate.class === 'rate_limited');
  return failure === undefined || last === null
    ? null
    : { failure, at: last.createdAt };
}
