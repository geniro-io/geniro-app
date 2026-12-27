/**
 * Text that would show the user something other than what it holds — the one
 * rule for every short text an agent writes onto a card (an action's label and
 * message, a team proposal's summary): any
 * control, any format character (bidi overrides, isolates and marks,
 * zero-width characters, invisible tags), anything Unicode says to draw as
 * nothing, and the line and paragraph separators. Emoji stay usable, and only
 * by position: a joiner between two pictographs (a skin tone or a
 * presentation selector may sit before it), and one presentation selector
 * straight after an emoji. Every other variation selector is refused — they
 * draw as nothing, so a run of them could carry text nobody sees.
 */
const HIDDEN_TEXT =
  /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/u;
const EMOJI_JOINER =
  /(?<=\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]?)\u200D(?=\p{Extended_Pictographic})/gu;
const EMOJI_PRESENTATION = /(?<=\p{Emoji}\p{Emoji_Modifier}?)[\uFE0E\uFE0F]/gu;

/** `lineBreaks`: a message may hold tabs and newlines; a label is one line. */
export function hasHiddenText(value: string, lineBreaks: boolean): boolean {
  const visible = value
    .replace(EMOJI_JOINER, '')
    .replace(EMOJI_PRESENTATION, '');
  return HIDDEN_TEXT.test(
    lineBreaks ? visible.replace(/[\t\n\r]/g, '') : visible,
  );
}

const HIDDEN_TEXT_EVERYWHERE = new RegExp(HIDDEN_TEXT.source, 'gu');
const EMOJI_MARKS = new RegExp(
  `${EMOJI_JOINER.source}|${EMOJI_PRESENTATION.source}`,
  'gu',
);

/**
 * `value` with what {@link hasHiddenText} objects to taken out: emoji keep their
 * marks, and with `lineBreaks` the tabs and newlines stay.
 */
export function withoutHiddenText(value: string, lineBreaks: boolean): string {
  const clean = (part: string): string =>
    part.replace(HIDDEN_TEXT_EVERYWHERE, (hidden) =>
      lineBreaks && /[\t\n\r]/.test(hidden) ? hidden : '',
    );
  let kept = '';
  let from = 0;
  for (const mark of value.matchAll(EMOJI_MARKS)) {
    kept += clean(value.slice(from, mark.index)) + mark[0];
    from = mark.index + mark[0].length;
  }
  return kept + clean(value.slice(from));
}

/** Each hidden character of a text of several lines once, as `U+202E`. */
export function hiddenCharactersOf(value: string): string[] {
  const visible = value
    .replace(EMOJI_JOINER, '')
    .replace(EMOJI_PRESENTATION, '')
    .replace(/[\t\n\r]/g, '');
  return [...new Set(visible.match(HIDDEN_TEXT_EVERYWHERE) ?? [])].map(
    (character) =>
      `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
  );
}

/** `value` with every hidden character (see {@link hasHiddenText}) turned into a space. */
export function hiddenTextAsSpaces(value: string): string {
  return value.replace(HIDDEN_TEXT_EVERYWHERE, ' ');
}
