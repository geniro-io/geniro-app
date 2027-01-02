import { describe, expect, it } from 'vitest';

import {
  answerMarkResultText,
  isThreadOutcomeCall,
  readRecordOutcome,
  readThreadOutcomeCall,
  recordOutcomeResultText,
  takeAnswer,
  threadOutcomeResultText,
} from './record-outcome.reader';
import { recordOutcomeSchema } from './record-outcome.schema';

const ARGS = {
  pr_number: 87,
  pr_url: 'https://github.com/acme/platform/pull/87',
  draft: true,
  review_rounds: 0,
  acceptance: 'not_yet',
};

describe('readRecordOutcome', () => {
  it('reads a GitLab merge request URL into the broker’s input', () => {
    expect(
      readRecordOutcome({
        ...ARGS,
        pr_number: 42,
        pr_url: 'https://gitlab.com/acme/web/-/merge_requests/42',
      }),
    ).toMatchObject({
      prNumber: 42,
      prUrl: 'https://gitlab.com/acme/web/-/merge_requests/42',
    });
  });

  it('reads every field into the broker’s input', () => {
    expect(
      readRecordOutcome({
        ...ARGS,
        pr_url: '  https://github.com/acme/platform/pull/87 ',
        review_rounds: 2,
        acceptance: 'changes_requested',
      }),
    ).toEqual({
      prNumber: 87,
      prUrl: 'https://github.com/acme/platform/pull/87',
      draft: true,
      reviewRounds: 2,
      acceptance: 'changes_requested',
      summary: null,
    });
  });

  it('reads the summary trimmed, and a blank one as none', () => {
    expect(
      readRecordOutcome({ ...ARGS, summary: '  Retry moved behind a flag. ' }),
    ).toMatchObject({ summary: 'Retry moved behind a flag.' });
    expect(readRecordOutcome({ ...ARGS, summary: '   ' })).toMatchObject({
      summary: null,
    });
  });

  it('accepts each acceptance value', () => {
    for (const acceptance of [
      'accepted',
      'changes_requested',
      'not_yet',
      'not_needed',
    ]) {
      expect(readRecordOutcome({ ...ARGS, acceptance })).toMatchObject({
        acceptance,
      });
    }
  });

  it('refuses a missing field, an out-of-range number, an unknown acceptance and unknown arguments', () => {
    const error = (args: Record<string, unknown>): string => {
      const read = readRecordOutcome(args);
      if (!('error' in read)) {
        throw new Error(`expected a refusal for ${JSON.stringify(args)}`);
      }
      return read.error;
    };
    const { draft: _draft, ...withoutDraft } = ARGS;
    expect(error(withoutDraft)).toContain('draft');
    expect(error({ ...ARGS, pr_number: 0 })).toContain('pr_number');
    expect(error({ ...ARGS, pr_number: 8.5 })).toContain('pr_number');
    expect(error({ ...ARGS, review_rounds: -1 })).toContain('review_rounds');
    expect(error({ ...ARGS, pr_url: '  ' })).toContain('pr_url is empty');
    expect(
      error({ ...ARGS, pr_url: `${ARGS.pr_url}/${'x'.repeat(2048)}` }),
    ).toContain('pr_url is over 2048 characters');
    expect(error({ ...ARGS, acceptance: 'merged' })).toContain('acceptance');
    expect(error({ ...ARGS, summary: 'x'.repeat(1001) })).toContain(
      'summary is over 1000 characters',
    );
    expect(error({ ...ARGS, questions_asked: 3 })).toContain('questions_asked');
  });
});

describe('recordOutcomeResultText', () => {
  it('names the row and the questions geniro counted', () => {
    expect(
      recordOutcomeResultText({
        status: 'recorded',
        seq: 412,
        questionsAsked: 1,
        reviewRounds: 0,
      }),
    ).toBe(
      'Recorded as outcome 412 (1 question asked of the user on this run so far).',
    );
    expect(
      recordOutcomeResultText({
        status: 'recorded',
        seq: 412,
        questionsAsked: 3,
        reviewRounds: 0,
      }),
    ).toBe(
      'Recorded as outcome 412 (3 questions asked of the user on this run so far).',
    );
  });
});

