import { describe, expect, it } from 'vitest';

import {
  closeInterruptedRuns,
  type InterruptedRunsDeps,
} from './interrupted-runs';
import type { PreviousStop } from './previous-stop';
import type { InterruptCause } from './stop-cause';

const KILLED: PreviousStop = {
  cause: 'unknown',
  detail: 'killed by SIGKILL, memory 1.2 GB',
  lastSeenAt: 1_800_000_000_000,
};

function harness(
  stop: PreviousStop = { cause: 'crash', detail: null, lastSeenAt: null },
  settle: () => Promise<void> = async () => undefined,
  settleFires: () => Promise<void> = async () => undefined,
) {
  const calls: string[] = [];
  const details: {
    owner: 'chats' | 'teams';
    cause: InterruptCause;
    detail: string | null;
    lastSeenAt: number | null;
  }[] = [];
  const errors: string[] = [];
  const unattended: boolean[] = [];
  let reads = 0;
  const deps: InterruptedRunsDeps = {
    readStop: () => {
      reads += 1;
      calls.push('read');
      return stop;
    },
    chats: {
      reconcileOrphanedRuns: async (cause, detail, alone, lastSeenAt) => {
        calls.push(`chats:${cause}`);
        details.push({ owner: 'chats', cause, detail, lastSeenAt });
        unattended.push(alone);
      },
    },
    teams: {
      reconcileOrphanedRuns: async (cause, detail, alone, lastSeenAt) => {
        calls.push(`teams:${cause}`);
        details.push({ owner: 'teams', cause, detail, lastSeenAt });
        unattended.push(alone);
      },
    },
    tasks: {
      settleCutOffCards: async (projectId: null) => {
        calls.push(`settle:${String(projectId)}`);
        await settle();
      },
    },
    schedules: {
      settleEndedFires: async () => {
        calls.push('fires');
        await settleFires();
      },
    },
    logError: (message: string) => errors.push(message),
  };
  return { deps, calls, details, errors, unattended, reads: () => reads };
}

describe('closeInterruptedRuns', () => {
  it('hands back the stop it read, so the boot never reads the removed notes again', async () => {
    const h = harness(KILLED);
    expect(await closeInterruptedRuns(h.deps)).toEqual(KILLED);
    expect(h.reads()).toBe(1);
  });

  it('reads the note once, hands its cause to both reconciles, then settles every board and schedule', async () => {
    // A second read would find the note already gone and call every
    // team's stop `unknown`; settling first would find no run closed yet.
    const h = harness();

    await closeInterruptedRuns(h.deps);

    expect(h.reads()).toBe(1);
    expect(h.calls).toEqual([
      'read',
      'chats:crash',
      'teams:crash',
      'settle:null',
      'fires',
    ]);
  });

  it('gives both reconciles how the previous daemon ended and when it was last seen running', async () => {
    const h = harness(KILLED);

    await closeInterruptedRuns(h.deps);

    expect(h.details).toEqual([
      { owner: 'chats', ...KILLED },
      { owner: 'teams', ...KILLED },
    ]);
  });

  it.each([
    ['crash', true, true],
    ['unknown', true, true],
    ['quit', true, false],
    ['self-update', false, false],
    ['restart', false, false],
  ] as const)(
    'after a %s, before the reconciles, drops chat continuations: %s, holds team ones: %s',
    async (cause, dropsChats, holdsTeams) => {
      const h = harness();
      h.deps.readStop = () => ({ cause, detail: null, lastSeenAt: null });
      const touched: string[] = [];
      await closeInterruptedRuns({
        ...h.deps,
        dropChatRestartContinuations: async () => {
          touched.push(`drop:${h.calls.length === 0 ? 'before' : 'late'}`);
        },
        holdTeamRestartContinuations: async () => {
          touched.push(`hold:${h.calls.length === 0 ? 'before' : 'late'}`);
        },
      });
      expect(touched).toEqual([
        ...(dropsChats ? ['drop:before'] : []),
        ...(holdsTeams ? ['hold:before'] : []),
      ]);
    },
  );

  it('on a stand, continues nothing after a self-update: drops the chats’ records, holds the teams’, and tells both reconciles', async () => {
    const h = harness({ cause: 'self-update', detail: null, lastSeenAt: null });
    const touched: string[] = [];

    await closeInterruptedRuns({
      ...h.deps,
      unattended: false,
      dropChatRestartContinuations: async () => {
        touched.push('drop');
      },
      holdTeamRestartContinuations: async () => {
        touched.push('hold');
      },
    });

    expect(touched).toEqual(['drop', 'hold']);
    expect(h.unattended).toEqual([false, false]);
  });

  it('lets a run continue by itself when nothing says otherwise', async () => {
    const h = harness({ cause: 'self-update', detail: null, lastSeenAt: null });

    await closeInterruptedRuns(h.deps);

    expect(h.unattended).toEqual([true, true]);
  });

  it('logs a failed board settle instead of failing the boot', async () => {
    const h = harness(undefined, async () => {
      throw new Error('database is locked');
    });

    await expect(closeInterruptedRuns(h.deps)).resolves.toEqual({
      cause: 'crash',
      detail: null,
      lastSeenAt: null,
    });

    expect(h.errors).toEqual([
      'boot settle of interrupted task cards failed: database is locked',
    ]);
  });

  it('logs a failed schedule settle instead of failing the boot', async () => {
    const h = harness(undefined, undefined, async () => {
      throw new Error('database is locked');
    });

    await expect(closeInterruptedRuns(h.deps)).resolves.toEqual({
      cause: 'crash',
      detail: null,
      lastSeenAt: null,
    });

    expect(h.errors).toEqual([
      'boot settle of interrupted scheduled runs failed: database is locked',
    ]);
  });
});
