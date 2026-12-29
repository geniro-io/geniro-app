import type { AgentCallsService } from '../../../teams/services/agent-calls.service';
import type { CallBroker } from '../../../teams/services/call-broker.service';

/** Saved agents left out: every call goes straight to the broker, offered to who has a teammate there. */
export function brokerOnly(calls: CallBroker): AgentCallsService {
  return {
    offers: (runId: string, memberId: string) =>
      calls.listCallees(runId, memberId).length > 0,
    call: (
      runId: string,
      caller: string,
      request: Parameters<CallBroker['callAgent']>[2],
      signal?: AbortSignal,
    ) => calls.callAgent(runId, caller, request, signal),
    aboutPending: async () => null,
    list: async () => ({ agents: [] }),
  } as unknown as AgentCallsService;
}
