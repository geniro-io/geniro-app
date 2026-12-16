import { homedir } from 'node:os';
import { sep } from 'node:path';

/** `path` with the user's home folder written `~`. */
export function underHome(path: string): string {
  const home = homedir();
  return path.startsWith(`${home}${sep}`)
    ? `~${path.slice(home.length)}`
    : path;
}
