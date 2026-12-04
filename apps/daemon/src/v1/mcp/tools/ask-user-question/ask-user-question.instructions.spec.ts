import { describe, expect, it } from 'vitest';

import { askUserQuestionInstructions } from './ask-user-question.instructions';

describe('askUserQuestionInstructions', () => {
  it.each([true, false])(
    'answeringACall=%s: asks every question to the user through it, in one call',
    (answeringACall) => {
      const text = askUserQuestionInstructions(answeringACall);

      expect(text).toContain('EVERY question');
      expect(text).toContain('ONE call');
      expect(text).toContain(
        'each with 2–4 options and your recommended one first',
      );
    },
  );

  it.each([true, false])(
    'answeringACall=%s: keeps its page rule and drops the old scope',
    (answeringACall) => {
      const text = askUserQuestionInstructions(answeringACall);

      expect(text).toContain('No page is ever attached to the card for you');
      expect(text).not.toContain('genuinely theirs');
    },
  );
});
