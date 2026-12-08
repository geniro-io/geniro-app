import type { McpTurnMismatch } from '../chat.types';

/**
 * The transcript sentence for a turn that started without servers geniro's
 * own reading said were connected (`AgentMcpService.observeTurnServers`), or
 * null when there is nothing to say.
 *
 * Either way the session that reported it has been retired, so the next turn
 * starts a process that dials those servers again — "turn" rather than "your
 * message", since on a team callee the user's message goes elsewhere.
 * What differs is whether a record the CLI kept was the reason.
 */
export function mcpMismatchNotice(seen: McpTurnMismatch): string | null {
  const connectors = seen.connectors ?? [];
  const others = seen.missing.filter((name) => !connectors.includes(name));
  const parts = [
    others.length === 0
      ? null
      : signInSentence(others, seen.cleared.length > 0),
    connectors.length === 0 ? null : connectorSentence(connectors),
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(' ');
}

function leadOf(names: readonly string[]): string {
  return `${names.join(', ')} showed as connected but ${names.length === 1 ? 'was' : 'were'} not loaded in this turn`;
}

function signInSentence(names: readonly string[], cleared: boolean): string {
  const one = names.length === 1;
  const it = one ? 'it' : 'them';
  return cleared
    ? `${leadOf(names)} — the agent's CLI still had ${it} marked as needing sign-in. Geniro cleared that, so the next turn starts a fresh session with ${it}.`
    : `${leadOf(names)} — the agent's CLI reported ${it} as needing sign-in. The next turn starts a fresh session that connects again; if ${one ? 'it is' : 'they are'} still missing then, re-check ${it} in the MCP panel.`;
}

function connectorSentence(names: readonly string[]): string {
  return `${leadOf(names)} — the agent's CLI started without your account's connectors. The next turn starts a fresh session that loads them.`;
}
