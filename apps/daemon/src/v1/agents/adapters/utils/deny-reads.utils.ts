import { realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/**
 * A `sandbox-exec` profile that allows everything but reading `files`. macOS
 * compares the file's real path, so a file or folder reached through a link is
 * named by both spellings; a file that does not exist costs nothing.
 */
export function denyReadsProfile(files: readonly string[]): string {
  const paths = new Set(
    files.flatMap((file) => [
      file,
      join(realPathOr(dirname(file)), basename(file)),
      realPathOr(file),
    ]),
  );
  const literals = [...paths].map(
    (path) => `(literal ${JSON.stringify(path)})`,
  );
  return `(version 1)(allow default)(deny file-read* ${literals.join(' ')})`;
}

function realPathOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
