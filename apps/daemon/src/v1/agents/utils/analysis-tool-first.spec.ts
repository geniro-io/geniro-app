import { describe, expect, it } from 'vitest';

import {
  loadedRules,
  namesTool,
  ruleAbout,
  undoneFailuresOf,
} from './analysis-tool-first';
import type { FailureGroup } from './failure-groups';

const RULES = loadedRules(
  'Project: acme-web\nA shop for widgets.\n- Check every published page renders before you report it.',
);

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

describe('loadedRules and ruleAbout', () => {
  it('reads the rule lines of loaded instructions, never the project line', () => {
    expect(RULES).toEqual([
      'Check every published page renders before you report it.',
    ]);
  });

  it('finds the rule a rewrite or an added sentence is about, and no rule for an unrelated fact', () => {
    expect(
      ruleAbout(
        RULES,
        'Check every published page renders: open the published page itself, then report it. Reading a local HTML file is not a render check.',
      ),
    ).toBe(RULES[0]);
    expect(
      ruleAbout(
        RULES,
        'A published page is checked by opening the published page itself before you report that it renders, never a local preview file.',
      ),
    ).toBe(RULES[0]);
    expect(
      ruleAbout(
        RULES,
        'The acme-web stand lives in ~/acme-stand; start it with npm run stand.',
      ),
    ).toBeNull();
  });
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
