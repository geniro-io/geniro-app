import { agentStanding } from '../chats/agent-standing';
import { isSettledRunStatus, type RunStatusKind } from '../chats/run-status';
import { type WorkingAgentRow } from '../chats/working-agents';

export const workingAgentRow = (
  id: string,
  callee: string,
  status: RunStatusKind,
): WorkingAgentRow => ({
  conversationId: id,
  callId: id,
  callIds: [id],
  callee,
  calleeKey: callee.toLowerCase(),
  caller: 'Manager',
  callerKey: 'manager',
  title: `Work of ${callee}`,
  standing: agentStanding({ status }),
  open: !isSettledRunStatus(status),
  departure: null,
  startedAt: Date.now() - 125_000,
  clocks: [],
});
