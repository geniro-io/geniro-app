import { describe, expect, it } from 'vitest';

import { finishRow, startGroup, startWork } from '../__fixtures__/start-groups';
import {
  claimedFinishesOf,
  claimedRowIds,
  isClaimed,
} from './claimed-finishes';

const GROUP = [startGroup('g1', [startWork('a'), startWork('b')])];

describe('claimedFinishesOf', () => {
  it('takes a failure and the finish after its retry, and leaves the next finish as news of its own', () => {
    const rows = [
      finishRow('failed', {
        runId: 'run-a',
        failed: true,
        summary: 'It broke',
      }),
      finishRow('fixed', { runId: 'run-a', summary: 'Fixed' }),
      finishRow('later', { runId: 'run-a', summary: 'And another thing' }),
    ];
    const claimed = claimedFinishesOf(rows, GROUP);

    expect(claimed.get('run-a')).toMatchObject({
      done: { summary: 'Fixed' },
      followed: true,
    });
    expect([...claimedRowIds(rows, claimed)]).toEqual(['failed', 'fixed']);
  });

  it('takes its own entry of a row that tells of another chat too, and leaves that row standing', () => {
    const rows = [
      finishRow('both', { runId: 'run-a' }, { runId: 'run-other' }),
    ];
    const claimed = claimedFinishesOf(rows, GROUP);

    expect(isClaimed(claimed, 'run-a', rows[0]!.seq)).toBe(true);
    expect(isClaimed(claimed, 'run-other', rows[0]!.seq)).toBe(false);
    expect(claimedRowIds(rows, claimed).size).toBe(0);
  });

  it('takes nothing while no block of that chat is drawn', () => {
    const rows = [finishRow('done', { runId: 'run-a' })];
    expect(claimedFinishesOf(rows, []).size).toBe(0);
  });
});
