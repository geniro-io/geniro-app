import type { CallEnvelope } from '../../../teams/teams.types';
import { invalidArgsEnvelope, unknownArgsEnvelope } from '../call-mcp-tool';

/** `agent` narrows the list to one callee — see `call-agent.reader.ts`. */
const LIST_AGENT_THREADS_ARGS: string[] = ['agent'];

export function validateListAgentThreadsArgs(
  args: Record<string, unknown>,
): CallEnvelope | null {
  const unknown = unknownArgsEnvelope(args, LIST_AGENT_THREADS_ARGS);
  if (unknown !== null) {
    return unknown;
  }
  return args.agent === undefined ||
    args.agent === null ||
    typeof args.agent === 'string'
    ? null
    : invalidArgsEnvelope("'agent' is the id or name of a member you can call");
}
