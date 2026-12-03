import type { AutoDecision } from '../../acp/acp-driver';
import type { AgentTurnInput } from '../../adapter.types';
import {
  GROK_AUTO_REVIEW_META_KEY,
  GROK_PLAN_MODE_ID,
  GROK_YOLO_META_KEY,
} from '../grok.const';

type ApprovalMode = AgentTurnInput['approvalMode'];

/**
 * `auto` (and a geniro-internal turn with no mode) approves everything;
 * every other mode, `autoReview` included, lets what reaches the client
 * through to the user. A stored `acceptEdits` asks like `ask`.
 */
export function grokAutoDecision(approvalMode: ApprovalMode): AutoDecision {
  return approvalMode === undefined || approvalMode === 'auto' ? 'allow' : null;
}

export type GrokApprovalPosture = 'yolo' | 'autoReview' | 'ask';

export function grokApprovalPosture(
  approvalMode: ApprovalMode,
): GrokApprovalPosture {
  if (grokAutoDecision(approvalMode) === 'allow') {
    return 'yolo';
  }
  return approvalMode === 'autoReview' ? 'autoReview' : 'ask';
}

/** The `_meta` bag `session/new` and `session/load` carry for a posture; null for `ask`. */
export function grokSessionMeta(
  approvalMode: ApprovalMode,
): Record<string, boolean> | null {
  switch (grokApprovalPosture(approvalMode)) {
    case 'yolo':
      return { [GROK_YOLO_META_KEY]: true };
    case 'autoReview':
      return { [GROK_AUTO_REVIEW_META_KEY]: true };
    case 'ask':
      return null;
  }
}

export function grokPreferredModeId(approvalMode: ApprovalMode): string | null {
  return approvalMode === 'plan' ? GROK_PLAN_MODE_ID : null;
}
