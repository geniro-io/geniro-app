import { describe, expect, it } from 'vitest';

import { AgentKind } from '../../runs/runs.types';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { type AccountRow, usedAccountsOf } from './used-accounts';

const SNAPSHOT = teamSnapshotOf(
  teamOf(
    [
      member('grace', { name: 'Grace', configDir: '/p/work' }),
      member('ada', {
        name: 'Ada',
        model: 'opus',
        configDir: '/p/work',
        pool: [
          { agent: 'claude', configDir: '/p/home' },
          { agent: 'codex', configDir: '/p/codex' },
        ],
      }),
      member('linus', { name: 'Linus', agent: 'cursor-agent' }),
    ],
    { triggers: [{ kind: 'first-message', member: 'ada' }] },
  ),
);

function rows(
  ...entries: [
    kind: string,
    memberId: string | null,
    payload: Record<string, unknown>,
  ][]
): AccountRow[] {
  return entries.map(([kind, memberId, payload], seq) => ({
    seq,
    kind,
    memberId,
    payload: JSON.stringify(payload),
  }));
}

function used(
  entries: AccountRow[],
  live: Parameters<typeof usedAccountsOf>[2] = [],
  snapshot = SNAPSHOT,
): string[] {
  return usedAccountsOf(snapshot, entries, live).map(
    ({ agentKind, configDir, member }) =>
      `${member.name}${member.lead ? '*' : ''} ${agentKind} ${configDir}`,
  );
}

describe('the accounts a team run has used', () => {
  it('names the profile of each member that took a turn, the lead first, and no backup nobody ran on', () => {
    expect(
      used(
        rows(
          [
            'turn_complete',
            'grace',
            { callId: 'call-1', turnAgentKind: 'claude' },
          ],
          ['error', 'ada', { turnAgentKind: 'claude' }],
        ),
      ),
    ).toEqual(['Ada* claude /p/work', 'Grace claude /p/work']);
  });

  it('keeps both accounts once a turn moved off one at its limit, the one the lead is on first', () => {
    const moved = rows(
      [
        'system',
        'ada',
        {
          nodePoolHandOff: true,
          fromMember: 1,
          member: 2,
          previousSessionId: 'sess-1',
        },
      ],
      ['turn_complete', 'ada', { agentKind: 'claude', nodePoolMember: 2 }],
    );
    expect(used(moved)).toEqual(['Ada* claude /p/home', 'Ada* claude /p/work']);
  });

  it('leaves out an account the conversation was moved off before it had taken a turn there', () => {
    expect(
      used(
        rows(
          [
            'system',
            'ada',
            {
              nodePoolHandOff: true,
              fromMember: 1,
              member: 2,
              previousSessionId: null,
            },
          ],
          ['turn_complete', 'ada', {}],
        ),
      ),
    ).toEqual(['Ada* claude /p/home']);
  });

  it('reads a call’s accounts off the members that took it, the one that refused it included', () => {
    expect(
      used(
        rows(
          ['call_started', 'grace', { callId: 'call-1', member: 1 }],
          ['system', 'ada', { callId: 'call-1', member: 3 }],
          [
            'turn_complete',
            'ada',
            { callId: 'call-1', agentKind: 'codex', turnPoolMember: 3 },
          ],
        ),
      ),
    ).toEqual(['Ada* codex /p/codex', 'Ada* claude /p/work']);
  });

  it('keeps the account a turn ran on after its member was moved to another one', () => {
    const on = (configDir: string | null) => ({
      turnAccount: { agentKind: 'claude', configDir, model: null },
    });
    expect(
      used(
        rows(
          ['turn_complete', 'grace', on('/p/old')],
          ['turn_complete', 'grace', on(null)],
        ),
      ),
    ).toEqual(['Grace claude /p/old', 'Grace claude null']);
  });

  it('counts no account whose CLI never started, nor the ending of the whole run', () => {
    expect(
      used(
        rows(
          ['error', 'ada', { turnAgentKind: 'claude', turnAccount: null }],
          [
            'system',
            'ada',
            {
              nodePoolHandOff: true,
              fromMember: 1,
              member: 2,
              previousSessionId: 'sess-1',
              turnAccount: null,
            },
          ],
          [
            'turn_complete',
            null,
            { usage: null, stopReason: 'team_cancelled' },
          ],
        ),
      ),
    ).toEqual([]);
  });

  it('lists a turn still running, which no row has ended', () => {
    const running = {
      memberId: 'linus',
      account: {
        agentKind: AgentKind.CursorAgent,
        configDir: null,
        model: null,
      },
    };
    expect(used([], [running])).toEqual(['Linus cursor-agent null']);
  });

  it('takes the model of a member’s newest turn on an account, and of the turns running there now', () => {
    const on = (model: string) => ({
      turnAccount: { agentKind: 'claude', configDir: '/p/work', model },
    });
    const turns = rows(
      ['turn_complete', 'ada', on('fable')],
      ['turn_complete', 'ada', on('opus')],
    );
    const models = (...live: (string | null)[]) =>
      usedAccountsOf(
        SNAPSHOT,
        turns,
        live.map((model) => ({
          memberId: 'ada',
          account: {
            agentKind: AgentKind.Claude,
            configDir: '/p/work',
            model,
          },
        })),
      ).map((use) => [...use.models]);
    expect(models()).toEqual([['opus']]);
    expect(models(null)).toEqual([['opus']]);
    expect(models('haiku', 'sonnet')).toEqual([['haiku', 'sonnet']]);
  });

  it('files the turns a chat took before other agents joined it under its lead', () => {
    expect(
      used(rows(['turn_complete', null, { usage: { costUsd: 0.1 } }])),
    ).toEqual(['Ada* claude /p/work']);
  });

  it('keeps the lead first in a chat started while teams were node graphs', () => {
    const graph = JSON.stringify({
      name: 'Old',
      nodes: [
        { id: 'start', kind: 'trigger', trigger: 'manual' },
        { id: 'grace', kind: 'agent', agent: 'codex', approval: 'auto' },
        { id: 'ada', kind: 'agent', agent: 'claude', approval: 'auto' },
      ],
      edges: [
        { from: 'start', to: 'ada', kind: 'data' },
        { from: 'ada', to: 'grace', kind: 'call' },
      ],
    });
    expect(
      used(
        rows(
          ['turn_complete', 'grace', { callId: 'call-1' }],
          ['turn_complete', 'ada', {}],
        ),
        [],
        graph,
      ).map((use) => use.split(' ')[0]),
    ).toEqual(['ada*', 'grace']);
  });
});
