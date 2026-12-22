/**
 * What a script's `geniro.<name>(input)` resolves with, stated once for
 * `geniro.describe` and `execute`'s description alike.
 */
export const SCRIPT_RESULT_FORMAT =
  "It resolves with the tool's answer as data: when the whole answer is a JSON document, or the tool answers a note and then JSON, the parsed value, with that note added to `logs`; otherwise the answer's text. Pictures a call returns are attached to `execute`'s answer, not to the value.";

/** A tool's answer as a script receives it. */
export interface ScriptResult {
  value: unknown;
  /** The text before the JSON document, when the answer opened with one. */
  note: string | null;
}

function parsed(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * Read a tool's text answer into data. An answer that is JSON is parsed. Only
 * one the tool marked as `noteThenJson` is searched for its document, which
 * runs to the end from the start of a line (the earliest that parses): any
 * other text may end with a line of JSON its author typed.
 */
export function readScriptResult(
  text: string,
  noteThenJson = false,
): ScriptResult {
  const whole = parsed(text);
  if (whole.ok) {
    return { value: whole.value, note: null };
  }
  if (noteThenJson) {
    for (const line of text.matchAll(/\n[ \t]*(?=[[{])/g)) {
      const at = line.index;
      const document = parsed(text.slice(at + 1));
      if (document.ok) {
        const note = text.slice(0, at).trim();
        return { value: document.value, note: note === '' ? null : note };
      }
    }
  }
  return { value: text, note: null };
}
