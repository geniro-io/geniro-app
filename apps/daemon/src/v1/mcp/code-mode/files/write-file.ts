import { randomUUID } from 'node:crypto';
import {
  chmod,
  lstat,
  realpath,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { ScriptCapabilityError } from '../script-capability';
import { askedPath, isWithin } from './readable-path';

/** How far into a file a NUL byte marks it as not text. */
export const BINARY_SNIFF_BYTES = 8000;

/**
 * Write `content` to `path` whole or not at all: into a new file beside it,
 * then renamed over it, so a reader never sees half of it and a failure
 * leaves the old file as it was. `mode` keeps an existing file's permissions.
 */
export async function writeWhole(
  path: string,
  content: string,
  mode: number | null,
): Promise<void> {
  const temporary = join(
    dirname(path),
    `.${basename(path)}.geniro-${randomUUID().slice(0, 8)}.tmp`,
  );
  try {
    await writeFile(temporary, content, { flag: 'wx', mode: mode ?? 0o666 });
    if (mode !== null) {
      await chmod(temporary, mode);
    }
    await rename(temporary, path);
  } catch (err) {
    await unlink(temporary).catch(() => undefined);
    throw err;
  }
}

/**
 * Where a script's write of `path` lands, as a real path inside one of
 * `roots`: an existing file (a link to one inside the roots resolved to it),
 * or a new one whose nearest existing folder lies inside them — so neither a
 * link nor a missing folder leads a write out. `exists` says which.
 */
export async function writablePath(
  path: string,
  roots: readonly string[],
): Promise<{ real: string; exists: boolean }> {
  const [folder] = roots;
  if (folder === undefined) {
    throw new ScriptCapabilityError(
      'this chat has no folder a script may write',
    );
  }
  const outside = new ScriptCapabilityError(
    `${path} is outside the folders this chat may write`,
  );
  const asked = askedPath(path, folder);
  const inRoots = (real: string): boolean =>
    roots.some((root) => isWithin(root, real));
  const real = await realpath(asked).catch((err: unknown) => {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return null;
    }
    throw new ScriptCapabilityError(
      `${path} cannot be written: ${code ?? String(err)}`,
    );
  });
  if (real !== null) {
    if (!inRoots(real)) {
      throw outside;
    }
    return { real, exists: true };
  }
  if ((await lstat(asked).catch(() => null))?.isSymbolicLink() === true) {
    throw new ScriptCapabilityError(
      `${path} is a link to a file that does not exist`,
    );
  }
  const missing: string[] = [basename(asked)];
  for (let dir = dirname(asked); ; dir = dirname(dir)) {
    const found = await realpath(dir).catch(() => null);
    if (found !== null) {
      if (!inRoots(found)) {
        throw outside;
      }
      return { real: join(found, ...missing.reverse()), exists: false };
    }
    if (dirname(dir) === dir) {
      throw outside;
    }
    missing.push(basename(dir));
  }
}

/** A file's bytes as UTF-8 text, or a refusal when they are not text. */
export function textOf(bytes: Buffer, path: string): string {
  const text = bytes.toString('utf8');
  if (
    bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0) ||
    !Buffer.from(text, 'utf8').equals(bytes)
  ) {
    throw new ScriptCapabilityError(`${path} is not a UTF-8 text file`);
  }
  return text;
}

/** How many times `part` occurs in `text`, without overlapping. */
export function occurrences(text: string, part: string): number {
  let count = 0;
  for (
    let at = text.indexOf(part);
    at !== -1;
    at = text.indexOf(part, at + part.length)
  ) {
    count += 1;
  }
  return count;
}

/**
 * `text` with `oldText` replaced by `newText`: the one occurrence, or every
 * one when `all` — refused, naming the count, when there is none or more
 * than one and `all` was not asked for.
 */
export function replaced(
  text: string,
  path: string,
  oldText: string,
  newText: string,
  all: boolean,
): { text: string; replacements: number } {
  const count = occurrences(text, oldText);
  if (count === 0) {
    const made =
      newText !== '' && text.includes(newText)
        ? '; it already contains the new text, so this edit may have been made already'
        : '';
    throw new ScriptCapabilityError(
      `${path} does not contain the text to replace${made}`,
    );
  }
  if (count > 1 && !all) {
    throw new ScriptCapabilityError(
      `${path} contains the text to replace ${count} times; pass {all: true} to replace every one, or include more of the surrounding text to pick one`,
    );
  }
  if (all) {
    return { text: text.split(oldText).join(newText), replacements: count };
  }
  const at = text.indexOf(oldText);
  return {
    text: text.slice(0, at) + newText + text.slice(at + oldText.length),
    replacements: 1,
  };
}
