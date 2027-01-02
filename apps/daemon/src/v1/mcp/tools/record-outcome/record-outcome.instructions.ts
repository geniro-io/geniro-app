/** What a model reads about `record_outcome`. */
export function recordOutcomeInstructions(): string {
  return (
    'Record how this thread ended, or where one pull request of it stands — a structured record ' +
    'geniro keeps with the run, shows on it, and counts in its statistics. Use it when a task ' +
    'ends, when a pull request you opened moves, and whenever you answer the user. Three things it ' +
    'records, in one call or apart. ' +
    'The answer: `answer` marks the one message that says what the user asked to know or have done — ' +
    "findings, an explanation, a report, or a short yes. The thread shows it as the answer, and the thread's " +
    'card in the command center and Needs you, its notification and whoever follows the thread show ' +
    'exactly that message, whole, so the user need not open the thread. Send `answer: "final"` as your last ' +
    'tool call, then write the whole answer in one message and end your turn. When the answer is already ' +
    'written, send `answer: "previous"`. Never mark a line about stages, goals or monitors, or one that ' +
    'points elsewhere ("see above"), and never write one after the answer. The mark stands until the user ' +
    'writes again or you mark another message, so mark again only when a later turn brings news that ' +
    'changes the answer. A message the user wrote from the Manager ends with a note giving its `reply_to`: ' +
    'send that with `answer` when the marked message answers it, since the Manager shows the user that message and no other. ' +
    'An agent answering a call marks nothing: its reply goes to its caller. ' +
    'A thread outcome: `outcome` (`success`, `partial`, `failed` or `abandoned`) and a `summary` ' +
    'of what was done and what is left, once at the very end of a task, or when the user calls it ' +
    'off; a later call replaces it. A `success` is refused while a goal with a check is not proven on the code as it is now: ' +
    'finish your edits, complete each such goal and wait for its result, then send the outcome and the answer again. ' +
    'A goal only the user can confirm holds it too: where nothing but that is left, leave the outcome out, `partial` and `needs_you` too, and only mark the answer; the goal itself asks the user, and the goals say success once they confirm. ' +
    "In a team the lead's is refused while any goal is still open: " +
    'check each against what the user asked most recently and close it with goals (achieved with evidence, ' +
    'dropped, or not_achieved with the reason), then send it again — geniro closes none for you — or record ' +
    '`partial` or `failed`. When the user writes to the thread after you recorded it and a later ' +
    'turn changes what was done or what they must decide, record the outcome again at the end of that ' +
    'turn — their message closes the decision you asked for, and until you record again the thread shows ' +
    'only your newest reply. A later turn of yours that ends without a new record closes it too, so when ' +
    'something still waits on the user after such a turn, record the outcome again with it. With it, send `needs_you`: one plain sentence saying what the ' +
    'user must decide or do next, or an empty string when ' +
    'nothing is needed from them — the user reads it first, so keep hashes and internal names out ' +
    'of it; add `action` "check" for a look or a try, "merge" for a merge, neither for a plain ' +
    'decision; and leave `main_page` out unless you published a page they should open first. Without a recorded outcome, geniro derives the outcome from how the goals ' +
    'closed (see goals), so record it when the goals do not tell the whole story. ' +
    'While a monitor runs the thread does not show `needs_you`, so raise that request with `notify_user` ' +
    'too, where it is offered. ' +
    'A pull request outcome: `pr_number`, `pr_url`, `draft` and `acceptance`, plus `review_rounds` when you know it, ' +
    'first as you call the pull request done, since an analysis counts what happened to it from that moment, then ' +
    'only when something changed: the draft state, the review rounds or the acceptance. A call ' +
    'repeating the newest outcome of that pull request writes nothing and answers "Unchanged". One ' +
    'call per pull request; a later call for the same pull request replaces its earlier outcome, so ' +
    'send every field each time; a `review_rounds` left out keeps the number sent before, or is recorded as not measured. `review_rounds` counts the ' +
    "reviews of the pull request run after it was built; `acceptance` is the user's verdict: " +
    '`accepted`, `changes_requested`, `not_yet`, or `not_needed` when the pull request needs no ' +
    'acceptance. Give `summary` a sentence or three a person can read on the outcome — what the ' +
    'change does and, unless it was accepted, what the user asked to change or what is still open. ' +
    'geniro counts the questions put to the user itself — do not report them. Nothing ' +
    'waits on this call and nobody is told about it; it never replaces your reply, and it never ' +
    'replaces reporting to whoever called you; in a team a team note (team_note) is still where to tell other agents ' +
    'something, a run with stages moves them with move_stage, and a step along the way is milestone.'
  );
}
