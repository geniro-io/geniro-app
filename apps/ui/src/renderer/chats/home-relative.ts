import { shortenPath } from './directory-select';

/** `~/code/atlas-web` when the path sits under the home folder, the short form otherwise. */
export function homeRelative(home: string | null): (path: string) => string {
  if (home === null || home === '') {
    return shortenPath;
  }
  return (path) =>
    path === home || path.startsWith(`${home}/`)
      ? `~${path.slice(home.length)}`
      : shortenPath(path);
}
