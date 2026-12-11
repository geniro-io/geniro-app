import { type UserFlag, UserFlagSchema } from '../chat.types';
import { parseJsonColumn } from './json-util';

/** A run's standing flag as `Run.userFlag` holds it; null for none or an unreadable column. */
export function readUserFlag(raw: string | null | undefined): UserFlag | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const parsed = UserFlagSchema.safeParse(parseJsonColumn(raw));
  return parsed.success ? parsed.data : null;
}

export function writeUserFlag(flag: UserFlag): string {
  return JSON.stringify(flag);
}
