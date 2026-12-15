import { describe, expect, it } from 'vitest';

import {
  checkRepeatedBlocks,
  containsRule,
  instructionPlace,
} from './instruction-policy';

describe('instruction policy', () => {
  it('does not substitute global for an absent team or project', () => {
    const empty = { teamSlug: null, projectId: null };
    expect(instructionPlace('team', empty)).toBeUndefined();
    expect(instructionPlace('project', empty)).toBeUndefined();
    expect(instructionPlace('global', empty)).toEqual(empty);
  });
  it('catches repeated blocks for the same audience but leaves exceptions and pre-existing copies alone', () => {
    const a = {
      id: 'a',
      text: 'Keep previews private.',
      audience: ['editor', 'qa'],
    };
    const b = { ...a, id: 'b', audience: ['qa', 'editor'] };
    expect(() => checkRepeatedBlocks([a, b])).toThrow();
    expect(() => checkRepeatedBlocks([a, b], () => [a, b])).not.toThrow();
    expect(() =>
      checkRepeatedBlocks([a, { ...b, audience: ['qa'] }]),
    ).not.toThrow();
    expect(
      containsRule('* Keep previews private.', '- Keep previews private.'),
    ).toBe(true);
    expect(
      containsRule(
        '* Keep previews private unless approved.',
        'Keep previews private.',
      ),
    ).toBe(false);
  });
});
