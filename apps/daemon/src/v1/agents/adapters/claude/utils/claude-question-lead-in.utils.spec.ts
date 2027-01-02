import { describe, expect, it } from 'vitest';

import type { AgentEvent } from '../../adapter.types';
import {
  ClaudeQuestionLeadIn,
  withAnswerNote,
} from './claude-question-lead-in.utils';

const QUESTION = 'Is this right?';
const ONE = { questions: [{ question: QUESTION, options: [] }] };
const ANSWERED = {
  ...ONE,
  answers: { [QUESTION]: 'Show me the picture' },
  response: 'Show me the picture',
};

const reasoning = (text: string): AgentEvent => ({ type: 'reasoning', text });
const askCall = (id = 't1'): AgentEvent => ({
  type: 'tool_call',
  id,
  name: 'AskUserQuestion',
  input: ONE,
});
const askRequest = (id = 'req-1'): AgentEvent => ({
  type: 'approval_request',
  id,
  toolName: 'AskUserQuestion',
  input: ONE,
});
const line = { type: 'assistant' };

function feed(leadIn: ClaudeQuestionLeadIn, ...events: AgentEvent[]): void {
  for (const event of events) {
    leadIn.observe(line, [event]);
  }
}

function responseOf(input: unknown): string {
  return (input as { response: string }).response;
}

