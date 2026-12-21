import { describe, expect, it, vi } from 'vitest';

import { MemberCommitsService } from './member-commits.service';

const SHA = 'a'.repeat(40);
const TEAM = JSON.stringify({
  name: 'Dev Team',
  members: [{ id: 'lead' }, { id: 'qa' }],
});

function serviceOf(run: Record<string, unknown> | null) {
  const record = vi.fn(() => Promise.resolve());
  const service = new MemberCommitsService(
    { fork: () => ({}) } as never,
    { getById: () => Promise.resolve(run) } as never,
    { record } as never,
  );
  return { service, record };
}

const commit = (memberId: string) => ({
  sha: SHA,
  memberId,
  committedAt: '2026-12-20T10:00:00.000Z',
});

describe('MemberCommitsService', () => {
  it("records a library team run's commits under its slug", async () => {
    const { service, record } = serviceOf({
      id: 'r1',
      teamId: 'dev-team',
      teamSnapshot: TEAM,
    });

    await expect(
      service.record({ runId: 'r1', commits: [commit('qa')] }),
    ).resolves.toBe(1);
    expect(record).toHaveBeenCalledWith([
      {
        runId: 'r1',
        teamSlug: 'dev-team',
        memberId: 'qa',
        sha: SHA,
        committedAt: new Date('2026-12-20T10:00:00.000Z'),
      },
    ]);
  });

  it("refuses a member the run's team does not hold, a chat team and a missing run", async () => {
    await expect(
      serviceOf({
        id: 'r1',
        teamId: 'dev-team',
        teamSnapshot: TEAM,
      }).service.record({
        runId: 'r1',
        commits: [commit('stranger')],
      }),
    ).rejects.toMatchObject({ errorCode: 'UNKNOWN_MEMBER' });
    await expect(
      serviceOf({
        id: 'r1',
        teamId: 'chat:r1',
        teamSnapshot: TEAM,
      }).service.record({
        runId: 'r1',
        commits: [commit('lead')],
      }),
    ).rejects.toMatchObject({ errorCode: 'NOT_A_LIBRARY_TEAM_RUN' });
    await expect(
      serviceOf(null).service.record({ runId: 'r1', commits: [] }),
    ).rejects.toMatchObject({ errorCode: 'RUN_NOT_FOUND' });
  });
});
