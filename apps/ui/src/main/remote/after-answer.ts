import { AsyncLocalStorage } from 'node:async_hooks';

type Work = () => unknown;

const answering = new AsyncLocalStorage<Work[]>();

/** How long an answer has to reach a paired device, a tunnel included, before the work left for after it runs. */
export const REMOTE_ANSWER_GRACE_MS = 500;

/**
 * Leaves `work` until the paired device's call being handled has been answered,
 * and says whether there is one: work that ends that device's connection would
 * otherwise take the answer with it. False for a call from the Mac's own window.
 */
export function afterRemoteAnswer(work: Work): boolean {
  const left = answering.getStore();
  left?.push(work);
  return left !== undefined;
}

/** Handles a paired device's call; `runLeft` is for after its answer is written. */
export async function answerRemotely<T>(
  handle: () => Promise<T>,
): Promise<{ answer: T; runLeft: () => void }> {
  const left: Work[] = [];
  const answer = await answering.run(left, handle);
  return {
    answer,
    runLeft: () => {
      if (left.length > 0) {
        setTimeout(() => {
          for (const work of left) {
            void work();
          }
        }, REMOTE_ANSWER_GRACE_MS);
      }
    },
  };
}
