import { HOST_RECORD_OUTCOME_TOOL } from '../../../agents/chat.types';

const LEAD_WRITES =
  " In this team run only its lead writes the goals, in its own conversation while its turn runs; every other member, and the lead answering a call, may only `list` them — a write from there is refused, so keep your own checklist in your CLI's task list.";

/** What a model reads about `goals`; a team member also reads who writes them. */
export function goalsInstructions(teamMember: boolean): string {
  return (
    "Record what this task is meant to achieve, and close each goal with the evidence of how it ended. The user sees the list beside the chat and edits it too, and the run's statistics count how many goals were achieved. " +
    'Use it at the start of a task: `set` a few goals — each one checkable outcome ("the export button saves a .csv", "the failing spec passes"), not a plan step; mark `source` user for what the user asked for, agent for what you inferred. A goal the user wrote in the app stays on the list, and the answer names it: it is yours to meet and close too. ' +
    'Where one command shows the goal is met (a test run, a build, a type check), give the goal a `check`: {command, folder?, timeout_minutes?}. Geniro itself then runs it when you `complete` the goal as achieved, and only an exit 0 closes it; the user sees the command, its result and the commit. A command that proves nothing (`true`) only misleads the user. ' +
    'Where only a person can judge it (how a screen looks, how a text reads, a decision), give it the check {kind}: "picture" (you send a screenshot), "page" (you send a page you published) or "person" (your words alone). `complete` it as achieved with `picture`, the path of the image, or `page`, the page id, beside the evidence: the user sees exactly that and only their press closes the goal. Take the picture after your last edit. The answer is `waiting_for_user` and no message follows when they confirm, so do not wait: finish the rest and end your turn, with no thread outcome where only their confirmation is missing. ' +
    'Finish your edits before you complete such a goal and edit nothing while its check runs: a result speaks of the code it ran on, and a later change puts it out of date. An answer `checking` or `waiting_for_user` means the result comes as a message, once: go on or end your turn, never poll. A check that failed is an answer, not an error: fix the cause and complete the goal again. ' +
    'A change you ask of a goal the user wrote, of one whose check failed once, of one only the user confirms, or of one the user asked for that has a check is put to the user on a card, and the goal stays as it is until they answer; complete, not_achieved and reopen are not. ' +
    "When the task changes, `add`, `update` or `remove` open goals; `list` reads them, the user's edits included. " +
    'Before you finish, `complete` every goal: achieved, not_achieved or dropped, always with `evidence` — the test run, command, link or file that shows it, or why it was dropped. ' +
    'An unclosed goal counts as not achieved. ' +
    'When later work changes how a closed goal ended — a retry met one you closed as not_achieved — `reopen` it and `complete` it again; never `add` a copy, which counts the same goal twice. ' +
    `Do not use it for your own step-by-step todo list (keep that in your CLI's own task list), and do not use it to report how the whole thread ended — that is ${HOST_RECORD_OUTCOME_TOOL}.` +
    (teamMember ? LEAD_WRITES : '')
  );
}
