import { describe, expect, it, vi } from 'vitest';

import { member, teamOf } from '../../teams/__tests__/team-builders';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { ChatPermits } from './chat-permits.service';

describe('what a card’s settings open on this Mac', () => {
  it('lets every member of a team whose card put them in auto browse without a question', async () => {
    const setUnattended = vi.fn(async () => undefined);
    const permits = new ChatPermits(
      { fork: () => undefined } as never,
      {
        getById: async () => ({
          teamId: 'dev-team',
          teamSnapshot: teamSnapshotOf(
            teamOf([member('lead'), member('coder')]),
          ),
        }),
      } as never,
      {} as never,
      { setUnattended } as never,
      {} as never,
      {} as never,
    );

    await permits.cardSet('chat', {
      kind: 'cardSettings',
      settings: {},
      membersInAuto: true,
    });

    expect(setUnattended.mock.calls).toEqual([
      ['chat', 'lead', true],
      ['chat', 'coder', true],
    ]);
  });
});
