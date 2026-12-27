import { describe, expect, it } from 'vitest';

import { namedWorker, settleWorker, type WorkerFields } from './worker';

const row = (over: Partial<WorkerFields>): WorkerFields => ({
  teamSlug: null,
  agentId: null,
  agentKind: null,
  model: 'opus',
  effort: 'high',
  contextWindow: '1m',
  modelParameters: '{"fast":"on"}',
  approval: 'ask',
  configDir: '/accounts/work',
  ...over,
});

const NO_CLI_SETTINGS = {
  agentKind: null,
  model: null,
  effort: null,
  contextWindow: null,
  modelParameters: null,
  approval: null,
  configDir: null,
};

describe('settleWorker', () => {
  it.each([
    ['a team', 'teamSlug', 'dev-team'],
    ['a saved agent', 'agentId', 'rosa'],
  ] as const)(
    'leaves %s alone on the row, with no CLI, model or account of its own left behind',
    (_, field, id) => {
      const stored = row({
        teamSlug: 'old-team',
        agentId: 'old-agent',
        agentKind: 'claude',
        [field]: id,
      });

      settleWorker(stored, field);

      expect(stored).toEqual({
        ...NO_CLI_SETTINGS,
        teamSlug: null,
        agentId: null,
        [field]: id,
      });
    },
  );

  it('drops the team and the agent for a CLI, keeping that CLI’s settings', () => {
    const stored = row({ teamSlug: 'dev-team', agentKind: 'codex' });

    settleWorker(stored, 'agentKind');

    expect(stored).toEqual(row({ agentKind: 'codex' }));
  });

  it('touches nothing when the write cleared the field', () => {
    const stored = row({ agentKind: 'claude' });

    settleWorker(stored, 'teamSlug');

    expect(stored).toEqual(row({ agentKind: 'claude' }));
  });
});

describe('namedWorker', () => {
  it('reads one worker off a create: a team, then a saved agent, then a CLI', () => {
    const all = {
      teamSlug: 'dev-team',
      agentId: 'rosa',
      agentKind: 'claude',
    } as const;

    expect(namedWorker(all)).toBe('teamSlug');
    expect(namedWorker({ ...all, teamSlug: null })).toBe('agentId');
    expect(namedWorker({ agentKind: 'claude' })).toBe('agentKind');
    expect(namedWorker({})).toBeNull();
  });
});
