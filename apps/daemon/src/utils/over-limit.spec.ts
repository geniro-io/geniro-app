import { describe, expect, it } from 'vitest';

import { overLimit } from './over-limit';

describe('overLimit', () => {
  it('names the length, the overage and the limit', () => {
    expect(overLimit('the title', 131, 120)).toBe(
      'the title is 131 characters, 11 over the 120 limit',
    );
  });
});
