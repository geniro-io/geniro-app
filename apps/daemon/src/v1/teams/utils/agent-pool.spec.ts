import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { returnedQuestion } from '../../agents/utils/thread-message-text';
import type {
  CalleeTurnOutcome,
  PoolStanding,
  TeamMember,
} from '../teams.types';
import {
  accountSwitchesOf,
  callPoolHandOffPrompt,
  conversationStartMember,
  fallsThroughPool,
  poolAttemptOrder,
  poolAttempts,
  poolHandOffNotice,
  poolHandOffPrompt,
  poolMemberNode,
  poolMoveNotice,
  poolSize,
  preferredAttemptOrder,
  standingsForRequest,
} from './agent-pool';

function pooled(): TeamMember {
  return {
    id: 'engineer',
    name: 'Engineer',
    agent: 'claude',
    model: 'opus',
    effort: 'high',
    configDir: '/profiles/work',
    instructions: 'Build things.',
    role: 'Builds.',
    approval: 'auto',
    pool: [
      { agent: 'claude', configDir: '/profiles/personal' },
      { agent: 'codex', model: 'gpt-5.5' },
    ],
  };
}

function failed(patch: Partial<CalleeTurnOutcome> = {}): CalleeTurnOutcome {
  return {
    status: 'failed',
    finalText: null,
    error: 'boom',
    failureClass: 'crashed',
    resetsAt: null,
    sessionId: null,
    ...patch,
  };
}

