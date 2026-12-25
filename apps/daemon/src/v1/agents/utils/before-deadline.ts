import { AsyncLocalStorage } from 'node:async_hooks';

export const RUN_OUT_OF_TIME: unique symbol = Symbol('run out of time');

const budget = new AsyncLocalStorage<number>();

/** The longest delay a Node timer keeps; a longer one fires at once. */
const MAX_TIMER_MS = 2_147_483_647;

/** A read of an analysis tool call began past that call's deadline and was not started. */
export class ReadTimeSpent extends Error {
  constructor() {
    super('the tool call’s time ran out before this read began');
    this.name = 'ReadTimeSpent';
  }
}

/** `work`, with every read it reaches through {@link budgetedReads} bound by `deadline`. */
export function withReadBudget<T>(
  deadline: number,
  work: () => Promise<T>,
): Promise<T> {
  return budget.run(deadline, work);
}

/** `work` under no call's deadline: a read later calls share must not be cut by the first's. */
export function outsideReadBudget<T>(work: () => T): T {
  return budget.exit(work);
}

/** Throws {@link ReadTimeSpent} inside a budgeted call past its deadline; anywhere else, nothing. */
export function checkReadBudget(): void {
  const deadline = budget.getStore();
  if (deadline !== undefined && Date.now() >= deadline) {
    throw new ReadTimeSpent();
  }
}

/**
 * `target` as its holder calls it: every method call first checks the
 * budget of the call it runs in, so no read starts past that deadline. Only
 * the holder's own reference is wrapped: a cache that shares a read between
 * callers holds its own, unwrapped, and is never cut by another's deadline.
 */
export function budgetedReads<T extends object>(target: T): T {
  return new Proxy(target, {
    get(held, property) {
      const value: unknown = Reflect.get(held, property, held);
      if (typeof value !== 'function') {
        return value;
      }
      return (...args: unknown[]): unknown => {
        checkReadBudget();
        return (value as (...a: unknown[]) => unknown).apply(held, args);
      };
    },
  });
}

export function pastDeadline(deadline: number | undefined): boolean {
  return deadline !== undefined && Date.now() >= deadline;
}

/**
 * What `work` settles with, or RUN_OUT_OF_TIME: `work` is not started once
 * `deadline` has passed, a wait on it ends at `deadline`, a value that
 * arrives after `deadline` (a step that held the event loop past it) is
 * dropped, and a read `work` could not start past it ({@link ReadTimeSpent})
 * counts as out of time. `work` runs under that deadline (or an earlier one it
 * is already under), so every read it reaches through {@link budgetedReads}
 * starts before it or not at all. Without a deadline, `work` simply runs.
 */
export async function beforeDeadline<T>(
  work: () => Promise<T>,
  deadline: number | undefined,
): Promise<T | typeof RUN_OUT_OF_TIME> {
  if (deadline === undefined) {
    return work();
  }
  if (pastDeadline(deadline)) {
    return RUN_OUT_OF_TIME;
  }
  const outer = budget.getStore();
  const started = budget.run(
    outer === undefined ? deadline : Math.min(outer, deadline),
    work,
  );
  started.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<typeof RUN_OUT_OF_TIME>((resolve) => {
    timer = setTimeout(
      () => resolve(RUN_OUT_OF_TIME),
      Math.min(MAX_TIMER_MS, Math.max(0, deadline - Date.now())),
    );
  });
  try {
    const value = await Promise.race([started, late]);
    return pastDeadline(deadline) ? RUN_OUT_OF_TIME : value;
  } catch (error) {
    if (error instanceof ReadTimeSpent) {
      return RUN_OUT_OF_TIME;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
