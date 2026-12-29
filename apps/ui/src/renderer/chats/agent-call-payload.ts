import { namesGeniroCallAgent } from './geniro-tool';
import { recordOf } from './tool-result-text';

export interface AgentCallRequest {
  /** The callee as the call names it: a member id, a member or agent name, or an agent's handle. */
  agent: string;
  title: string | null;
  message: string | null;
}

/** TWIN: `calledAgentOf` in the daemon's `agents/utils/host-agent-calls.ts`. */
export function readAgentCallRequest(
  toolName: string,
  input: unknown,
): AgentCallRequest | null {
  if (!namesGeniroCallAgent(toolName)) {
    return null;
  }
  const envelope = recordOf(input);
  const args =
    typeof envelope?.providerIdentifier === 'string' &&
    envelope.toolName === 'call_agent'
      ? recordOf(envelope.args)
      : envelope;
  const agent = textOf(args?.agent);
  if (agent === null) {
    return null;
  }
  return {
    agent,
    title: textOf(args?.title),
    message: textOf(args?.message),
  };
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
