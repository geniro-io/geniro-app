import { describe, expect, it } from 'vitest';

import { namesTool, undoneFailuresOf } from './analysis-tool-first';
import type { FailureGroup } from './failure-groups';

const group = (
  tool: string,
  examples: FailureGroup['examples'],
  extra: Partial<FailureGroup> = {},
): FailureGroup => ({
  tool,
  signature: 'x',
  count: examples.length,
  threads: 1,
  firstAt: '2026-12-19T10:00:00Z',
  lastAt: '2026-12-19T10:00:00Z',
  examples,
  error: 'refused',
  ...extra,
});

describe('namesTool', () => {
  it('matches the bare name as a word, never inside another name', () => {
    expect(
      namesTool('record_outcome should list its keys', 'record_outcome'),
    ).toBe(true);
    expect(namesTool('mcp__geniro__record_outcome', 'record_outcome')).toBe(
      true,
    );
    expect(namesTool('record_outcomes', 'record_outcome')).toBe(false);
  });
});

describe('undoneFailuresOf', () => {
  it("keeps the server's calls whose retry dropped input or never came, and nothing else", () => {
    const undone = undoneFailuresOf(
      [
        group('mcp__geniro__record_outcome', [
          {
            runId: 'r',
            seq: 32,
            retry: {
              seq: 37,
              failed: false,
              dropped: ['pr'],
              added: ['summary'],
            },
          },
          {
            runId: 'r',
            seq: 50,
            retry: { seq: 51, failed: false, dropped: [], added: ['summary'] },
          },
        ]),
        group('mcp__geniro__show_artifact', [
          { runId: 'r', seq: 27, retry: null },
        ]),
        group('mcp__geniro__goals', [{ runId: 'r', seq: 60 }]),
        group('mcp__geniro__execute', [{ runId: 'r', seq: 70, retry: null }]),
        group('mcp__geniro__execute', [{ runId: 'r', seq: 71 }], {
          rootTool: 'mcp__geniro__goals',
        }),
        group('Bash', [{ runId: 'r', seq: 80, retry: null }]),
      ],
      'mcp__geniro__',
      'execute',
    );

    expect(undone.map(({ tool, seq }) => [tool, seq])).toEqual([
      ['show_artifact', 27],
      ['record_outcome', 32],
    ]);
  });
});
