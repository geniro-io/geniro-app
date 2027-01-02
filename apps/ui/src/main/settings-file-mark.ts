import { createHash } from 'node:crypto';

/** Tells a settings file laid beside a chat's code from the same one changed since. */
export function settingsFileMark(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}