describe('readThreadOutcomeCall', () => {
  it('reads a thread outcome apart from a pull request one', () => {
    expect(isThreadOutcomeCall({ outcome: 'success', summary: 'x' })).toBe(
      true,
    );
    expect(isThreadOutcomeCall(ARGS)).toBe(false);
    expect(
      readThreadOutcomeCall({ outcome: 'partial', summary: ' half done ' }),
    ).toEqual({
      kind: 'partial',
      summary: 'half done',
      needsYou: null,
      mainPage: null,
    });
  });

  it('reads what the user must do: text, empty for nothing needed, absent for not said', () => {
    expect(
      readThreadOutcomeCall({
        outcome: 'success',
        summary: 'Ready.',
        needs_you: ' Decide whether to merge PR #412. ',
        main_page: ' accept-1 ',
      }),
    ).toMatchObject({
      needsYou: 'Decide whether to merge PR #412.',
      mainPage: 'accept-1',
    });
    expect(
      readThreadOutcomeCall({
        outcome: 'success',
        summary: 'Ready.',
        needs_you: '',
      }),
    ).toMatchObject({ needsYou: '' });
  });

  it('reads what the user is asked to do, and drops a word that names neither', () => {
    const asked = {
      outcome: 'success',
      summary: 'Done.',
      needs_you: 'Merge #1.',
    };

    expect(readThreadOutcomeCall({ ...asked, action: 'merge' })).toMatchObject({
      action: 'merge',
    });
    expect(
      readThreadOutcomeCall({ ...asked, action: 'deploy' }),
    ).not.toHaveProperty('action');
  });

  it('refuses a needs_you past one sentence', () => {
    const long = readThreadOutcomeCall({
      outcome: 'success',
      summary: 'Ready.',
      needs_you: 'x'.repeat(301),
    });
    expect('error' in long && long.error).toContain('needs_you is over 300');
  });

  it.each(['', '  ', '\n'])(
    'reads an empty main_page (%j) as no page, like one left out',
    (blank) => {
      const withBlank = readThreadOutcomeCall({
        outcome: 'success',
        summary: 'Ready.',
        needs_you: '',
        main_page: blank,
      });
      expect(withBlank).toEqual({
        kind: 'success',
        summary: 'Ready.',
        needsYou: '',
        mainPage: null,
      });
      expect(withBlank).toEqual(
        readThreadOutcomeCall({
          outcome: 'success',
          summary: 'Ready.',
          needs_you: '',
        }),
      );
    },
  );

  it('still refuses a main_page that is not text', () => {
    const number = readThreadOutcomeCall({
      outcome: 'success',
      summary: 'Ready.',
      main_page: 7,
    });
    expect('error' in number && number.error).toContain('main_page');
  });

  it('needs a summary and refuses pull request fields beside it', () => {
    const read = readThreadOutcomeCall({ outcome: 'failed' });
    expect('error' in read && read.error).toContain('summary');
    expect(
      readThreadOutcomeCall({ outcome: 'failed', summary: '  ' }),
    ).toMatchObject({ error: expect.stringContaining('summary is required') });
    const plain = readThreadOutcomeCall({ outcome: 'failed', summary: '  ' });
    expect('error' in plain && plain.error).not.toContain('second call');
    const mixed = readThreadOutcomeCall({
      outcome: 'success',
      summary: 'x',
      pr_number: 3,
    });
    const error = 'error' in mixed ? mixed.error : '';
    expect(error).toContain('in a second call of its own');
    for (const field of [
      'pr_number',
      'pr_url',
      'draft',
      'review_rounds',
      'acceptance',
    ]) {
      expect(error).toContain(`"${field}"`);
    }
    for (const value of [
      'accepted',
      'changes_requested',
      'not_yet',
      'not_needed',
    ]) {
      expect(error).toContain(value);
    }
  });

  it('words the receipt', () => {
    expect(threadOutcomeResultText({ status: 'recorded', seq: 40 })).toBe(
      "Recorded as the thread's outcome 40.",
    );
    expect(threadOutcomeResultText({ status: 'unchanged', seq: 40 })).toContain(
      'nothing was written',
    );
    expect(
      threadOutcomeResultText({
        status: 'recorded',
        seq: 41,
        droppedMainPage: 'nope',
      }),
    ).toBe(
      'Recorded as the thread\'s outcome 41, without main_page: "nope" names no page this thread published.',
    );
  });
});

