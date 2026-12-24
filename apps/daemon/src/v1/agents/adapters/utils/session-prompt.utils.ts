import type { SessionResumability } from '../adapter.types';

/**
 * What a session whose saved user messages are `userTexts` holds of the last
 * of `prompts`, the briefs of a thread's calls oldest first. A CLI may wrap a
 * prompt (host context, its own tags) or re-flow its whitespace, so a saved
 * message counts when it holds the prompt on lines, or between tags, of its
 * own: a short one inside a sentence is not it. Each brief is looked for
 * after the message holding the one before it, so a CLI's own context message
 * or an earlier identical brief cannot stand in for the last; an earlier brief
 * found nowhere (a call cut off before its CLI saved it) is passed over.
 */
export function sessionResumabilityOf(
  userTexts: readonly string[],
  prompts: readonly string[],
): SessionResumability {
  if (userTexts.length === 0) {
    return 'unsaved';
  }
  const wanted = prompts.map(squashWhitespace).filter((text) => text !== '');
  const asked = wanted.pop();
  if (asked === undefined) {
    return 'resumable';
  }
  const saved = userTexts.map(squashInlineWhitespace);
  let from = 0;
  for (const earlier of wanted) {
    const at = savedIndexOf(saved, earlier, from);
    if (at !== -1) {
      from = at + 1;
    }
  }
  return savedIndexOf(saved, asked, from) === -1
    ? 'prompt-missing'
    : 'resumable';
}

function savedIndexOf(
  saved: readonly string[],
  wanted: string,
  from: number,
): number {
  for (let at = from; at < saved.length; at += 1) {
    if (holdsLines(saved[at]!, wanted)) {
      return at;
    }
  }
  return -1;
}

function holdsLines(text: string, wanted: string): boolean {
  const flat = text.replaceAll('\n', ' ');
  for (
    let start = flat.indexOf(wanted);
    start !== -1;
    start = flat.indexOf(wanted, start + 1)
  ) {
    const before = text[start - 1] ?? '\n';
    const after = text[start + wanted.length] ?? '\n';
    if ('\n>'.includes(before) && '\n<'.includes(after)) {
      return true;
    }
  }
  return false;
}

function squashWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function squashInlineWhitespace(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, (run) => (run.includes('\n') ? '\n' : ' '));
}
