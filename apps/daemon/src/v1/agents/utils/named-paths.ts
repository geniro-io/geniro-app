/**
 * What may follow a folder's path where a tool call names that folder itself
 * (or a file under it), in the payload's stored JSON text: a separator, a
 * quote or escape, shell punctuation. Requiring one is what keeps `/x/a` from
 * matching inside `/x/ab`.
 */
const PATH_ENDS = new Set([
  '/',
  '"',
  '\\',
  "'",
  ' ',
  ';',
  ')',
  '&',
  '|',
  ',',
  ':',
  '`',
  '>',
  '<',
  '}',
  ']',
]);

/**
 * The texts that name `path` in a payload persisted with `JSON.stringify` —
 * the path itself, and its form relative to the run's folder.
 *
 * An agent that created the folder from inside the run's own folder may name
 * it relatively (`.claude/worktrees/x`), so the relative form counts too — but
 * only with two segments or more: a lone `wt` would turn up in any command.
 */
export function namedPathForms(
  path: string,
  runFolders: readonly string[],
): string[] {
  const forms = new Set([path]);
  for (const folder of runFolders) {
    if (path.startsWith(`${folder}/`)) {
      const relative = path.slice(folder.length + 1);
      if (relative.includes('/')) {
        forms.add(relative);
      }
    }
  }
  return [...forms].map((form) => JSON.stringify(form).slice(1, -1));
}

/**
 * What may come right before a RELATIVE form for it to begin a path — a shell
 * word boundary or a quote — so `.claude/worktrees/x` is not found inside
 * another repository's `/elsewhere/.claude/worktrees/x`.
 */
const PATH_STARTS = new Set([
  ' ',
  '"',
  "'",
  '=',
  '(',
  '`',
  ';',
  '&',
  '|',
  ',',
  ':',
  '>',
  '<',
]);

/**
 * Whether `text` carries `form` as a path: followed by a path boundary, and —
 * for a relative form — beginning one (or after `./`). An absolute form begins
 * with `/`, which is its own left edge.
 */
export function namesForm(text: string, form: string): boolean {
  let at = text.indexOf(form);
  while (at !== -1) {
    const next = text[at + form.length];
    if (
      next !== undefined &&
      PATH_ENDS.has(next) &&
      (form.startsWith('/') || beginsPath(text, at))
    ) {
      return true;
    }
    at = text.indexOf(form, at + 1);
  }
  return false;
}

/** A form split at its last separator: the folder it sits in and its last segment. */
export interface FormFolder {
  folder: string;
  name: string;
}

/**
 * The folder a form is read through, or null when no folder reading answers
 * it: no folder before its last segment, an empty segment, or a segment a path
 * boundary ends (a space, a quote, an escape), which is matched as written.
 */
export function formFolder(form: string): FormFolder | null {
  const cut = form.lastIndexOf('/');
  if (cut <= 0) {
    return null;
  }
  const name = form.slice(cut + 1);
  if (name === '' || [...name].some((char) => PATH_ENDS.has(char))) {
    return null;
  }
  return { folder: form.slice(0, cut), name };
}

/**
 * The last segments a payload puts right after `<folder>/`, each followed by a
 * path boundary: for every form of that folder with a `formFolder`, the form
 * is named exactly when `namesForm` finds it here.
 */
export function namesAfter(text: string, folder: string): string[] {
  const lead = `${folder}/`;
  const names: string[] = [];
  let at = text.indexOf(lead);
  while (at !== -1) {
    if (folder.startsWith('/') || beginsPath(text, at)) {
      const from = at + lead.length;
      let to = from;
      while (to < text.length && !PATH_ENDS.has(text[to] ?? '')) {
        to += 1;
      }
      if (to > from && to < text.length) {
        names.push(text.slice(from, to));
      }
    }
    at = text.indexOf(lead, at + 1);
  }
  return names;
}

/** Line breaks and tabs, as the stored JSON text spells them. */
const ESCAPED_WHITESPACE = ['\\n', '\\t', '\\r'];

function beginsPath(text: string, at: number): boolean {
  const start = text.startsWith('./', at - 2) ? at - 2 : at;
  return (
    start === 0 ||
    PATH_STARTS.has(text[start - 1] ?? '') ||
    ESCAPED_WHITESPACE.some((escape) => text.startsWith(escape, start - 2))
  );
}
