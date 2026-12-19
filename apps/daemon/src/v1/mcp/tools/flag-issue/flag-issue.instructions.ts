import { FLAG_ISSUE_MOMENTS } from '../../../agents/utils/host-flag-issue';

/** What a model reads about `flag_issue`. */
export function flagIssueInstructions(): string {
  return (
    'Record a problem that went wrong in this thread, so an analysis reads it instead of the whole ' +
    `dialogue. Call it the moment ${FLAG_ISSUE_MOMENTS}. ` +
    '`cost` is `work` (with `minutesLost`, your estimate) for what cost real work, stalled time ' +
    'included, and `disagreement` for the user disagreeing or correcting you. `category` says where ' +
    "the cause lies: `geniro_tool`, `geniro_instructions` (geniro's system instructions), " +
    "`user_instructions` (the user's own instructions to agents), `memory`, `agent` (an agent's own " +
    'mistake: a wrong fact it told, a call it ended without its report), or `other`. `summary` is one ' +
    'sentence of what went wrong; for a flag about instructions (`user_instructions` or `geniro_instructions`) also ' +
    "say whose they are with `instructionSource` — `user_file` (the user's own instruction file), `team`, `project`, " +
    "`repo` (the repository's own guide), `host` (geniro's system instructions), `knowledge` or `unknown` — and " +
    'where they live with `sourceRef`: a file path, a team slug, a project name or a knowledge handle, never the ' +
    "instruction's text. The category does not say it: a team's or a project's rule is not the user's file, and a source " +
    'sent without a `sourceRef` is recorded as `unknown`. Both are your claim, kept as written and never checked, and a recorded flag is not edited, so give them in the flag itself. `detail` may add what you tried and what worked — for a corrected ' +
    'fact: what was said, what is true and what confirms it. For work that stood still, record it and ' +
    'act at once: continue that conversation or ask for the report it owes. Never flag an ordinary ' +
    'error you fixed in one step, an expected failure (a test you were fixing, a missing file you then ' +
    'created), or a style preference. At most 10 per conversation; the same summary twice in a thread ' +
    'is refused. Nothing waits on this call and nobody is told about it; it never replaces your reply. ' +
    'A wrong memory entry is still marked with memory_feedback, and in a team a team note (team_note) ' +
    'is still how to warn the other agents.'
  );
}
