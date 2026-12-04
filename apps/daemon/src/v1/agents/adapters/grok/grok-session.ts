import { asRecord } from '../../utils/json-util';
import { ACP_AGENT_METHODS } from '../acp/acp.types';
import type { AcpSessionOptions, PendingKind } from '../acp/acp-driver';
import { AcpSession } from '../acp/acp-session';
import type { AgentEvent, AgentTurnInput } from '../adapter.types';
import type { JsonRpcId } from '../utils/json-rpc.utils';
import { grokSessionMeta } from './utils/grok-approval.utils';
import {
  surfaceErrorData,
  withoutRefusalPrefix,
} from './utils/grok-error-frame.utils';
import { tagSubagentLaunch } from './utils/grok-subagent.utils';
import { hoistPromptUsage } from './utils/grok-usage.utils';

/**
 * The shared ACP session with what grok needs that it has no hook for: the
 * approval posture on `session/new` and `session/load` (`_meta`), an error
 * reply's string `data` read as the message, the prompt reply's tokens under
 * `_meta.usage`, and the launch marker on a `spawn_subagent` call.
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
    return super
      .onMessage(tagSubagentLaunch(hoistPromptUsage(surfaceErrorData(obj))))
      .map(withoutRefusalPrefix);
  }
}
