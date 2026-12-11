/** What a model reads about `notify_user`. */
export function notifyUserInstructions(): string {
  return (
    'Raise a flag for the user: you have finished and they are needed — to decide, check, try or answer something. ' +
    'It puts a card with your message in this thread, sends the user a notification, and makes the thread show ' +
    'as needing them everywhere in this app until they write to it. ' +
    'Use it whenever you end your turn handing work back to the user while something you started keeps running ' +
    'in the background — a monitor, a dev server, a watcher, a long command. Without it such a thread shows only ' +
    'as waiting on that work (a timer), never as waiting on the user, so it does not reach their list of what ' +
    'needs them. The monitors and processes keep running; the flag only changes how the thread reads. ' +
    'Do NOT use it when you are pausing to wait for your own background work such as a test run or a build (you ' +
    'are not done), or to report progress. ' +
    'Call it ONCE, at the very end of the turn, with one sentence the user can act on — e.g. "The dev server is ' +
    'running at http://localhost:3000 and ready to try." The result is a short receipt.'
  );
}
