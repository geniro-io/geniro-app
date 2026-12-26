import { createContext } from 'react';

import {
  DICTATION_WORD_MAX_CHARS,
  DICTATION_WORDS_MAX,
} from '../../shared/dictation';

/** What a field stands among, whose names a person says in it. */
export interface NamesAround {
  project?: string | null;
  branch?: string | null;
  members?: readonly string[];
  /** Paths: a file is named by its last part. */
  files?: readonly string[];
}

export type ReadNamesAround = () => NamesAround | Promise<NamesAround>;

/** Read when a recording starts, by the field it starts in; null where nothing around is known. */
export const NamesAroundContext = createContext<ReadNamesAround | null>(null);

/** An id takes a tenth of the hint and nobody says one: the branch of a card's worktree is named by it. */
const HOLDS_AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;

/**
 * The names the model is told to spell: the user's own first, then those
 * around the field, as many as one hint may hold.
 */
export function wordsToHear(
  own: readonly string[],
  { project, branch, members = [], files = [] }: NamesAround,
): string[] {
  const around = [
    project,
    branch,
    ...members,
    ...files.map((path) => path.slice(path.lastIndexOf('/') + 1)),
  ].filter(
    (name): name is string =>
      typeof name === 'string' && !HOLDS_AN_ID.test(name),
  );
  const words = new Map<string, string>();
  for (const name of [...own, ...around]) {
    const word = name.trim();
    const same = word.toLowerCase();
    if (
      word !== '' &&
      word.length <= DICTATION_WORD_MAX_CHARS &&
      !words.has(same)
    ) {
      words.set(same, word);
    }
  }
  return [...words.values()].slice(0, DICTATION_WORDS_MAX);
}
