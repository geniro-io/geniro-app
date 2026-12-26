import type { z } from 'zod';

import { AskActionSchema, type UserFlag, UserFlagSchema } from '../chat.types';
import { parseJsonColumn } from './json-util';

/** A flag written before it could name what it asks for reads as a plain decision. */
const StoredUserFlagSchema = UserFlagSchema.extend({
  action: AskActionSchema.nullable().default(null),
});

/** A run's standing flag as `Run.userFlag` holds it; null for none or an unreadable column. */
export function readUserFlag(raw: string | null | undefined): UserFlag | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const parsed = StoredUserFlagSchema.safeParse(parseJsonColumn(raw));
  return parsed.success ? parsed.data : null;
}

export function writeUserFlag(
  flag: z.input<typeof StoredUserFlagSchema>,
): string {
  return JSON.stringify(flag);
}
