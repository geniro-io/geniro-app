import { basename, sep } from 'node:path';

const SENSITIVE_FOLDERS = new Set(['.ssh', '.gnupg']);
const SENSITIVE_EXTENSIONS = ['.env', '.pem', '.key', '.p12', '.pfx'];
const SENSITIVE_NAMES = new Set([
  '.npmrc',
  '.netrc',
  '.git-credentials',
  '.pgpass',
]);
const SENSITIVE_PREFIXES = [
  '.env',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'credentials',
  '.credentials',
];
/** A CLI's login file, named by its folder and its name: `~/.docker/config.json`, `~/.kube/config`, `~/.aws/credentials`. */
const SENSITIVE_FOLDER_FILES = [
  ['.docker', 'config.json'],
  ['.kube', 'config'],
  ['.aws', 'credentials'],
  ['.codex', 'auth.json'],
];

/**
 * Whether a path names a file that usually holds a secret: an `.env` file, a
 * private key, a token or login file, or anything under `.ssh`. The file viewer
 * shows such a file only once the user confirms it, wherever it lives.
 */
export function isSensitivePath(path: string): boolean {
  const segments = path.split(sep).map((segment) => segment.toLowerCase());
  const name = basename(path).toLowerCase();
  const folder = segments.at(-2);
  return (
    segments.some((segment) => SENSITIVE_FOLDERS.has(segment)) ||
    SENSITIVE_NAMES.has(name) ||
    SENSITIVE_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
    SENSITIVE_EXTENSIONS.some((extension) => name.endsWith(extension)) ||
    SENSITIVE_FOLDER_FILES.some(
      ([parent, file]) => folder === parent && name === file,
    )
  );
}