describe('poolMemberNode', () => {
  it('member 1 is the team member’s own settings, without the pool', () => {
    const member = poolMemberNode(pooled(), 1);
    expect(member).toMatchObject({
      agent: 'claude',
      model: 'opus',
      configDir: '/profiles/work',
    });
    expect(member?.pool).toBeUndefined();
  });

  it('a later member REPLACES the CLI settings whole and keeps the member’s own text', () => {
    const member = poolMemberNode(pooled(), 2);
    expect(member).toEqual({
      id: 'engineer',
      name: 'Engineer',
      agent: 'claude',
      configDir: '/profiles/personal',
      instructions: 'Build things.',
      role: 'Builds.',
      approval: 'auto',
    });
  });

  it('a member compacts at its own threshold, and never when it states none', () => {
    const node: TeamMember = {
      ...pooled(),
      autoCompactPercent: 80,
      pool: [{ agent: 'codex', autoCompactPercent: 60 }, { agent: 'codex' }],
    };
    expect(poolMemberNode(node, 1)?.autoCompactPercent).toBe(80);
    expect(poolMemberNode(node, 2)?.autoCompactPercent).toBe(60);
    expect(poolMemberNode(node, 3)).not.toHaveProperty('autoCompactPercent');
  });

  it('a list of picked connections holds for the account that has it alone', () => {
    const node: TeamMember = {
      ...pooled(),
      mcpAllowed: ['codegraph'],
      pool: [{ agent: 'claude', mcpAllowed: ['notes'] }, { agent: 'codex' }],
    };
    expect(poolMemberNode(node, 1)?.mcpAllowed).toEqual(['codegraph']);
    expect(poolMemberNode(node, 2)?.mcpAllowed).toEqual(['notes']);
    expect(poolMemberNode(node, 3)?.mcpAllowed).toBeUndefined();
  });

  it('what is off for the member is off on every pool member, and what only one of those has off stays off there', () => {
    const node: TeamMember = {
      ...pooled(),
      mcpDisabled: ['codegraph'],
      pool: [
        { agent: 'claude', mcpDisabled: ['playwright'] },
        { agent: 'codex' },
      ],
    };
    expect(poolMemberNode(node, 1)?.mcpDisabled).toEqual(['codegraph']);
    expect(poolMemberNode(node, 2)?.mcpDisabled).toEqual([
      'codegraph',
      'playwright',
    ]);
    expect(poolMemberNode(node, 3)?.mcpDisabled).toEqual(['codegraph']);
  });

  it('keeps what one account has off to that account, whichever place runs on it, and reads the pool’s own lists no more', () => {
    const node: TeamMember = {
      ...pooled(),
      mcpDisabled: ['codegraph'],
      mcpByAccount: [
        {
          agent: 'claude',
          configDir: '/profiles/personal',
          mcpDisabled: ['linear'],
          mcpRegistryDisabled: ['global/notes'],
        },
      ],
      pool: [
        {
          agent: 'claude',
          configDir: '/profiles/personal',
          mcpDisabled: ['playwright'],
        },
        { agent: 'claude', configDir: '/profiles/personal', model: 'haiku' },
      ],
    };
    expect(poolMemberNode(node, 1)?.mcpDisabled).toEqual(['codegraph']);
    for (const place of [2, 3]) {
      expect(poolMemberNode(node, place)).toMatchObject({
        mcpDisabled: ['codegraph', 'linear'],
        mcpRegistryDisabled: ['global/notes'],
      });
    }
    expect(poolMemberNode(node, 2)).not.toHaveProperty('mcpByAccount');
  });

  it('holds an account the member does not name to its list of picked connections', () => {
    const node: TeamMember = {
      ...pooled(),
      mcpAllowed: ['github'],
      pool: [{ agent: 'claude', configDir: '/profiles/personal' }],
    };
    expect(
      accountSwitchesOf(node, { agent: 'claude', configDir: '/elsewhere' }),
    ).toEqual({ mcpAllowed: ['github'] });
    expect(
      accountSwitchesOf(node, {
        agent: 'claude',
        configDir: '/profiles/personal',
      }),
    ).toEqual({});
  });

  it('finds what is off on a profile however its folder is written, a link to it included', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'geniro-pool-account-'));
    try {
      const real = await realpath(dir);
      const folder = join(real, 'personal');
      const link = join(real, 'link');
      await mkdir(folder);
      await symlink(folder, link);
      for (const written of [link, folder + '/', join(real, '.', 'personal')]) {
        for (const switches of [
          { mcpDisabled: ['github'] },
          { mcpAllowed: ['github'] },
          { mcpRegistryDisabled: ['global/notes'] },
        ]) {
          const entry = {
            agent: 'claude' as const,
            configDir: written,
            ...switches,
          };
          const turn = { agent: 'claude' as const, configDir: folder };
          for (const kept of [
            { ...pooled(), mcpByAccount: [entry] },
            { ...pooled(), pool: [entry] },
          ]) {
            expect(accountSwitchesOf(kept, turn)).toEqual(switches);
            expect(
              accountSwitchesOf(kept, { agent: 'claude', configDir: real }),
            ).toEqual({});
          }
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('Geniro servers switched off for the member are off on every pool member', () => {
    const node: TeamMember = {
      ...pooled(),
      mcpRegistryDisabled: ['global/codegraph'],
      pool: [
        { agent: 'claude', mcpRegistryDisabled: ['global/notes'] },
        { agent: 'codex' },
      ],
    };
    expect(poolMemberNode(node, 1)?.mcpRegistryDisabled).toEqual([
      'global/codegraph',
    ]);
    expect(poolMemberNode(node, 2)?.mcpRegistryDisabled).toEqual([
      'global/codegraph',
      'global/notes',
    ]);
    expect(poolMemberNode(node, 3)?.mcpRegistryDisabled).toEqual([
      'global/codegraph',
    ]);
  });

  it('a pool member runs its own approval mode, else the team member’s', () => {
    const node: TeamMember = {
      ...pooled(),
      approval: 'acceptEdits',
      pool: [{ agent: 'codex', approval: 'auto' }, { agent: 'codex' }],
    };
    expect(poolMemberNode(node, 2)?.approval).toBe('auto');
    expect(poolMemberNode(node, 3)?.approval).toBe('acceptEdits');
  });

  it('answers null for a number the pool does not have', () => {
    expect(poolMemberNode(pooled(), 0)).toBeNull();
    expect(poolMemberNode(pooled(), 4)).toBeNull();
    expect(poolMemberNode(pooled(), 1.5)).toBeNull();
  });

  it('a team member with no pool is a pool of one', () => {
    const { pool: _pool, ...single } = pooled();
    expect(poolSize(single)).toBe(1);
    expect(poolSize(pooled())).toBe(3);
  });
});

describe('poolAttemptOrder', () => {
  it('tries members in priority order, starting with member 1', () => {
    expect(poolAttemptOrder([null, null, null])).toEqual([1, 2, 3]);
  });

  it('moves spent members to the back, preserving priority in each group', () => {
    expect(poolAttemptOrder([null, 'limit', null, 'limit'])).toEqual([
      1, 3, 2, 4,
    ]);
    expect(poolAttemptOrder(['limit', null, null, null])).toEqual([2, 3, 4, 1]);
    expect(poolAttemptOrder(['limit', 'limit'])).toEqual([1, 2]);
  });

  it('tries a member spent on an ordinary failure before one a limit spent', () => {
    expect(poolAttemptOrder(['limit', 'unavailable', null])).toEqual([3, 2, 1]);
  });
});

describe('preferredAttemptOrder', () => {
  const ordered = (
    standings: (PoolStanding | null)[],
    preferred: number | null,
  ): number[] =>
    preferredAttemptOrder(poolAttemptOrder(standings), standings, preferred);

  it('starts on the member asked for while it is unspent, the rest in pool order after it', () => {
    expect(ordered([null, null, null], 3)).toEqual([3, 1, 2]);
    expect(ordered([null, 'limit', null, 'limit'], 3)).toEqual([3, 1, 2, 4]);
  });

  it('keeps the member asked for ahead of every member spent worse, when it is alone in its standing', () => {
    expect(ordered([null, 'limit'], 1)).toEqual([1, 2]);
    expect(ordered(['limit', null], 2)).toEqual([2, 1]);
    expect(ordered([null, 'unavailable', 'limit'], 2)).toEqual([1, 2, 3]);
    expect(ordered(['limit', 'limit', 'unavailable'], 3)).toEqual([3, 1, 2]);
  });

  it('keeps a spent member asked for behind the unspent ones, first among those spent like it', () => {
    expect(ordered(['limit', null], 1)).toEqual([2, 1]);
    expect(ordered([null, 'limit', null, 'limit'], 4)).toEqual([1, 3, 4, 2]);
    expect(ordered(['unavailable', 'unavailable', null], 2)).toEqual([3, 2, 1]);
  });

  it('is the pool order itself when no member, or one the pool lacks, was asked for', () => {
    expect(ordered(['limit', null, null], null)).toEqual([2, 3, 1]);
    expect(ordered([null, null], 5)).toEqual([1, 2]);
  });
});

describe('standingsForRequest', () => {
  it('reads the member a caller names as unspent when it is only signed out', () => {
    expect(standingsForRequest(['limit', 'limit'], 1, true)).toEqual([
      null,
      'limit',
    ]);
  });

  it('leaves every standing as it is otherwise', () => {
    expect(standingsForRequest(['limit', null], 1, false)).toEqual([
      'limit',
      null,
    ]);
    expect(standingsForRequest(['limit', 'limit'], null, true)).toEqual([
      'limit',
      'limit',
    ]);
  });
});

describe('conversationStartMember', () => {
  const start = (
    patch: Partial<Parameters<typeof conversationStartMember>[0]> & {
      standings: (PoolStanding | null)[];
    },
  ): number =>
    conversationStartMember({
      order: poolAttemptOrder(patch.standings),
      proven: patch.standings.map((standing) => standing === null),
      held: 1,
      hasSession: true,
      holdsWork: false,
      ...patch,
    });

  it('starts a team member with no conversation yet on the first pool member in order', () => {
    expect(start({ standings: ['unavailable', null], hasSession: false })).toBe(
      2,
    );
  });

  it('moves a conversation off a member a limit spent', () => {
    expect(start({ standings: ['limit', null] })).toBe(2);
    expect(start({ standings: ['limit', 'unavailable'] })).toBe(2);
  });

  it('keeps it where it is when every other member is limited too', () => {
    expect(start({ standings: ['limit', 'limit'], held: 2 })).toBe(2);
  });

  it('moves it to the member named for this turn while that member is unspent, proven or not', () => {
    const order = preferredAttemptOrder([2, 1], [null, null], 1);
    expect(
      start({
        standings: [null, null],
        proven: [false, true],
        order,
        held: 2,
        preferred: 1,
        requested: 1,
      }),
    ).toBe(1);
    expect(
      start({
        standings: [null, null],
        proven: [false, true],
        order,
        held: 2,
        preferred: 1,
      }),
    ).toBe(2);
    expect(
      start({
        standings: ['unavailable', null],
        proven: [false, true],
        order: preferredAttemptOrder([2, 1], ['unavailable', null], 1),
        held: 2,
        preferred: 1,
        requested: 1,
      }),
    ).toBe(2);
    expect(
      start({
        standings: [null, null],
        proven: [false, true],
        order,
        held: 2,
        preferred: 1,
        requested: 1,
        holdsWork: true,
      }),
    ).toBe(2);
  });

  it('keeps it on a member spent only on an ordinary failure', () => {
    expect(start({ standings: ['unavailable', null] })).toBe(1);
  });

  it('moves it back to an earlier unspent member, unless the one it is on runs work', () => {
    expect(start({ standings: [null, null], held: 2 })).toBe(1);
    expect(start({ standings: [null, null], held: 2, holdsWork: true })).toBe(
      2,
    );
    expect(start({ standings: ['unavailable', null], held: 2 })).toBe(2);
  });

  it('never moves it back to an earlier member not proven to work again', () => {
    expect(
      start({ standings: [null, null], proven: [false, true], held: 2 }),
    ).toBe(2);
  });

  describe('with a member the caller asked for', () => {
    const preferring = (
      preferred: number,
      patch: Partial<Parameters<typeof conversationStartMember>[0]> & {
        standings: (PoolStanding | null)[];
      },
    ): number =>
      start({
        order: preferredAttemptOrder(
          poolAttemptOrder(patch.standings),
          patch.standings,
          preferred,
        ),
        preferred,
        ...patch,
      });

    it('moves the conversation back to it from an earlier member once it is proven again', () => {
      expect(preferring(2, { standings: [null, null], held: 1 })).toBe(2);
      expect(preferring(3, { standings: [null, null, null], held: 1 })).toBe(3);
    });

    it('keeps it off the member asked for while that member is spent or unproven', () => {
      expect(preferring(2, { standings: [null, 'limit'], held: 1 })).toBe(1);
      expect(
        preferring(2, {
          standings: [null, null],
          proven: [true, false],
          held: 1,
        }),
      ).toBe(1);
      expect(
        preferring(2, { standings: [null, null], held: 1, holdsWork: true }),
      ).toBe(1);
    });

    it('never moves it from the member asked for to an earlier one in pool order', () => {
      expect(preferring(2, { standings: [null, null], held: 2 })).toBe(2);
    });

    it('moves it off the member asked for when a limit spent it', () => {
      expect(preferring(1, { standings: ['limit', null], held: 1 })).toBe(2);
    });
  });
});

describe('poolAttempts', () => {
  it('resolves each member in the order given', () => {
    const attempts = poolAttempts(pooled(), [3, 1]);
    expect(attempts.map((a) => [a.member, a.node.agent])).toEqual([
      [3, 'codex'],
      [1, 'claude'],
    ]);
  });
});

describe('fallsThroughPool', () => {
  it('hands on a usage limit or a lapsed sign-in even after work', () => {
    expect(
      fallsThroughPool(failed({ failureClass: 'rate_limited' }), true),
    ).toBe(true);
    expect(
      fallsThroughPool(failed({ failureClass: 'auth_expired' }), true),
    ).toBe(true);
  });

  it('hands on any failure that came before a single tool call', () => {
    expect(fallsThroughPool(failed(), false)).toBe(true);
  });

  it('never hands on a failure before work whose working folder is gone, yet still hands on a limit', () => {
    expect(fallsThroughPool(failed(), false, true)).toBe(false);
    expect(
      fallsThroughPool(failed({ failureClass: 'rate_limited' }), false, true),
    ).toBe(true);
  });

  it('never hands on a turn its CLI refused to start for a cause that passes', () => {
    expect(fallsThroughPool(failed({ startRefused: true }), false)).toBe(false);
  });

  it('keeps a failure mid-work, and never hands on a success or a cancel', () => {
    expect(fallsThroughPool(failed(), true)).toBe(false);
    expect(
      fallsThroughPool(
        failed({ status: 'cancelled', failureClass: null }),
        false,
      ),
    ).toBe(false);
    expect(
      fallsThroughPool(
        failed({ status: 'completed', failureClass: null }),
        false,
      ),
    ).toBe(false);
  });
});

describe('poolHandOffNotice', () => {
  it('says the conversation goes back to the member the caller asked for', () => {
    const [, second] = poolAttempts(pooled(), [1, 2, 3]);
    const outcome = failed({ failureClass: 'rate_limited', resetsAt: null });
    expect(
      poolHandOffNotice('Researcher', 1, second!, outcome, 'call', 1),
    ).toBe(
      'Researcher: pool member 1 hit a usage limit — handing the call to member 2 (claude · separate profile). Later turns move back to member 1, the member asked for, once it is available again.',
    );
    expect(
      poolHandOffNotice('Researcher', 2, second!, outcome, 'call', 1),
    ).not.toContain('move back');
  });
});

describe('poolHandOffNotice after a failed sign-in', () => {
  const notice = (keychainRefused: string | null): string => {
    const [, second] = poolAttempts(pooled(), [1, 2, 3]);
    return poolHandOffNotice(
      'Researcher',
      1,
      second!,
      failed({ failureClass: 'auth_expired' }),
      'call',
      null,
      keychainRefused,
    );
  };

  it('names the Keychain and the next step when macOS withheld the login', () => {
    const said = notice('Claude Code');
    expect(said).toContain(
      "macOS didn't give Claude Code its saved sign-in (Keychain).",
    );
    expect(said).toContain('Restarting your Mac usually fixes it');
    expect(said).toContain('Check again');
    expect(said).not.toContain('not signed in');
  });
});

describe('poolMoveNotice', () => {
  it('calls a move to the member the caller asked for a move back', () => {
    const [first, , third] = poolAttempts(pooled(), [1, 2, 3]);
    expect(poolMoveNotice('Engineer', 1, third!, 3)).toContain(
      'is available again — moving the conversation back to it from member 1',
    );
    expect(poolMoveNotice('Engineer', 3, first!, 3)).toBe(
      'Engineer: pool member 3 is unavailable — starting the turn on member 1 (claude · opus · effort high · separate profile).',
    );
  });
});

describe('poolHandOffPrompt', () => {
  it('carries what was said into the call after the task, in order', () => {
    expect(poolHandOffPrompt('build it', ['use red', 'skip tests'])).toBe(
      'build it\n\nMessages sent about this task after it was handed out, in order:\n- use red\n- skip tests',
    );
  });
});

describe('callPoolHandOffPrompt', () => {
  it('keeps the original task when recent tool output fills the history budget', () => {
    const prompt = callPoolHandOffPrompt('Finish the checks.', [
      {
        kind: 'call_started',
        role: null,
        payload: JSON.stringify({ message: 'Build in /work/letters.' }),
      },
      ...Array.from({ length: 200 }, () => ({
        kind: 'tool_result',
        role: null,
        payload: 'x'.repeat(20_000),
      })),
    ]);
    expect(prompt).toContain('Build in /work/letters.');
    expect(prompt).toContain('Finish the checks.');
    expect(prompt).toContain('[transcript item truncated]');
    expect(prompt.length).toBeLessThan(57_000);
  });

  it('carries no question given back with a permission, which may have ended since', () => {
    const prompt = callPoolHandOffPrompt('Finish the checks.', [
      { kind: 'tool_result', role: null, payload: 'built' },
      {
        kind: 'tool_result',
        role: null,
        payload: JSON.stringify({
          result: returnedQuestion({
            words: 'merge it yourselves',
            handle: 't1',
            givenAt: '2026-12-31T21:19:00.000Z',
            until: '2999-01-01T00:00:00.000Z',
          }),
        }),
      },
    ]);
    expect(prompt).toContain('built');
    expect(prompt).not.toContain('merge it yourselves');
  });
});
