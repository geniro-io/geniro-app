const ELLIPSIS = '…';
/** What is left of the verb before the file's name gives up a letter. */
const VERB_CHARS = 2;

/** The first step in `from`…`to` whose candidate fits, the candidates narrowing as the step grows. */
function firstFitting(
  from: number,
  to: number,
  candidate: (step: number) => string,
  fits: (text: string) => boolean,
): string | null {
  let low = from;
  let high = to + 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(candidate(middle))) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low <= to ? candidate(low) : null;
}

/**
 * A path, or a title naming one in backticks, cut to fit behind one ellipsis:
 * the start of the path gives way, so the folders beside the file stay.
 */
export function fitPath(
  text: string,
  fits: (candidate: string) => boolean,
): string {
  if (fits(text)) {
    return text;
  }
  const open = text.indexOf('`');
  const close = text.lastIndexOf('`');
  const quoted = open >= 0 && close > open;
  const before = quoted ? text.slice(0, open + 1) : '';
  const path = quoted ? text.slice(open + 1, close) : text;
  const after = quoted ? text.slice(close) : '';
  const name = path.lastIndexOf('/', path.length - 2);
  if (name < 0) {
    return text;
  }

  const fromStart = (at: number): string =>
    before + ELLIPSIS + path.slice(at) + after;
  const folders = firstFitting(1, name, fromStart, fits);
  if (folders !== null) {
    const at =
      path.length - (folders.length - before.length - 1 - after.length);
    const folder = path.indexOf('/', at);
    return folder >= 0 && folder < name ? fromStart(folder) : folders;
  }

  // The words between the verb and the path give way next, then the verb's end:
  // the file's name is the last thing cut.
  const verb = before.indexOf(' ') + 1;
  const unquoted = after.slice(1);
  const words = firstFitting(
    0,
    before.length - Math.min(VERB_CHARS, before.length),
    (cut) =>
      before.slice(0, before.length - cut) +
      ELLIPSIS +
      path.slice(name) +
      (cut === 0 ? after : unquoted),
    fits,
  );
  if (words !== null) {
    return words;
  }
  const nameFrom = (at: number): string =>
    before.slice(0, verb) + ELLIPSIS + path.slice(at) + unquoted;
  return (
    firstFitting(name + 1, path.length - 1, nameFrom, fits) ??
    nameFrom(path.length - 1)
  );
}
