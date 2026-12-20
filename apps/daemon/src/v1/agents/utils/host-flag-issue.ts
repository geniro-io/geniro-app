import { HOST_FLAG_ISSUE_TOOL } from '../chat.types';
import { isHostToolCall } from './host-tool';

/** The moments `flag_issue` is for, said once here and read by the preamble and the tool's own description. */
export const FLAG_ISSUE_MOMENTS =
  'something went wrong that cost real work — a tool of this app that failed or misbehaved, an instruction that misled you, a wrong memory entry, or work that stood still (a call that came back without its report, a wait nothing was going to end, a thread quiet for minutes with nobody working) — or the user disagreed with what you did or proposed, or corrected a fact you told them, one you passed on from another agent included';

/** What a flag's source and reference are, said once here and read by the tool's description and its receipt. */
export const FLAG_SOURCE_CLAIM_NOTE =
  'The source and its reference are your claim: Geniro does not verify them, and a recorded flag is not amended (a second flag with the same summary is refused)';

/**
 * Whether a permission request names `flag_issue`.
 *
 * Auto-approved in every mode: calling it decides nothing the user would weigh.
 * It writes one row the analyses read, refused past a per-conversation cap
 * and on a repeated summary, and its text is masked at the write
 * (`FlagBroker`).
 */
export function isHostFlagIssueCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return isHostToolCall(serverName, toolName, HOST_FLAG_ISSUE_TOOL);
}
