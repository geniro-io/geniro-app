import type { EntityManager } from '@mikro-orm/sqlite';

/** More promise turns than any one write here takes, so a sweep crosses all of it. */
const PROMISE_TURNS = 120;

/**
 * Runs `write` once for each promise turn it may be caught at, clearing `em`
 * there, as a transcript row written beside it does (`persistItemAndEmit`).
 * Returns the turns after which `landed` found the write missing.
 */
export async function lostWhenClearedMidWrite(
  open: () => EntityManager,
  write: (em: EntityManager, turn: number) => Promise<unknown>,
  landed: (turn: number) => Promise<boolean>,
): Promise<number[]> {
  const lost: number[] = [];
  for (let turn = 0; turn < PROMISE_TURNS; turn += 1) {
    const em = open();
    const writing = write(em, turn);
    for (let step = 0; step < turn; step += 1) {
      await Promise.resolve();
    }
    em.clear();
    await writing;
    if (!(await landed(turn))) {
      lost.push(turn);
    }
  }
  return lost;
}
