import type { AdapterConfig } from '../adapters/adapter.types';

/**
 * Whether a message reaches an agent's running turn: only on a CLI that takes
 * a message mid-turn without interrupting the step under way. Otherwise it
 * reaches the agent as its next turn.
 */
export function joinsRunningTurn(
  followUp: Pick<AdapterConfig['followUp'], 'unavailableReason' | 'interrupts'>,
): boolean {
  return followUp.unavailableReason === null && !followUp.interrupts;
}
