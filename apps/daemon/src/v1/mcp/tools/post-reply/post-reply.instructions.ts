/** What a model reads about `post_reply`. */
export function postReplyInstructions(): string {
  return (
    'Post an answer now in the messenger thread (Slack) where the user writes to this chat, before your turn ends. ' +
    'Use it when the user asked for more than one thing there and one answer is ready while the rest still runs, ' +
    'so that no answer waits or is lost: give each one as soon as you have it. Only whole answers go there: never ' +
    'a plan, a note on progress or what you are about to do, since the thread already shows that you work. ' +
    'The last message of your turn is posted there as well, so do not repeat in it what you posted with this. ' +
    'The result names what the user asked there since your last finished turn: do not end the turn while one of ' +
    'them has no answer.'
  );
}
