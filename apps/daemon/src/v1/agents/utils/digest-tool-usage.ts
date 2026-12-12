import {
  type DigestToolUsage,
  DigestToolUsageSchema,
  SYSTEM_DIGEST_TOOL_USAGE_ROWS,
} from '../chat.types';
import { asRecord } from './json-util';

/** The usage counters a frozen digest holds, every row; null when it holds none. */
export function toolUsageIn(digest: unknown): DigestToolUsage | null {
  const parsed = DigestToolUsageSchema.safeParse(asRecord(digest)?.toolUsage);
  return parsed.success ? parsed.data : null;
}

/** A frozen reading as view=digest lists it: its first rows, the rest counted. */
export function shownToolUsage(usage: DigestToolUsage): DigestToolUsage {
  const rows = usage.rows.slice(0, SYSTEM_DIGEST_TOOL_USAGE_ROWS);
  return {
    ...usage,
    rows,
    leftOut: usage.leftOut + usage.rows.length - rows.length,
  };
}
