import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentKind } from '../../runs/runs.types';
import type { LessonsSpend } from '../lessons.types';

type LessonFailureCause = Pick<
  LessonsSpend['failed'][number],
  'cause' | 'resetsAt'
>;

/** Why a hidden lessons chat failed, as its own CLI words it; with no kind, as any CLI does. */
export function failureCauseOf(
  adapters: Pick<AgentAdapterRegistry, 'all'>,
  agentKind: AgentKind | null,
  reason: string,
): LessonFailureCause {
  const own = agentKind === null ? undefined : adapters.all().get(agentKind);
  const failures = (
    own === undefined ? [...adapters.all().values()] : [own]
  ).map((adapter) => adapter.failureFrom(reason));
  const limit = failures.find((failure) => failure.class === 'rate_limited');
  if (limit !== undefined) {
    return { cause: 'limit', resetsAt: limit.resetsAt };
  }
  return failures.some((failure) => failure.class === 'auth_expired')
    ? { cause: 'signed_out', resetsAt: null }
    : { cause: 'other', resetsAt: null };
}
