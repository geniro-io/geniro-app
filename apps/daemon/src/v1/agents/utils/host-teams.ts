import {
  HOST_PROPOSE_TEAM_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_RUN_TEAM_TOOL,
  HOST_TEAM_CHANGE_TOOL,
  MAX_ANSWER_LENGTH,
  PendingOwnedCardSchema,
  type TeamProposalVerdict,
} from '../chat.types';
import { isHostToolCall } from './host-tool';

/** When an agent may suggest other agents unasked, in the preamble and in `run_team`'s own text alike. */
export const SUGGEST_AGENTS_RULE =
  "In a chat that is not a saved team's, you may suggest splitting the work without being asked, once, before you start editing, and only when all of this holds: the request has at least two parts that can go on at the same time, with no shared files and neither waiting for the other; each part is a real piece of work — several files, or a long check — not one edit, one search or one question; and you have looked at the code enough to name each part. Do not suggest it for a question, a review of one change, a fix in one place, or work that goes step by step, nor when the user said to do it yourself. When unsure, do the work yourself.";

/**
 * Whether a permission request names geniro's own `propose_team` or
 * `run_team`.
 *
 * Auto-approved because proposing changes nothing: it puts a card on screen,
 * and the file is written, the team started or changed only behind that
 * card's button — a permission card in front of it would ask the user to
 * approve being asked. `run_team`'s one change a start's note grants is the
 * user's own note.
 */
export function isHostTeamProposalCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_PROPOSE_TEAM_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_RUN_TEAM_TOOL)
  );
}

/**
 * Whether a team builder chat's call to its own team tools goes
 * without a card — asked only on a builder turn.
 *
 * Its read is a library read the user opened this chat to have done, and its
 * `save_team_change` is a check
 * that writes nothing: the change itself is written behind
 * `propose_team`'s card ({@link isHostTeamProposalCall}).
 */
export function isHostBuilderTeamCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_READ_TEAMS_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_TEAM_CHANGE_TOOL)
  );
}

/**
 * Whether a project chat's or an analysis's call reads the team library —
 * asked only on such a turn. The user opened these chats to change their teams
 * and projects, and an analysis works unwatched in its popup; `configDir`s read
 * as tokens, and an ordinary chat's read stays the user's to allow.
 */
export function isHostLibraryReadCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return isHostToolCall(serverName, toolName, HOST_READ_TEAMS_TOOL);
}

/**
 * The card id `Run.pendingTeamProposal` names, or null — read WITHOUT the
 * proposal, so the one id both readers of the column act on is the same: the
 * boot reconcile spares this card, and `TeamProposalService.rehydrate`
 * closes it when its proposal no longer parses rather than leaving it live.
 */
export function standingProposalCardId(column: string | null): string | null {
  if (column === null) {
    return null;
  }
  try {
    const parsed = PendingOwnedCardSchema.safeParse(JSON.parse(column));
    return parsed.success ? parsed.data.requestId : null;
  } catch {
    return null;
  }
}

/**
 * The run's next message once the user answered a `propose_team` card.
 *
 * In parentheses, as `deferredAnswerMessage`'s geniro arms are, so the model
 * never quotes geniro's words back as the user's; the note IS the user's
 * and is quoted as theirs.
 */
export function teamVerdictMessage(verdict: TeamProposalVerdict): string {
  const note = (verdict.note ?? '').trim().slice(0, MAX_ANSWER_LENGTH);
  const noted = note.length === 0 ? '' : ` The user's note: ${note}`;
  switch (verdict.kind) {
    case 'saved':
      return `(Approved — ${
        verdict.teamUnchanged === true
          ? `the shared team '${verdict.slug}' stays as it is.`
          : `saved as '${verdict.slug}' in the team library.`
      }${
        verdict.backup === null
          ? ''
          : ` The previous version is backed up as ${verdict.backup}.`
      }${
        verdict.overlayProject === undefined
          ? ''
          : ` The overlay of ${verdict.overlayProject} is saved.`
      }${
        verdict.project === undefined
          ? ''
          : ` The instructions of ${verdict.project.name} are saved as revision ${verdict.project.revision}.`
      }${noted})`;
    case 'declined':
      return note.length === 0
        ? '(Declined — the user gave no reason. Nothing was saved.)'
        : `(Declined — nothing was saved.${noted})`;
    case 'not-saved':
      return `(Not saved — ${verdict.reason}. Read the library again with ${HOST_READ_TEAMS_TOOL} before proposing again.${noted})`;
  }
}
