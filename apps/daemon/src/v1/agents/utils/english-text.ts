type Edit =
  | { find: string; replace: string }
  | { path: string; remove: true }
  | { path: string; value?: unknown };

/** Words quoted or set as code: a phrase the user types, a heading to copy. Never a whole rule. */
const QUOTED =
  /`[^`\n]{1,200}`|«[^»\n]{1,200}»|“[^”\n]{1,200}”|"[^"\n]{1,200}"/g;

/** A word of three letters or more outside the Latin script, or any ideograph, kana or hangul. */
const FOREIGN_WORD =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|(?:(?!\p{Script=Latin})\p{L}){3,}/u;

const SHOWN_CHARS = 120;

/**
 * The first line of `text` written outside the Latin script, whole, or null.
 * Quoted literals are left out. English cannot be told from another Latin-script
 * language here, so the analysis guide asks for English itself.
 */
export function notEnglishLineIn(text: string): string | null {
  const line = text
    .split('\n')
    .find((each) => FOREIGN_WORD.test(each.replace(QUOTED, '')));
  return line?.trim() ?? null;
}

/** {@link notEnglishLineIn}, clipped to what a refusal quotes. */
export function notEnglishIn(text: string): string | null {
  return notEnglishLineIn(text)?.slice(0, SHOWN_CHARS) ?? null;
}

/** What a member, block or stage is called or set to, rather than told. */
const NOT_INSTRUCTION_KEYS = new Set(['id', 'name', 'configDir', 'avatar']);

function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(stringsOf);
  }
  return typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, each]) =>
        NOT_INSTRUCTION_KEYS.has(key) ? [] : stringsOf(each),
      )
    : [];
}

/** The first text these edits would write that is not English, or null. */
export function notEnglishInEdits(edits: readonly Edit[]): string | null {
  for (const edit of edits) {
    const written =
      'find' in edit
        ? [edit.replace]
        : 'remove' in edit ||
            NOT_INSTRUCTION_KEYS.has(edit.path.split('/').at(-1) ?? '')
          ? []
          : stringsOf(edit.value);
    for (const text of written) {
      const found = notEnglishIn(text);
      if (found !== null) {
        return found;
      }
    }
  }
  return null;
}
