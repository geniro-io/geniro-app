import { basename, sep } from 'node:path';

const SENSITIVE_FOLDERS = new Set(['.ssh', '.gnupg']);
const SENSITIVE_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx'];
const SENSITIVE_NAMES = new Set(['.npmrc', '.netrc']);
const SENSITIVE_PREFIXES = [
  '.env',
  'id_rsa',
  'id_dsa',
  'id_ecdsa',
  'id_ed25519',
  'credentials',
];

/**
 * Whether a path names a file that usually holds a secret: an `.env` file, a
 * private key, a token file or anything under `.ssh`. The file viewer shows such
 * a file only once the user confirms it, wherever it lives.
 */
export function isSensitivePath(path: string): boolean {
  const name = basename(path).toLowerCase();
  return (
    path
      .split(sep)
      .some((segment) => SENSITIVE_FOLDERS.has(segment.toLowerCase())) ||
    SENSITIVE_NAMES.has(name) ||
    SENSITIVE_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
    SENSITIVE_EXTENSIONS.some((extension) => name.endsWith(extension))
  );
}
