import { describe, expect, it } from 'vitest';

import { COMPOSING_WORDS, THINKING_WORDS, WORKING_WORDS } from './live-words';
import { STANDING_ACTIVITY } from './run-status';

describe('the live vocabularies', () => {
  it('holds enough words to be worth rotating, with no repeats', () => {
    // A repeat reads as the row having reset — the rotation is the one signal
    // that separates a slow turn from a hung one, so it must not appear to go
    // backwards. Two entries would be a blink rather than a vocabulary.
    for (const words of [THINKING_WORDS, WORKING_WORDS, COMPOSING_WORDS]) {
      expect(words.length).toBeGreaterThan(4);
      expect(new Set(words).size).toBe(words.length);
    }
  });
});
