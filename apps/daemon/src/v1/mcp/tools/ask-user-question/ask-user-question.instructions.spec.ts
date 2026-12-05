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
    'answeringACall=%s: one question per decision, and the reply repeats none of them',
    (answeringACall) => {
      const text = askUserQuestionInstructions(answeringACall);

      expect(text).toContain('one question per decision');
      expect(text).toContain(
        'Do not repeat the questions or options in your reply text',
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

  it.each([true, false])(
    'answeringACall=%s: a question naming one of its pages must pass it, or the call is refused, and a CLI question naming one is refused there',
    (answeringACall) => {
      const text = askUserQuestionInstructions(answeringACall);

      expect(text).toContain('must pass it, or the call is refused');
      expect(text).toContain('one naming a page is refused there');
    },
  );
});
