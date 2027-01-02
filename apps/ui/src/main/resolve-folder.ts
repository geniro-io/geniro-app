import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, normalize } from 'node:path';

/** The folder a typed path names on this machine, `~` included, or the sentence that says why not. */
export async function resolveFolder(typed: string): Promise<string> {
  const path = normalize(
    typed === '~' || typed.startsWith('~/')
      ? join(homedir(), typed.slice(1))
      : typed,
  );
  if (!path.startsWith('/')) {
    throw new Error('Write the whole path, from / or ~.');
  }
  const found = await stat(path).catch(() => null);
  if (found === null) {
    throw new Error(`There is no folder at ${path}.`);
  }
  if (!found.isDirectory()) {
    throw new Error(`${path} is a file, not a folder.`);
  }
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}
