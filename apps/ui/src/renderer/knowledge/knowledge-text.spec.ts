// The weekday and date fallbacks render in the LOCAL zone; pin it before the
// first Date formatting.
process.env.TZ = 'UTC';

import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aKnowledgeRevision } from '../__fixtures__/knowledge';
import {
  byLine,
  diffFigures,
  highlightRuns,
  indexStateOf,
  revisionLabel,
  timeAgo,
  whoOf,
} from './knowledge-text';

const agent = { actor: 'agent', runId: 'run-1' } as const;

describe('byLine', () => {
  it('names the user', () => {
    expect(
      byLine(
        { actor: 'user', runId: null, agentKind: null, model: null },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('You');
  });

  it('names an agent by its published short name and model', () => {
    expect(
      byLine(
        { ...agent, agentKind: 'claude', model: 'opus' },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Claude · opus');
    expect(
      byLine(
        { ...agent, agentKind: 'cursor-agent', model: 'gpt-5' },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Cursor · gpt-5');
  });

  it('says agent once when neither the CLI nor the model is known', () => {
    expect(
      byLine({ ...agent, agentKind: null, model: null }, PUBLISHED_IDENTITIES),
    ).toBe('an agent');
  });

  it('keeps the model of an agent whose CLI is not known', () => {
    expect(
      byLine(
        { ...agent, agentKind: null, model: 'opus' },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('an agent · opus');
  });

  it('marks a known CLI with no model as an agent', () => {
    expect(
      byLine(
        { ...agent, agentKind: 'codex', model: null },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Codex · agent');
  });
});

const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

describe('indexStateOf', () => {
  it('reads an unreviewed active document as search only, a reviewed one as indexed', () => {
    expect(indexStateOf({ status: 'active', approvedAt: null })).toBe(
      'search-only',
    );
    expect(indexStateOf({ status: 'active', approvedAt: 'x' })).toBe('indexed');
  });

  it('puts archived and waiting-as-new ahead of review', () => {
    expect(indexStateOf({ status: 'archived', approvedAt: null })).toBe(
      'archived',
    );
    expect(indexStateOf({ status: 'proposed', approvedAt: null })).toBe(
      'waiting',
    );
  });
});

describe('timeAgo', () => {
  it('reads minutes, hours, then a calendar day, a weekday and a date', () => {
    expect(timeAgo(ago(20_000), NOW)).toBe('just now');
    expect(timeAgo(ago(12 * 60_000), NOW)).toBe('12m ago');
    expect(timeAgo(ago(2 * 3_600_000), NOW)).toBe('2h ago');
    expect(timeAgo(ago(30 * 3_600_000), NOW)).toBe('yesterday');
    expect(timeAgo(ago(3 * 86_400_000), NOW)).toBe('Fri');
    const older = timeAgo(ago(20 * 86_400_000), NOW);
    expect(older).toMatch(/\b10\b/);
    expect(older).not.toMatch(/ago|yesterday/);
  });
});

describe('diffFigures', () => {
  it('counts the lines inside the hunks, not the file headers', () => {
    expect(
      diffFigures(
        '--- a/x\n+++ b/x\n@@ -1,2 +1,3 @@\n keep\n-old\n+new\n+more',
      ),
    ).toEqual({ added: 2, removed: 1 });
    expect(diffFigures('')).toEqual({ added: 0, removed: 0 });
  });
});

describe('highlightRuns', () => {
  it('flags each matched word, case-insensitively, and nothing without a query', () => {
    expect(highlightRuns('Gateway client rules', 'gateway RULES')).toEqual([
      { text: 'Gateway', hit: true },
      { text: ' client ', hit: false },
      { text: 'rules', hit: true },
    ]);
    expect(highlightRuns('abc', '  ')).toEqual([{ text: 'abc', hit: false }]);
  });

  it('takes regex characters in a query literally', () => {
    expect(highlightRuns('a (b) c', '(b)')).toEqual([
      { text: 'a ', hit: false },
      { text: '(b)', hit: true },
      { text: ' c', hit: false },
    ]);
  });
});

describe('whoOf and revisionLabel', () => {
  it('names the user "you" and an agent by its published short name', () => {
    expect(
      whoOf(
        { actor: 'user', runId: null, agentKind: null, model: null },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('you');
    expect(
      whoOf(
        { ...agent, agentKind: 'claude', model: null },
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Claude');
  });

  it('says Approved by you for an agent write that was decided', () => {
    const source = {
      ...agent,
      agentKind: 'claude' as const,
      model: null,
      memberId: null,
    };
    expect(
      revisionLabel(
        aKnowledgeRevision({ source, decidedAt: '2026-11-01T00:00:00.000Z' }),
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Approved by you · from Claude');
    expect(
      revisionLabel(
        aKnowledgeRevision({ source, decidedAt: null }),
        PUBLISHED_IDENTITIES,
      ),
    ).toBe('Saved by Claude');
  });
});