describe('ClaudeQuestionLeadIn', () => {
  it('appends the summary that came right before the question to the answer', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(
      leadIn,
      reasoning('Here is the frame from the stand: the tag is yellow.\n\n'),
      askCall(),
      askRequest(),
    );

    const answer = responseOf(leadIn.withNotice('req-1', true, ANSWERED));

    expect(answer).toMatch(/^Show me the picture\n\n\(Geniro: /);
    expect(answer).toContain(
      'the user saw only this summary: «Here is the frame from the stand: the tag is yellow.»',
    );
    expect(answer).toContain('Any picture you put there was not shown');
    expect(answer).toContain(
      "into the question text; an option's preview only for what that option alone shows",
    );
  });

  it('puts the notice on response and leaves answers as the plain answer for a lone question', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('Plan.'), askCall(), askRequest());

    const verdict = leadIn.withNotice('req-1', true, ANSWERED) as {
      answers: Record<string, string>;
      response: string;
    };

    expect(verdict.response).toMatch(/^Show me the picture\n\n\(Geniro: /);
    expect(verdict.answers[QUESTION]).toBe('Show me the picture');
  });

  it('keeps a multi-line answer whole on response and puts the notice on the question in a Code Mode turn', () => {
    const answer = 'Подожди:\n1. Напиши в тикет.\n2. Спроси пример письма.';
    const leadIn = new ClaudeQuestionLeadIn(true);
    feed(leadIn, reasoning('Plan.'), askCall(), askRequest());

    const verdict = leadIn.withNotice('req-1', true, {
      ...ONE,
      answers: { [QUESTION]: answer },
      response: answer,
    }) as {
      answers: Record<string, string>;
      response: string;
      annotations: Record<string, { notes: string }>;
    };

    expect(verdict.response).toBe(answer);
    expect(verdict.answers[QUESTION]).toBe(answer);
    expect(verdict.annotations[QUESTION]?.notes).toMatch(/^\(Geniro: /);
    expect(verdict.annotations[QUESTION]?.notes).toContain('«Plan.»');
  });

  it.each([
    ['alone', false],
    ['ahead of the lead-in notice', true],
  ])('tells the model the note on an answer, %s', (_case, ledIn) => {
    const noted = withAnswerNote(ANSWERED, 'NOTE');
    const settled = (codeMode: boolean): unknown => {
      const leadIn = new ClaudeQuestionLeadIn(codeMode);
      feed(
        leadIn,
        ...(ledIn ? [reasoning('Plan.')] : []),
        askCall(),
        askRequest(),
      );
      return leadIn.withNotice('req-1', true, noted);
    };
    const told = ledIn
      ? expect.stringMatching(/NOTE\n\n\(Geniro: .*«Plan\.»/)
      : expect.stringMatching(/NOTE$/);

    expect(settled(false)).toEqual({ ...ANSWERED, response: told });
    expect(responseOf(settled(false))).toMatch(/^Show me the picture\n\nNOTE/);
    expect(settled(true)).toEqual({
      ...ANSWERED,
      annotations: { [QUESTION]: { notes: told } },
    });
  });

  it('quotes every summary chunk since the last visible text or tool call', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(
      leadIn,
      reasoning('stale'),
      { type: 'text', text: 'Visible.' },
      reasoning('First.'),
      reasoning('Second.'),
      askCall(),
      askRequest(),
    );

    const answer = responseOf(leadIn.withNotice('req-1', true, ANSWERED));

    expect(answer).toContain('«First.\n\nSecond.»');
    expect(answer).not.toContain('stale');
  });

  it('folds the notice into `response` when several questions were answered at once', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('Plan.'), askCall(), askRequest());

    const input = leadIn.withNotice('req-1', true, {
      ...ONE,
      response: 'A: yes\nB: no',
    }) as { response: string };

    expect(input.response).toMatch(/^A: yes\nB: no\n\n\(Geniro: /);
    expect(input.response).toContain('«Plan.»');
  });

  it('binds the summary when the permission request arrives before the tool call', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('Plan.'), askRequest(), askCall());

    expect(responseOf(leadIn.withNotice('req-1', true, ANSWERED))).toContain(
      '«Plan.»',
    );
  });

  it.each([
    [600, `«${'x'.repeat(600)}»`],
    [601, `«${'x'.repeat(599)}…»`],
    [5000, `«${'x'.repeat(599)}…»`],
  ])('quotes a %i-character summary as %s', (length, quoted) => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('x'.repeat(length)), askCall(), askRequest());

    const answer = responseOf(leadIn.withNotice('req-1', true, ANSWERED));

    expect(answer).toContain(quoted);
    expect(answer).not.toContain('x'.repeat(601));
  });

  it('answers once: a second verdict for the same request carries nothing', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('Plan.'), askCall(), askRequest());
    leadIn.withNotice('req-1', true, ANSWERED);

    expect(leadIn.withNotice('req-1', true, ANSWERED)).toBe(ANSWERED);
  });

  it.each<[string, AgentEvent[]]>([
    ['no summary came before it', [askCall(), askRequest()]],
    [
      'visible text came between',
      [
        reasoning('Plan.'),
        { type: 'text', text: 'Said aloud.' },
        askCall(),
        askRequest(),
      ],
    ],
    [
      'another tool call came between',
      [
        reasoning('Plan.'),
        { type: 'tool_call', id: 'b', name: 'Bash', input: {} },
        askCall(),
        askRequest(),
      ],
    ],
    [
      'the summary belongs to a sub-agent',
      [
        {
          type: 'reasoning',
          text: 'Delegate plan.',
          parentToolUseId: 'task-1',
        },
        askCall(),
        askRequest(),
      ],
    ],
  ])('leaves the answer alone when %s', (_label, events) => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, ...events);

    expect(leadIn.withNotice('req-1', true, ANSWERED)).toBe(ANSWERED);
  });

  it('ignores a whole line a sub-agent wrote', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    leadIn.observe({ type: 'assistant', parent_tool_use_id: 'task-1' }, [
      reasoning('Delegate plan.'),
    ]);
    feed(leadIn, askCall(), askRequest());

    expect(leadIn.withNotice('req-1', true, ANSWERED)).toBe(ANSWERED);
  });

  it('leaves a denial and a permission request for another tool alone', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('Plan.'), askCall(), askRequest());
    expect(leadIn.withNotice('req-1', false, ONE)).toBe(ONE);

    const other = new ClaudeQuestionLeadIn();
    feed(other, reasoning('Plan.'), {
      type: 'approval_request',
      id: 'req-2',
      toolName: 'Bash',
      input: { command: 'ls' },
    });
    const bash = { command: 'ls' };
    expect(other.withNotice('req-2', true, bash)).toBe(bash);
  });

  it('leaves an allow that carries no answer alone', () => {
    const leadIn = new ClaudeQuestionLeadIn();
    feed(leadIn, reasoning('Plan.'), askCall(), askRequest());

    expect(leadIn.withNotice('req-1', true, ONE)).toBe(ONE);
  });
});
