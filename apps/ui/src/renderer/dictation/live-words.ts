/** What the daemon heard since the last stretch it settled. */
export interface HeardLive {
  /** Speech a pause has ended. */
  settled: string;
  /** Speech that may still go on. */
  tail: string;
}

export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((word) => word !== '');
}

const bare = (word: string): string =>
  word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Where, in a new hearing of the same speech, the words already written end:
 * the prefix of `next` closest to `known` by word edits. Punctuation and
 * capitals do not count, since every hearing sets them anew.
 */
export function endOfKnown(
  known: readonly string[],
  next: readonly string[],
): number {
  const heard = next.map(bare);
  let row = heard.map((_word, i) => i + 1);
  row.unshift(0);
  for (const word of known.map(bare)) {
    const above = row;
    row = [above[0]! + 1];
    for (let i = 1; i < above.length; i += 1) {
      row.push(
        Math.min(
          above[i - 1]! + (heard[i - 1] === word ? 0 : 1),
          above[i]! + 1,
          row[i - 1]! + 1,
        ),
      );
    }
  }
  return row.lastIndexOf(Math.min(...row));
}

/**
 * The words of one recording while it goes on. A word stays as it is once two
 * hearings in a row agree on it and on all before it, or once its stretch is
 * settled; only the words after the last such one may still change.
 */
export class LiveWords {
  private readonly fixed: string[] = [];
  private loose: string[] = [];
  /** Where in `fixed` the stretch still being heard begins. */
  private stretch = 0;

  hear({ settled, tail }: HeardLive): void {
    const ended = wordsOf(settled);
    const next = [...ended, ...wordsOf(tail)];
    const from = endOfKnown(this.fixed.slice(this.stretch), next);
    this.fixed.push(...next.slice(from, ended.length));
    if (ended.length > 0) {
      this.stretch = this.fixed.length - Math.max(0, from - ended.length);
    }
    const rest = next.slice(Math.max(from, ended.length));
    const before = ended.length > 0 ? [] : this.loose;
    let agreed = 0;
    while (agreed < rest.length && rest[agreed] === before[agreed]) {
      agreed += 1;
    }
    this.fixed.push(...rest.slice(0, agreed));
    this.loose = rest.slice(agreed);
  }

  /** Every word shown stays as it is from here on. */
  fix(): void {
    this.fixed.push(...this.loose);
    this.loose = [];
  }

  /** The words of the final text that come after the first `count` fixed ones. */
  after(count: number, final: string): string[] {
    const next = wordsOf(final);
    return next.slice(endOfKnown(this.fixed.slice(0, count), next));
  }

  get fixedWords(): readonly string[] {
    return this.fixed;
  }

  get looseWords(): readonly string[] {
    return this.loose;
  }
}
