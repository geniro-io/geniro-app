import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';

import { ScriptCapabilityError } from '../script-capability';

export function isWithin(root: string, path: string): boolean {
  return (
    path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
  );
}

/** A path as the script wrote it, made absolute against the turn's folder. */
export function askedPath(path: string, folder: string): string {
  return isAbsolute(path) ? resolve(path) : resolve(folder, path);
}

/**
 * The real path of `path` when it lies in one of `roots` — a symlink that
 * leads out of them is refused like a path written outside them. `use` words
 * the refusal for a folder a command runs in rather than a file read.
 */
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

export async function readablePath(
  path: string,
  roots: readonly string[],
  use: 'read' | 'use' = 'read',
): Promise<string> {
  const [folder] = roots;
  if (folder === undefined) {
    throw new ScriptCapabilityError(
      'this chat has no folder a script may read',
    );
  }
  const asked = askedPath(path, folder);
  const outside = new ScriptCapabilityError(
    `${path} is outside the folders this chat may ${use}`,
  );
  let real: string;
  try {
    real = await realpath(asked);
  } catch (err) {
    if (!roots.some((root) => isWithin(root, asked))) {
      throw outside;
    }
    const code = (err as NodeJS.ErrnoException).code;
    throw new ScriptCapabilityError(
      code === 'ENOENT'
        ? `${path} does not exist`
        : `${path} cannot be read: ${code ?? String(err)}`,
    );
  }
  if (!roots.some((root) => isWithin(root, real))) {
    throw outside;
  }
  return real;
}
