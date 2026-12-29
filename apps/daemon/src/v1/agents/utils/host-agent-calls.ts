import type { ApprovalOption } from '../adapters/adapter.types';
import { hostToolArguments, isHostToolCall } from './host-tool';
import { asRecord } from './json-util';

export const HOST_CALL_AGENT_TOOL = 'call_agent';
export const HOST_LIST_AGENTS_TOOL = 'list_agents';

/** The card's extra answer for `call_agent`: this agent is called without asking for the rest of the chat. */
export const AGENT_GRANT_OPTION = 'geniro:call-agent';

const ABOUT_CALLS = [
  HOST_LIST_AGENTS_TOOL,
  'await_agent',
  'answer_agent',
  'cancel_agent',
  'message_agent',
  'list_agent_threads',
] as const;

/**
 * Whether a permission request names a tool about agents that starts nothing:
 * reading the user's agents, or a call this conversation already made, which
 * the user allowed when it was made.
 */
export function isHostAboutCallsCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return ABOUT_CALLS.some((tool) => isHostToolCall(serverName, toolName, tool));
}

/** The agent a `call_agent` request names, as it names it, or null for any other call. */
export function calledAgentOf(
  serverName: string,
  toolName: string,
  input: unknown,
): string | null {
  if (!isHostToolCall(serverName, toolName, HOST_CALL_AGENT_TOOL)) {
    return null;
  }
  const agent = asRecord(hostToolArguments(input, HOST_CALL_AGENT_TOOL))?.agent;
  return typeof agent === 'string' && agent.trim() !== ''
    ? agent.trim().toLowerCase()
    : null;
}

export function agentGrantOptions(
  serverName: string,
  toolName: string,
  input: unknown,
): ApprovalOption[] {
  return calledAgentOf(serverName, toolName, input) === null
    ? []
    : [
        {
          id: AGENT_GRANT_OPTION,
          label: 'Always in this chat',
          allow: true,
          scope: 'session',
        },
      ];
}
