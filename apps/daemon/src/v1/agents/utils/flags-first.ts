import { AUTO_FLAG_REFUSAL_STREAK, HOST_FLAG_ISSUE_TOOL } from '../chat.types';

const WHERE_THE_FLAGS_ARE = {
  thread: 'view=overview opens with them, under `flags`',
  runs: "view=runs counts each run's `flags`, and view=overview runId=… opens with that run's",
  period:
    "view=digest lists the period's flags under `flags`, after its totals and threads, and view=overview runId=… opens with each thread's",
} as const;

/**
 * The section every analysis guide opens its method with: the flags the
 * analysed threads' own agents recorded are read before anything else.
 */
export function flagsFirstSection(
  where: keyof typeof WHERE_THE_FLAGS_ARE,
): string {
  return `## Read the flags first

The agents of the threads you read record what went wrong themselves, with \`${HOST_FLAG_ISSUE_TOOL}\`: a problem that cost real work, time a thread stood still included, or the user's disagreement or correction of a fact an agent told them — each with its seq, cost, category and summary. A flag marked \`automatic\` was raised by geniro itself: a team run a quit, an update or a crash cut off, a geniro tool that timed out or failed inside geniro, or one refused ${AUTO_FLAG_REFUSAL_STREAK} times running in a conversation. ${WHERE_THE_FLAGS_ARE[where]}. Read them before anything else and start from the moments they name. A flag about instructions also carries \`sourceClaim\`: whose instructions the raising agent says they are (\`source\`) and where it says they live (\`ref\`, never their text). It is the agent's own claim, never checked by geniro: the category \`user_instructions\` alone does not prove the cause is in the user's own instruction file, and the claim does not prove it either, so look the place up before relying on it. Only the source \`user_file\` points at the user's file; \`team\`, \`project\`, \`repo\`, \`host\` and \`knowledge\` name another place to change, and \`unknown\` or no claim settles nothing — so never propose a change to the user's own file from the category alone. A flag is still a claim: check it against the rows around its seq, and never take a thread with no flag for a thread with no problem.`;
}
