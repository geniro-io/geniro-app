import { describe, expect, it } from 'vitest';

import { readThreadOutcomePayload } from './thread-outcome-payload';
import { proofsLine } from './thread-outcome-row';

const row = { kind: 'success', summary: 'Shipped', nodeId: 'lead' };

const proof = (goalId: string, sha: string | null) => ({
  goalId,
  sha,
  dirty: false,
  state: 'proven' as const,
});

describe('readThreadOutcomePayload', () => {
  it('reads the proofs a success carries, and keeps the outcome when one is unreadable', () => {
    const proofs = [proof('g1', 'a1b2c3d4e5'), proof('g2', 'a1b2c3d4e5')];
    expect(readThreadOutcomePayload({ ...row, proofs })).toEqual({
      ...row,
      proofs,
    });
    expect(
      readThreadOutcomePayload({ ...row, proofs: [{ goalId: 'g1' }] }),
    ).toEqual(row);
  });

  it('names one commit only when every proof stands on it', () => {
    expect(proofsLine([proof('g1', 'a1b2c3d4e5')])).toBe(
      '1 of 1 goal proven on a1b2c3d',
    );
    expect(proofsLine([proof('g1', 'a1b2c3d4e5'), proof('g2', null)])).toBe(
      '2 of 2 goals proven',
    );
    expect(proofsLine([{ ...proof('g1', 'a1b2c3d4e5'), dirty: true }])).toBe(
      '1 of 1 goal proven',
    );
  });

  it('counts the goals the chat counts, those with no check included', () => {
    expect(
      proofsLine([
        proof('g1', 'a1b2c3d4e5'),
        { ...proof('g2', null), state: 'on_word' },
        { ...proof('g3', null), state: 'confirmed' },
        { ...proof('g4', null), state: 'not_proven' },
      ]),
    ).toBe('3 of 4 goals proven on a1b2c3d');
  });
});
