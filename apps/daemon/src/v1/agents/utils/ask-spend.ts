import type { AgentUsage } from '../adapters/adapter.types';
import type { SideSpend } from '../chat.types';
import type { AgentEventBus } from '../services/agent-events.bus';

/** File what a one-off request spent; nothing when it reported no tokens. */
export function publishAskSpend(
  bus: Pick<AgentEventBus, 'publishSideSpend'>,
  spend: Omit<SideSpend, 'occurredAt' | 'usage'>,
  usage: AgentUsage | null,
): void {
  if (
    usage === null ||
    (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) === 0
  ) {
    return;
  }
  bus.publishSideSpend({
    ...spend,
    model: usage.contextModel ?? spend.model,
    occurredAt: new Date(),
    usage,
  });
}
