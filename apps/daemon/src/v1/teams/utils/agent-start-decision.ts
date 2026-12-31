import type { ChatApprovalMode } from '../../agents/chat.types';
import { CALLS_PER_MESSAGE } from '../teams.types';

export interface AgentStartFacts {
  /** A person is there to answer a card. */
  attended: boolean;
  /** The user's own words ask for it. */
  asked: boolean;
  /** The user answered "Not now" to a suggestion in this chat. */
  declined: boolean;
  /** A suggestion was already made on the user's newest message. */
  suggestedAlready: boolean;
  /** The card that asks whether to go on calling stands. */
  pauseStands: boolean;
  /** Calls made since the user last wrote. */
  made: number;
  adding: number;
  otherAccount: boolean;
  approval: ChatApprovalMode;
}

export type AgentStartDecision =
  | 'NOBODY_HERE'
  | 'DECLINED_HERE'
  | 'SUGGESTED_ALREADY'
  | 'CALLS_PAUSED'
  | 'pause'
  | 'suggest'
  | 'confirm'
  | 'start';

/** What becomes of a chat's wish to start other agents: the first line that holds. */
export function agentStartDecision(facts: AgentStartFacts): AgentStartDecision {
  if (!facts.attended) {
    return 'NOBODY_HERE';
  }
  if (!facts.asked && facts.declined) {
    return 'DECLINED_HERE';
  }
  if (!facts.asked && facts.suggestedAlready) {
    return 'SUGGESTED_ALREADY';
  }
  if (facts.pauseStands) {
    return 'CALLS_PAUSED';
  }
  if (facts.made + facts.adding > CALLS_PER_MESSAGE) {
    return 'pause';
  }
  if (!facts.asked) {
    return 'suggest';
  }
  return facts.otherAccount || facts.approval !== 'auto' ? 'confirm' : 'start';
}
