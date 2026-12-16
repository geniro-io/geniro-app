import { fuseRanks } from '../../embeddings/utils/rrf';
import type { TeamNote } from '../chat.types';
import { chatTextQueryTerms, textPieces } from './chat-text-query';

/** A term of one character is looked for as itself: as a prefix it would match nearly every note. */
const PREFIX_MIN_CHARS = 2;

export interface TeamNoteSearch<T> {
  /** Best match first. */
  found: T[];
  matched: 'every-word' | 'any-word' | 'meaning' | null;
}

/**
 * The notes a word query finds, as the app's other searches read one: a word
 * is the start of a word of the note, its subject or its author's name
 * counted as its text; notes holding every word win, and only without any do
 * notes holding some of them count. Within either, the notes holding the rarer
 * words come first, then the newest. `meaning` is the same question's answer
 * by meaning, best first, fused in when there is one.
 */
export function searchTeamNotes<
  T extends Pick<TeamNote, 'seq' | 'text' | 'subject'>,
>(
  notes: readonly T[],
  query: string,
  authorOf: (note: T) => string,
  meaning: readonly number[] = [],
): TeamNoteSearch<T> {
  const terms = [...new Set(chatTextQueryTerms(query))];
  const holds = new Map<number, Set<string>>();
  const heldBy = new Map<string, number>();
  for (const note of notes) {
    const words = new Set(
      textPieces(`${note.text} ${note.subject ?? ''} ${authorOf(note)}`),
    );
    const held = new Set(
      terms.filter((term) =>
        term.length < PREFIX_MIN_CHARS
          ? words.has(term)
          : [...words].some((word) => word.startsWith(term)),
      ),
    );
    holds.set(note.seq, held);
    for (const term of held) {
      heldBy.set(term, (heldBy.get(term) ?? 0) + 1);
    }
  }
  const weightOf = (note: T): number =>
    [...holds.get(note.seq)!].reduce(
      (sum, term) => sum + Math.log(1 + notes.length / heldBy.get(term)!),
      0,
    );
  const everyWord = notes.filter(
    (note) => terms.length > 0 && holds.get(note.seq)!.size === terms.length,
  );
  const byWords = (
    everyWord.length > 0
      ? everyWord
      : notes.filter((note) =>
          [...holds.get(note.seq)!].some(
            (term) => term.length >= PREFIX_MIN_CHARS,
          ),
        )
  ).toSorted((a, b) => weightOf(b) - weightOf(a) || b.seq - a.seq);
  const bySeq = new Map(notes.map((note) => [String(note.seq), note]));
  const byMeaning = meaning.map(String).filter((id) => bySeq.has(id));
  const ranked = fuseRanks([
    { ids: byWords.map((note) => String(note.seq)), weight: 1 },
    { ids: byMeaning, weight: 1 },
  ]);
  return {
    found: [...ranked.entries()]
      .sort(([, a], [, b]) => b - a)
      .map(([id]) => bySeq.get(id)!),
    matched:
      everyWord.length > 0
        ? 'every-word'
        : byWords.length > 0
          ? 'any-word'
          : byMeaning.length > 0
            ? 'meaning'
            : null,
  };
}
