import {
  CHAT_DEFAULT_APPROVAL,
  type ChatApprovalMode,
} from '../../agents/chat.types';
import type { ApprovalMode, TeamMember } from '../teams.types';

/** From the mode that asks most to the one that asks nothing. */
const ORDER: readonly ApprovalMode[] = [
  'ask',
  'acceptEdits',
  'autoReview',
  'auto',
];

/** A chat's approval mode as a member's (user decision: new agents ask as the chat does). */
export function memberApprovalOf(mode: ChatApprovalMode | null): ApprovalMode {
  const chat = mode ?? CHAT_DEFAULT_APPROVAL;
  return chat === 'plan' ? 'ask' : chat;
}

export function stricterApproval(
  a: ApprovalMode,
  b: ApprovalMode,
): ApprovalMode {
  return ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;
}

/** `member` and its pool, none freer than `limit`. */
export function heldTo(member: TeamMember, limit: ApprovalMode): TeamMember {
  return {
    ...member,
    approval: stricterApproval(member.approval, limit),
    ...(member.pool === undefined
      ? {}
      : {
          pool: member.pool.map((entry) => ({
            ...entry,
            approval: stricterApproval(
              entry.approval ?? member.approval,
              limit,
            ),
          })),
        }),
  };
}
