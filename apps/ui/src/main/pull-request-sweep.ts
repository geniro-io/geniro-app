/** So many empty answers in a row end a sweep: the rest would only wait on the same Keychain or network. */
const EMPTY_ANSWERS_TO_STOP = 2;

/**
 * Asks about `batches` one at a time; `ask` says whether anything came back.
 * After an empty answer the batches `related` to it wait until last, so one
 * large repository that times out by itself never costs the others their turn.
 * True when it stopped early and left the rest unasked.
 */
export async function askInTurn<Batch>(
  batches: readonly Batch[],
  ask: (batch: Batch) => Promise<boolean>,
  related: (batch: Batch, silent: Batch) => boolean,
): Promise<boolean> {
  const left = [...batches];
  let empty = 0;
  for (let batch = left.shift(); batch !== undefined; batch = left.shift()) {
    if (await ask(batch)) {
      empty = 0;
      continue;
    }
    empty += 1;
    if (empty === EMPTY_ANSWERS_TO_STOP) {
      return true;
    }
    const silent = batch;
    left.sort(
      (one, other) =>
        Number(related(one, silent)) - Number(related(other, silent)),
    );
  }
  return false;
}
