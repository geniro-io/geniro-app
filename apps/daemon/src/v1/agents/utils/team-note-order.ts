import type { TeamNote } from '../chat.types';

/**
 * Notes in the order a call's opening message spends its room on them: the
 * ones about its task, then decisions and pitfalls, then the rest, each in the
 * order given.
 */
export function orderForTask<T extends Pick<TeamNote, 'kind'>>(
  notes: readonly T[],
  aboutTask: (note: T) => boolean,
): { ordered: T[]; about: T[] } {
  const about: T[] = [];
  const settled: T[] = [];
  const rest: T[] = [];
  for (const note of notes) {
    const band = aboutTask(note)
      ? about
      : note.kind === 'decision' || note.kind === 'pitfall'
        ? settled
        : rest;
    band.push(note);
  }
  return { ordered: [...about, ...settled, ...rest], about };
}
