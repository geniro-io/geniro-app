import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/**
 * Where `binary` would be found and run, or null: a path is checked as given,
 * a bare name against every `PATH` entry, the way a spawn resolves it.
 */
export function executableOnPath(
  binary: string,
  path: string | undefined = process.env.PATH,
  accept: (candidate: string) => boolean = () => true,
): string | null {
  const candidates = binary.includes('/')
    ? [binary]
    : (path ?? '')
        .split(delimiter)
        .filter((directory) => directory.length > 0)
        .map((directory) => join(directory, binary));
  return (
    candidates.find((candidate) => {
      try {
        accessSync(candidate, constants.X_OK);
        return statSync(candidate).isFile() && accept(candidate);
      } catch {
        return false;
      }
    }) ?? null
  );
}

/** Whether {@link executableOnPath} finds `binary`. */
export function isExecutableOnPath(
  binary: string,
  path: string | undefined = process.env.PATH,
): boolean {
  return executableOnPath(binary, path) !== null;
}
