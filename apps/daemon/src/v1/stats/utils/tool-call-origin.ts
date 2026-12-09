import type { AgentAdapter } from '../../agents/adapters/agent-adapter';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { isScriptRowId } from '../../agents/utils/script-row-id';
import type { ScriptOrigin, UsageOrigin } from '../stats.types';

/**
 * Who made a tool call, read off its row: a sub-agent's call names its parent;
 * a Geniro script's call carries an id `scriptRowId` made; a call inside the
 * CLI's own code mode carries the id prefix its adapter names. Live counting
 * and the history recount both ask this, so one call is never counted two ways.
 */
export function toolCallOrigin(
  adapters: AgentAdapterRegistry,
  agentKind: string | null,
  callId: string,
  parentToolUseId: string | null,
): UsageOrigin {
  if (parentToolUseId !== null) {
    return 'subagent';
  }
  if (isScriptRowId(callId)) {
    return 'script';
  }
  const byKind: ReadonlyMap<string, AgentAdapter> = adapters.all();
  const adapter = agentKind === null ? undefined : byKind.get(agentKind);
  return adapter?.isCodeModeCall(callId) === true ? 'cliScript' : 'direct';
}

/** The origin the tool journal records for a call: none for a direct one. */
export function journaledOrigin(origin: UsageOrigin): ScriptOrigin | null {
  return origin === 'script' || origin === 'cliScript' ? origin : null;
}
