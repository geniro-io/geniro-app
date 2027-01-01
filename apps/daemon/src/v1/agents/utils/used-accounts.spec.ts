import { describe, expect, it } from 'vitest';

import { AgentKind } from '../../runs/runs.types';
import { type AccountRow, usedAccountsOf } from './used-accounts';

const SNAPSHOT = JSON.stringify({
  triggers: [{ kind: 'message', member: 'ada' }],
  members: [
    { id: 'grace', name: 'Grace', agent: 'claude', configDir: '/p/work' },
    {
      id: 'ada',
      name: 'Ada',
      agent: 'claude',
      model: 'opus',
      configDir: '/p/work',
      pool: [
        { agent: 'claude', configDir: '/p/home' },
        { agent: 'codex', configDir: '/p/codex' },
      ],
    },
    { id: 'linus', name: 'Linus', agent: 'cursor-agent' },
  ],
});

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

  it('keeps the profile a turn ran under after its member was moved to another one', () => {
    expect(
      used(
        rows(
          [
            'turn_complete',
            'grace',
            { turnAgentKind: 'claude', turnConfigDir: '/p/old' },
          ],
          [
            'turn_complete',
            'grace',
            { turnAgentKind: 'claude', turnConfigDir: null },
          ],
        ),
      ),
    ).toEqual(['Grace claude /p/old', 'Grace claude null']);
  });

  it('lists a turn still running, which no row has ended', () => {
    const running = {
      memberId: 'linus',
      agentKind: AgentKind.CursorAgent,
      configDir: null,
    };
    expect(used([], [running])).toEqual(['Linus cursor-agent null']);
    expect(
      used(
        rows(['turn_complete', 'linus', { turnAgentKind: 'cursor-agent' }]),
        [running],
      ),
    ).toHaveLength(1);
  });

  it('files the turns a chat took before other agents joined it under its lead', () => {
    expect(used(rows(['turn_complete', null, {}]))).toEqual([
      'Ada* claude /p/work',
    ]);
  });
});
