import { asRecord } from '../../utils/json-util';
import { ACP_AGENT_METHODS } from '../acp/acp.types';
import type { AcpSessionOptions, PendingKind } from '../acp/acp-driver';
import { AcpSession } from '../acp/acp-session';
import type { AgentEvent, AgentTurnInput } from '../adapter.types';
import type { JsonRpcId } from '../utils/json-rpc.utils';
import { grokSessionMeta } from './utils/grok-approval.utils';
import { surfaceErrorData } from './utils/grok-error-frame.utils';

/**
 * The shared ACP session with the two things grok needs that it has no hook
 * for: the approval posture on `session/new` and `session/load` (`_meta`),
 * and an error reply's string `data` read as the message.
 *
 * The posture is the first turn's. A kept process is keyed by posture
 * (`GrokAdapter.sessionKey`), so every later turn on it has the same one.
 */
export class GrokAcpSession extends AcpSession {
  private readonly meta: Record<string, boolean> | null;

  constructor(options: AcpSessionOptions, firstTurn: AgentTurnInput) {
    super(options, firstTurn);
    this.meta = grokSessionMeta(firstTurn.approvalMode);
  }

  override sendRequest(
    method: string,
    params: unknown,
    kind: PendingKind,
    events: AgentEvent[],
  ): JsonRpcId | null {
    const opensSession =
      method === ACP_AGENT_METHODS.sessionNew ||
      method === ACP_AGENT_METHODS.sessionLoad;
    return super.sendRequest(
      method,
      opensSession && this.meta !== null
        ? { ...asRecord(params), _meta: this.meta }
        : params,
      kind,
      events,
    );
  }

  override onMessage(obj: unknown): AgentEvent[] {
    return super.onMessage(surfaceErrorData(obj));
  }
}
