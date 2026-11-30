import { describe, expect, it } from 'vitest';

import { awaitingKindOf, waitingNoteOf } from './pinned-requests';

const approval = { payload: { toolName: 'Bash' } };
const question = { payload: { questions: [{ question: 'Which font size?' }] } };

describe('awaitingKindOf', () => {
  it('reads a pinned approval as an approval and a pinned question as a question', () => {
    expect(awaitingKindOf(approval)).toBe('approval');
    expect(awaitingKindOf(question)).toBe('question');
  });

  it('reads no pinned request as nothing awaited', () => {
    expect(awaitingKindOf(null)).toBeNull();
  });
});

describe('waitingNoteOf', () => {
  it('names an approval as the thing waited on, whether its card is pinned or not', () => {
    expect(waitingNoteOf(approval, true)).toBe(
      '🛡 waiting on your approval — the card is pinned below',
    );
    expect(waitingNoteOf(approval, false)).toBe(
      '🛡 waiting on your approval — its card opens below once the pinned one is answered',
    );
  });

  it('keeps the answer wording for a question', () => {
    expect(waitingNoteOf(question, true)).toBe(
      '❓ waiting on your answer — the card is pinned below',
    );
  });
});