describe('takeAnswer', () => {
  it('takes answer out of the call and leaves the rest for the other readers', () => {
    expect(
      takeAnswer({ answer: 'final', outcome: 'success', summary: 'Done.' }),
    ).toEqual({
      answer: 'final',
      replyTo: null,
      rest: { outcome: 'success', summary: 'Done.' },
    });
    expect(takeAnswer({ answer: 'previous' })).toEqual({
      answer: 'previous',
      replyTo: null,
      rest: {},
    });
    expect(takeAnswer({ answer: 'final', reply_to: ' ab12cd34 ' })).toEqual({
      answer: 'final',
      replyTo: 'ab12cd34',
      rest: {},
    });
  });

  it.each([
    ['no answer beside it', { reply_to: 'ab12cd34' }],
    ['no text in it', { answer: 'final', reply_to: 7 }],
  ])('refuses a reply_to with %s', (_what, args) => {
    expect(takeAnswer(args)).toHaveProperty('error');
  });

  it.each([undefined, null])('reads %s as no answer', (answer) => {
    expect(takeAnswer({ answer, draft: true })).toEqual({
      answer: null,
      replyTo: null,
      rest: { draft: true },
    });
  });

  it.each(['last', '', 1, ['final']])(
    'refuses %j, naming the two values',
    (answer) => {
      const read = takeAnswer({ answer });

      expect(read).toHaveProperty('error');
      expect(JSON.stringify(read)).toContain('final');
      expect(JSON.stringify(read)).toContain('previous');
    },
  );
});

describe('answerMarkResultText', () => {
  it('tells the agent what it has marked, or why nothing was', () => {
    expect(
      answerMarkResultText('final', null, { status: 'recorded', seq: 1 }),
    ).toContain('end this turn with');
    expect(
      answerMarkResultText('previous', null, { status: 'recorded', seq: 1 }),
    ).toContain('before this call');
    expect(
      answerMarkResultText('final', null, {
        status: 'unavailable',
        reason: 'no pass is running that could record it',
      }),
    ).toBe('Answer not marked: no pass is running that could record it.');
    expect(
      answerMarkResultText('final', null, { status: 'compacting' }),
    ).toMatch(
      /^Answer not marked: this turn compacts the conversation.*end it with the summary alone\.$/,
    );
  });
});

describe('recordOutcomeSchema answer', () => {
  it('offers the two values and no other', () => {
    const properties = recordOutcomeSchema().properties as Record<
      string,
      { enum?: string[] }
    >;

    expect(properties.answer?.enum).toEqual(['final', 'previous']);
  });
});

describe('a pull request recorded with no review_rounds', () => {
  const withoutRounds = Object.fromEntries(
    Object.entries(ARGS).filter(([key]) => key !== 'review_rounds'),
  );

  it.each([withoutRounds, { ...ARGS, review_rounds: null }])(
    'is read with the number not measured',
    (args) => {
      expect(readRecordOutcome(args)).toMatchObject({
        reviewRounds: null,
        acceptance: 'not_yet',
      });
    },
  );

  it('still refuses a number that is not a count', () => {
    for (const rounds of [-1, 1.5, 'two']) {
      expect(
        readRecordOutcome({ ...ARGS, review_rounds: rounds }),
      ).toHaveProperty('error');
    }
  });

  it.each(['recorded', 'unchanged'] as const)(
    'says in the %s receipt that the number is missing and how to add it',
    (status) => {
      const text = recordOutcomeResultText({
        status,
        seq: 7,
        questionsAsked: 0,
        reviewRounds: null,
      });

      expect(text).toContain('review_rounds is not measured');
      expect(text).toContain('record_outcome again');
    },
  );

  it('says nothing about it when the outcome holds a number', () => {
    expect(
      recordOutcomeResultText({
        status: 'recorded',
        seq: 7,
        questionsAsked: 0,
        reviewRounds: 0,
      }),
    ).not.toContain('not measured');
  });

  it('does not require review_rounds in the listed schema', () => {
    expect(recordOutcomeSchema().required).toBeUndefined();
  });
});
