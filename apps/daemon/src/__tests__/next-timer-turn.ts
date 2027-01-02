/**
 * jsdom delivers `postMessage` on a later task, so anything the script POSTS
 * is unobservable in the turn that triggered it. The theme assertions need
 * no flush — those read a synchronous `setProperty`.
 */
export const nextTimerTurn = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
