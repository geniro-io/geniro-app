import { realpath } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';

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
