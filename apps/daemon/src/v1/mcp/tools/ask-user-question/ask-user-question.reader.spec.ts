import { describe, expect, it } from 'vitest';

import { MAX_HOST_QUESTION_TITLE_LENGTH } from '../../../agents/utils/host-question';
import {
  earlierAnswerText,
  hostQuestionResultText,
  MAX_QUESTION_ARTIFACT_ID_LENGTH,
  namedPagesLeftOutText,
  readHostQuestionTitle,
  readQuestionArtifacts,
  unknownQuestionArtifactsText,
} from './ask-user-question.reader';

describe('readQuestionArtifacts', () => {
  it('reads none when the argument is absent', () => {
    expect(readQuestionArtifacts({})).toEqual({ ok: true, ids: [] });
  });

  it('reads the ids trimmed, in order, repeats dropped', () => {
    expect(
      readQuestionArtifacts({ artifacts: [' voices ', 'report', 'voices'] }),
    ).toEqual({ ok: true, ids: ['voices', 'report'] });
  });

  it('refuses more than three pages rather than cutting them', () => {
    const read = readQuestionArtifacts({ artifacts: ['a', 'b', 'c', 'd'] });
    expect(read.ok).toBe(false);
  });

  it('refuses a blank entry, a non-array and an id over the length cap', () => {
    expect(readQuestionArtifacts({ artifacts: ['ok', ''] }).ok).toBe(false);
    expect(readQuestionArtifacts({ artifacts: 'voices' }).ok).toBe(false);
    expect(
      readQuestionArtifacts({
        artifacts: ['x'.repeat(MAX_QUESTION_ARTIFACT_ID_LENGTH + 1)],
      }).ok,
    ).toBe(false);
  });
});

describe('hostQuestionResultText', () => {
  it.each([
    { status: 'declined' as const },
    {
      status: 'unavailable' as const,
      reason: 'the turn ended before the question was answered',
    },
  ])(
    'never sends the agent to ask in its reply text when the question was $status',
    (outcome) => {
      const text = hostQuestionResultText(outcome);
      expect(text).not.toMatch(/ask (again )?in your reply/i);
      expect(text).toMatch(/as text in your reply/);
    },
  );
});

describe('unknownQuestionArtifactsText', () => {
  it('names the unknown id and the pages the thread did publish', () => {
    const text = unknownQuestionArtifactsText(['ghost'], ['voices', 'report']);
    expect(text).toContain("'ghost'");
    expect(text).toContain("'voices', 'report'");
    expect(text).toContain('was not asked');
  });
});

describe('readHostQuestionTitle', () => {
  it('reads a title and truncates it to its cap', () => {
    expect(readHostQuestionTitle({ title: 'Pick a database' })).toBe(
      'Pick a database',
    );
    expect(
      readHostQuestionTitle({
        title: 't'.repeat(MAX_HOST_QUESTION_TITLE_LENGTH + 50),
      }),
    ).toHaveLength(MAX_HOST_QUESTION_TITLE_LENGTH);
  });

  it('answers null for a title that is absent, blank or not a string', () => {
    expect(readHostQuestionTitle({})).toBeNull();
    expect(readHostQuestionTitle({ title: '   ' })).toBeNull();
    expect(readHostQuestionTitle({ title: 7 })).toBeNull();
  });
});

describe('hostQuestionResultText', () => {
  it('tells the three outcomes apart, so a refusal never reads as an answer', () => {
    const answered = hostQuestionResultText({
      status: 'answered',
      answer: 'Postgres',
    });
    const declined = hostQuestionResultText({ status: 'declined' });
    const unavailable = hostQuestionResultText({
      status: 'unavailable',
      reason: 'the turn ended',
    });
    expect(answered).toContain('Postgres');
    expect(declined).not.toBe(answered);
    expect(unavailable).not.toBe(declined);
    expect(declined).toMatch(/dismissed/i);
    expect(unavailable).toContain('the turn ended');
  });

  it('tells a callee its caller left unanswered that this is no permission, never to go on without the answer', () => {
    const unanswered = hostQuestionResultText({ status: 'unanswered' });
    expect(unanswered).toMatch(/not permission/i);
    expect(unanswered).not.toMatch(/without the answer/i);
  });

  it('keeps a repeated question’s old answer out of the text that stands for an answer', () => {
    const outcome = {
      status: 'already_answered',
      earlier: { said: 'Merge it', at: '2026-12-23T21:22:48.000Z' },
    } as const;

    const notice = hostQuestionResultText(outcome);
    const history = earlierAnswerText(outcome.earlier);

    expect(notice).toMatch(/^ALREADY_ANSWERED:/);
    expect(notice).not.toContain('Merge it');
    expect(notice).not.toContain('The user responded');
    expect(notice).toMatch(/not a new permission/i);
    expect(notice).toMatch(/do not repeat/i);
    expect(notice).toMatch(/say what changed/i);
    expect(history).toBe(
      'History only, not an answer to this call. Given at 2026-12-23T21:22:48.000Z: «Merge it»',
    );
  });
});

describe('the deferred arm', () => {
  it('tells the agent to stop and wait rather than to ask again', () => {
    const posted = hostQuestionResultText({ status: 'posted' });

    // Every clause answers a way the turn went wrong before it existed: the
    // model carrying on and guessing, the model re-asking (which raises no new
    // card and only spends a turn), and the model failing to recognise its next
    // user message as the reply.
    expect(posted).toMatch(/stop/i);
    expect(posted).toMatch(/again/i);
    expect(posted).toMatch(/next user message/i);
    expect(posted).toMatch(/do not restate the questions or their options/i);
    // It is not an ending, so it must not read like the other three.
    expect(posted).not.toBe(hostQuestionResultText({ status: 'declined' }));
  });
});

describe('namedPagesLeftOutText', () => {
  it('names the page the card would leave out, and the artifacts to pass instead', () => {
    const text = namedPagesLeftOutText(
      [
        { artifactId: 'plan', title: 'Launch plan', version: 1 },
        { artifactId: 'report', title: 'Quarterly report', version: 1 },
      ],
      ['voices'],
    );
    expect(text).toContain("«Launch plan» ('plan')");
    expect(text).toContain("artifacts: ['voices', 'plan', 'report']");
  });

  it('lists every page needed and offers no ready list when a card cannot show them all', () => {
    const text = namedPagesLeftOutText(
      [
        { artifactId: 'plan', title: 'Launch plan', version: 1 },
        { artifactId: 'report', title: 'Quarterly report', version: 1 },
        { artifactId: 'chart', title: 'Quarterly chart', version: 1 },
      ],
      ['voices'],
    );
    expect(text).toContain(
      "at most 3 pages, and this question needs 4: 'voices', 'plan', 'report', 'chart'.",
    );
    expect(text).toContain('one summary page');
    expect(text).not.toContain('artifacts: [');
    expect(text).toContain('The question was not asked.');
  });
});
