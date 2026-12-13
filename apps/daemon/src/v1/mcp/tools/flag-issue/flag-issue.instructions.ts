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
    'sentence of what went wrong; `detail` may add what you tried and what worked — for a corrected ' +
    'fact: what was said, what is true and what confirms it. For work that stood still, record it and ' +
    'act at once: continue that conversation or ask for the report it owes. Never flag an ordinary ' +
    'error you fixed in one step, an expected failure (a test you were fixing, a missing file you then ' +
    'created), or a style preference. At most 10 per conversation; the same summary twice in a thread ' +
    'is refused. Nothing waits on this call and nobody is told about it; it never replaces your reply. ' +
    'A wrong memory entry is still marked with memory_feedback, and in a team a team note (team_note) ' +
    'is still how to warn the other agents.'
  );
}
