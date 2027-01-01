import { readFile, writeFile } from 'node:fs/promises';

/** The rule version the last finished sweep ran under, or null when none finished. */
export async function readSweptVersion(path: string): Promise<number | null> {
  try {
    const version = Number.parseInt(await readFile(path, 'utf8'), 10);
    return Number.isNaN(version) ? null : version;
  } catch {
    return null;
  }
}

export function writeSweptVersion(
  path: string,
  version: number,
): Promise<void> {
  return writeFile(path, `${version}\n${new Date().toISOString()}\n`, 'utf8');
}
