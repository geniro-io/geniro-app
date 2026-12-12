import {
  type DigestToolUsage,
  SYSTEM_DIGEST_TOOL_USAGE_ROWS,
} from '../chat.types';

/** A frozen reading as view=digest lists it: its first rows, the rest counted. */
export function shownToolUsage(usage: DigestToolUsage): DigestToolUsage {
  const rows = usage.rows.slice(0, SYSTEM_DIGEST_TOOL_USAGE_ROWS);
  return {
    ...usage,
    rows,
    leftOut: usage.leftOut + usage.rows.length - rows.length,
  };
}
