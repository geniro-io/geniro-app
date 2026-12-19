export const RUN_OUT_OF_TIME: unique symbol = Symbol('run out of time');

export function pastDeadline(deadline: number | undefined): boolean {
  return deadline !== undefined && Date.now() >= deadline;
}

/**
 * What `work` settles with, or RUN_OUT_OF_TIME: `work` is not started once
 * `deadline` has passed, a wait on it ends at `deadline`, and a value that
 * arrives after `deadline` (a step that held the event loop past it) is
 * dropped. Without a deadline, `work` simply runs.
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
  const started = work();
  started.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<typeof RUN_OUT_OF_TIME>((resolve) => {
    timer = setTimeout(
      () => resolve(RUN_OUT_OF_TIME),
      Math.max(0, deadline - Date.now()),
    );
  });
  try {
    const value = await Promise.race([started, late]);
    return pastDeadline(deadline) ? RUN_OUT_OF_TIME : value;
  } finally {
    clearTimeout(timer);
  }
}
