import { createHash } from 'node:crypto';

import type { SessionPrompt, SessionResumability } from '../adapter.types';

/** What two copies of one picture share, wherever each is kept. */
export function pictureDigest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * What a session holds of the last of `prompts`, oldest first, by the user
 * messages it `saved`. A saved message carrying a prompt's id is that prompt.
 * Otherwise a CLI may wrap a prompt (host context, its own tags) or re-flow its
 * whitespace, so a saved message counts when it holds the prompt on lines, or
 * between tags, of its own: a short one inside a sentence is not it. Pictures
 * must be the same ones by their digests, so one its CLI re-encoded proves
 * nothing without the id. Each prompt is looked for after the message holding
 * the one before it, so a CLI's own context message or an earlier identical
 * prompt cannot stand in for the last; an earlier prompt found nowhere (cut off
 * before its CLI saved it) is passed over, and one with no picture goes by its
 * words, since an imported message's row does not name its pictures.
 */
export function sessionResumabilityOf(
  saved: readonly SessionPrompt[],
  prompts: readonly SessionPrompt[],
): SessionResumability {
  if (saved.length === 0) {
    return 'unsaved';
  }
  const wanted = prompts
    .map((prompt) => ({ ...prompt, text: squashWhitespace(prompt.text) }))
    .filter(({ text, images = [] }) => text !== '' || images.length > 0);
  const asked = wanted.pop();
  if (asked === undefined) {
    return 'resumable';
  }
  const ids = new Set([asked, ...wanted].flatMap(({ id }) => id ?? []));
  const kept = saved.map((prompt) => ({
    ...prompt,
    text: squashInlineWhitespace(prompt.text),
    id: ids.has(prompt.id ?? '') ? prompt.id : null,
  }));
  let from = 0;
  for (const earlier of wanted) {
    const at = savedIndexOf(
      kept,
      earlier.images?.length === 0
        ? { ...earlier, images: undefined }
        : earlier,
      from,
    );
    if (at !== -1) {
      from = at + 1;
    }
  }
  if (savedIndexOf(kept, asked, from) !== -1) {
    return 'resumable';
  }
  return asked.text === '' ? 'unknown' : 'prompt-missing';
}

function savedIndexOf(
  saved: readonly SessionPrompt[],
  wanted: SessionPrompt,
  from: number,
): number {
  const byId = saved.findIndex(
    ({ id }) => typeof id === 'string' && id === wanted.id,
  );
  return byId !== -1
    ? byId
    : saved.findIndex(
        (prompt, at) =>
          at >= from && prompt.id === null && holdsContent(prompt, wanted),
      );
}

function holdsContent(saved: SessionPrompt, wanted: SessionPrompt): boolean {
  return wanted.text === ''
    ? sameDigests(saved.images, wanted.images)
    : holdsLines(saved.text, wanted.text) &&
        (saved.images === undefined ||
          wanted.images === undefined ||
          sameDigests(saved.images, wanted.images));
}

function sameDigests(
  one: readonly string[] | undefined,
  other: readonly string[] | undefined,
): boolean {
  return (
    one?.length === other?.length &&
    (one ?? []).every((digest, at) => digest === other?.[at])
  );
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
