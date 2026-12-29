import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { aKnowledgeRevision } from '../__fixtures__/knowledge';
import { proposerOf } from './knowledge-review-actions';

describe('proposerOf', () => {
  it('names the proposing agent by its published short name, never its wire id', () => {
    const revision = aKnowledgeRevision({
      source: {
        actor: 'agent',
        runId: 'run-1',
        agentKind: 'cursor-agent',
        model: null,
        memberId: null,
      },
    });

    expect(proposerOf(revision, PUBLISHED_IDENTITIES)).toBe('Cursor');
  });

  it('says An agent when the proposal names no CLI', () => {
    const revision = aKnowledgeRevision({
      source: {
        actor: 'agent',
        runId: 'run-1',
        agentKind: null,
        model: null,
        memberId: null,
      },
    });

    expect(proposerOf(revision, PUBLISHED_IDENTITIES)).toBe('An agent');
  });
});
