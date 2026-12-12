import { describe, expect, it } from 'vitest';

import {
  type DigestToolUsage,
  SYSTEM_DIGEST_TOOL_USAGE_ROWS,
} from '../chat.types';
import { shownToolUsage } from './digest-tool-usage';

function usage(rows: number, leftOut = 0): DigestToolUsage {
  return {
    asOf: '2026-11-27T10:00:00.000Z',
    countingSince: null,
    liveSince: null,
    subjects: rows + leftOut,
    calls: rows,
    leftOut,
    rows: Array.from({ length: rows }, (_, i) => ({
      kind: 'tool' as const,
      name: `t${i}`,
      source: '',
      calls: 1,
      subagent: 0,
      errors: 0,
      refused: 0,
      avgMs: null,
      avgChars: null,
      firstAt: null,
      lastAt: null,
      knownSince: null,
      offered: null,
      removable: false,
    })),
    neverCalled: [],
  };
}

describe('shownToolUsage', () => {
  it('keeps the first rows up to the cap and counts the rest', () => {
    const shown = shownToolUsage(usage(SYSTEM_DIGEST_TOOL_USAGE_ROWS + 2));

    expect(shown.rows).toHaveLength(SYSTEM_DIGEST_TOOL_USAGE_ROWS);
    expect(shown.rows.at(-1)?.name).toBe(
      `t${SYSTEM_DIGEST_TOOL_USAGE_ROWS - 1}`,
    );
    expect(shown.leftOut).toBe(2);
    expect(shown.subjects).toBe(SYSTEM_DIGEST_TOOL_USAGE_ROWS + 2);
  });

  it('keeps the count of a reading frozen already cut', () => {
    expect(shownToolUsage(usage(SYSTEM_DIGEST_TOOL_USAGE_ROWS, 7))).toEqual(
      usage(SYSTEM_DIGEST_TOOL_USAGE_ROWS, 7),
    );
  });
});
