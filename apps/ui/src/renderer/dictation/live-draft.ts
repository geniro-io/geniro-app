interface Span {
  start: number;
  end: number;
  /** The selected text these words took the place of. */
  instead: string;
}

/** What turned one text into another: `from`..`to` of the old one became `text`. */
export interface TextChange {
  from: number;
  to: number;
  text: string;
}

/** The smallest single change between two texts; `caret`, where the new characters end, says which of equal ones they are. */
export function changeBetween(
  before: string,
  after: string,
  caret = after.length,
): TextChange {
  const shorter = Math.min(before.length, after.length);
  let tail = 0;
  while (
    tail < shorter &&
    tail < after.length - caret &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  let from = 0;
  while (from < shorter - tail && before[from] === after[from]) {
    from += 1;
  }
  while (
    tail < shorter - from &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  return {
    from,
    to: before.length - tail,
    text: after.slice(from, after.length - tail),
  };
}

export function applyChange(text: string, change: TextChange): string {
  return text.slice(0, change.from) + change.text + text.slice(change.to);
}

/** Where a caret stands after a change; one at its very end goes on with it. */
export function caretAfter(caret: number, change: TextChange): number {
  if (caret >= change.to) {
    return caret + change.text.length - (change.to - change.from);
  }
  return Math.min(caret, change.from + change.text.length);
}

/**
 * A draft while it is dictated into: which of its characters dictation wrote,
 * and where the next words go. The first words take the place of what was
 * selected, as typed ones do. What the user types is theirs: an edit inside
 * the dictated words, or at their end, closes them, and the next words go on
 * after it.
 */
export class LiveDraft {
  /** The piece still being written. */
  private open: Span;
  /** The open piece still holds the selected text, which the first words will replace. */
  private waiting: boolean;
  private closed: Span[] = [];
  private edited = false;

  constructor(
    public text: string,
    start: number,
    end = start,
  ) {
    this.open = { start, end, instead: text.slice(start, end) };
    this.waiting = start < end;
  }

  /** The selected text the first words will take the place of. */
  get selected(): { start: number; end: number } | null {
    return this.waiting ? this.open : null;
  }

  /** The user has not touched the draft since the recording began. */
  get untouched(): boolean {
    return !this.edited;
  }

  /** No dictated word is left in it, and nothing is missing from it for one. */
  get empty(): boolean {
    return [...(this.waiting ? [] : [this.open]), ...this.closed].every(
      ({ start, end, instead }) => start === end && instead === '',
    );
  }

  /** Where the open piece ends. */
  get end(): number {
    return this.open.end;
  }

  /** Takes over what the draft holds now. True when that closed the open piece. */
  sync(text: string, caret?: number): boolean {
    if (text === this.text) {
      return false;
    }
    const change = changeBetween(this.text, text, caret);
    const { open } = this;
    this.text = text;
    this.edited = true;
    const grown = change.text.length - (change.to - change.from);
    const typedAtEnd = change.from === open.end && change.text !== '';
    if (change.from >= open.end && !typedAtEnd) {
      this.closed = shifted(this.closed, change, grown);
      return false;
    }
    if (change.to <= open.start && !typedAtEnd) {
      this.closed = shifted(this.closed, change, grown);
      this.open = {
        ...open,
        start: open.start + grown,
        end: open.end + grown,
      };
      return false;
    }
    this.closed = shifted(
      this.waiting ? this.closed : [...this.closed, open],
      change,
      grown,
    );
    const at = Math.max(open.end + grown, change.from + change.text.length);
    this.openAt(at);
    return true;
  }

  /** Leaves the words written so far as they are; the next ones go after them. */
  close(): void {
    this.edited = true;
    if (!this.waiting) {
      this.closed.push(this.open);
    }
    this.openAt(this.open.end);
  }

  private openAt(at: number): void {
    this.open = { start: at, end: at, instead: '' };
    this.waiting = false;
  }

  /** What writing these words into the open piece changes. */
  changeFor(words: readonly string[]): TextChange {
    const { start, end, instead } = this.open;
    const before = this.text.slice(0, start);
    const after = this.text.slice(end);
    const spoken =
      words.length === 0
        ? instead
        : `${before === '' || /\s$/.test(before) ? '' : ' '}${words.join(' ')}${
            after === '' || /^\s/.test(after) ? '' : ' '
          }`;
    return changeBetween(
      this.text,
      before + spoken + after,
      start + spoken.length,
    );
  }

  write(words: readonly string[]): void {
    const change = this.changeFor(words);
    const length = this.text.length;
    this.text = applyChange(this.text, change);
    this.open.end += this.text.length - length;
    this.waiting = words.length === 0 && this.open.instead !== '';
  }

  /** Takes every dictated word out, puts back what they replaced, and leaves what the user typed. */
  clear(): void {
    for (const { start, end, instead } of [this.open, ...this.closed].sort(
      (a, b) => b.start - a.start,
    )) {
      this.text = this.text.slice(0, start) + instead + this.text.slice(end);
    }
    this.closed = [];
    this.openAt(this.text.length);
  }
}

function shifted(
  spans: readonly Span[],
  { from, to, text }: TextChange,
  grown: number,
): Span[] {
  return spans.flatMap(({ start, end, instead }) => {
    if (end <= from) {
      return [{ start, end, instead }];
    }
    if (start >= to) {
      return [{ start: start + grown, end: end + grown, instead }];
    }
    return [
      { start: Math.min(start, from), end: from, instead },
      {
        start: from + text.length,
        end: Math.max(from, end - (to - from)) + text.length,
        instead: '',
      },
    ].filter((span) => span.end > span.start || span.instead !== '');
  });
}
