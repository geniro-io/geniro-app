import { flattenText } from '../../agents/utils/command-text';
import type { TeamMember } from '../teams.types';
import { poolMemberLabel, poolMembersOf, poolSize } from './agent-pool';

/**
 * How much of a callee's description a caller is shown. Generous on purpose:
 * this is the ONLY thing a caller learns about a callee, so a cap that cuts a
 * two-sentence blurb mid-clause silently deletes routing signal (it used to
 * truncate an arbitrarily long ROLE, where clipping was the point). Still
 * bounded — a runaway field must not swallow the tool description. Both
 * surfaces share the cap, so a team author tunes one length, not two.
 */
export const CALLEE_DESCRIPTION_MAX = 400;

/**
 * What EVERY callee is told about where its answer goes, whether or not it may
 * call anyone itself — its own instruction part (`answeringACallPrompt`), and
 * the lead of `call_agent`'s description for a callee that can call. CLI-
 * neutral: whether a turn is held for background sub-agents is the adapter's
 * note to make (`AdapterConfig.backgroundWork`).
 */
export const ANSWERING_A_CALL =
  'You are answering a call from another agent. Your answer to it is the reply you end your final turn in this call with — put your full answer there, never only a note that the work is under way.';

/**
 * What a callee that can itself call is told about ending its turn — said in
 * the "May call" block AND in `call_agent`'s description, which must agree,
 * each time after {@link ANSWERING_A_CALL}. Without it the "end your turn"
 * steering every caller gets reads, to a callee, as permission to hand back
 * "I've delegated it" as its whole answer.
 */
export const ANSWERING_WITH_CALLS_OUT =
  'Ending your turn while async or sync calls you made are still running does NOT hand back your result: that call stays open, you are started again inside it when they finish or ask, and the reply you end THAT turn with is your result — so put your full answer in the turn that has nothing left running. Fire-and-forget calls are not waited for.';

/** What a callee is told once its question to its caller is released unanswered, whatever CLI asked it. */
export const UNANSWERED_BY_CALLER =
  'Nobody answered your question: the agent that called you ended without answering it, or ran out of time. No answer is not permission: do not do what you asked about. Go on with the rest of the work, ask again if you still need the answer, or finish and name in your reply what waits on a decision.';

/**
 * What a caller is told about the pages its callees publish — said in both
 * `call_agent`'s and `await_agent`'s descriptions, since either returns the
 * finished envelope. The broker's `withPublished` is what keeps it true.
 */
export const CALL_RESULT_PAGES =
  'A finished call\'s envelope — its result, or the envelope itself when the call failed — lists under "artifacts" every page the callee — or an agent it called — published with show_artifact during the call, by artifact_id, title and version. Those pages are already in the user\'s chat: point the user at them by title, and never publish them again or restate their content.';

/** The same promise, as the `note` of an envelope that carries `artifacts`. */
export const PUBLISHED_PAGES_NOTE =
  'The pages in "artifacts" are already in the user\'s chat — they were shown there as they were published. ' +
  'Point the user at a page by its title instead of publishing it again or restating what it shows.';

/**
 * What a caller is told about the buttons its callees publish — said beside
 * {@link CALL_RESULT_PAGES}, and kept true by the broker's `withPublished`.
 */
export const CALL_RESULT_ACTIONS =
  'It also lists under "actions" every button the callee — or an agent it called — published with publish_action during the call and has not removed, by action_id, label and kind. Those buttons were put in the user\'s chat for the user to press (the user may have pressed or dismissed one since); a press of a message button is delivered to the agent the user\'s messages go to, naming who published it. Mention one by its label when the user needs it; never publish it again.';

/** The same promise, as the `note` of an envelope that carries `actions`. */
export const PUBLISHED_ACTIONS_NOTE =
  'The buttons in "actions" were put in the user\'s chat for the user to press, and may have been pressed or dismissed since. ' +
  'Mention one by its label when the user needs it instead of publishing it again.';

/**
 * The ONE line a caller may be told about another member: how to address it
 * (`call_agent` accepts either the display name or the member id) plus that
 * member's public role.
 *
 * A member's private instructions are deliberately NOT included — how it does
 * its job is its own business, and leaking them is what used to force a
 * caller's own instructions to restate its team's internals.
 *
 * Both surfaces that describe a callee — the call_agent tool description
 * (McpServerService) and the caller's "May call" block (the executor) — go
 * through here, so neither can start leaking private text on its own.
 */
export function calleeSummary(callee: TeamMember, max: number): string {
  const name = callee.name;
  // Spell the id out only when it differs from the name — `Manager (agent id:
  // manager)` is noise in a prompt the model has to read.
  const label = name === callee.id ? name : `${name} (agent id: ${callee.id})`;
  const role = flattenText(callee.role, max);
  const summary = role ? `${label} — ${role}` : label;
  return poolSize(callee) > 1 ? `${summary} ${poolListing(callee)}` : summary;
}

/**
 * A pooled callee's members, numbered as `call_agent`'s `member` takes them —
 * the CLI, model and account of each, so a caller that knows one is spent can
 * name another. Configuration only, never anything from the member's instructions.
 */
function poolListing(callee: TeamMember): string {
  const members = poolMembersOf(callee)
    .map((member, index) => `${index + 1}: ${poolMemberLabel(member)}`)
    .join('; ');
  return `[agent pool — ${members}]`;
}

/** Who joined a saved team while it ran, told in each message to a member that may call them; null when nobody did. */
export function joinedCalleesLine(
  joined: readonly TeamMember[],
): string | null {
  return joined.length === 0
    ? null
    : `[geniro] Joined this chat since it started, and yours to call with call_agent like any of your team: ${joined
        .map((callee) => calleeSummary(callee, CALLEE_DESCRIPTION_MAX))
        .join('; ')}.`;
}
