/** What a model reads about `notify_user`. */
export function notifyUserInstructions(): string {
  return (
    'Raise a flag for the user: there is something they themselves must now decide, check, try or do, ' +
    'and only then. It puts a card with your message in this thread, sends the user a notification, and ' +
    'makes the thread show as needing their decision everywhere in this app until they write to it or answer a question an agent asks in it. ' +
    'Use it when you end your turn with such a request. It matters most while something you started still ' +
    'runs in the background (a monitor, a dev server, a watcher, a long command), since the thread may ' +
    "then read only as waiting on that work. While a monitor runs, record_outcome's `needs_you` is not " +
    'shown either, so the flag is the only way your request reaches the list of what needs them. ' +
    'Do NOT use it because something is merely still running or being watched, or to report that you ' +
    'finished, that CI is green, that a review was requested or that you are following the pull request: ' +
    'waiting on other people, such as reviewers, asks nothing of the user. The thread already shows that it ' +
    'is on a monitor, your reply is the report, and a step along the way is `milestone`. Do NOT use it either ' +
    'while you are pausing to wait for your own background work such as a test run or a build (you are not ' +
    'done). A question goes through `ask_user_question` instead. ' +
    'Call it ONCE, at the very end of the turn, with one sentence naming what the user must do — e.g. ' +
    '"Open http://localhost:3000 and try the new page." or "Merge PR #412." Send `action` "check" for a look or a try, ' +
    '"merge" for a merge; with neither it reads as a plain decision. The result is a short receipt.'
  );
}
