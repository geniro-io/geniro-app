/** The look of code inside a sentence; a surface adds its own wrapping rule. */
export const INLINE_CODE_CLASS =
  'rounded-[4px] bg-accent px-[5px] py-[1px] font-mono text-[12.5px]';

/**
 * A line cut into text and code spans: a run of backticks opens a span that
 * the next run of the same length closes, and a run nothing closes is text.
 */
export function codeSpans(line: string): { code: boolean; text: string }[] {
  const parts: { code: boolean; text: string }[] = [];
  const runs = [...line.matchAll(/`+/g)];
  let from = 0;
  for (let at = 0; at < runs.length; at += 1) {
    const opening = runs[at]!;
    const closing = runs.findIndex(
      (run, index) => index > at && run[0].length === opening[0].length,
    );
    if (closing === -1) {
      continue;
    }
    const start = opening.index;
    const end = runs[closing]!.index;
    const inner = line.slice(start + opening[0].length, end);
    parts.push({ code: false, text: line.slice(from, start) });
    parts.push({
      code: true,
      text: /^ .*[^ ].* $/.test(inner) ? inner.slice(1, -1) : inner,
    });
    from = end + opening[0].length;
    at = closing;
  }
  parts.push({ code: false, text: line.slice(from) });
  return parts;
}
