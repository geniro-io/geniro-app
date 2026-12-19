import { describe, expect, it } from 'vitest';

import {
  answerLaneOfListing,
  executeInstructions,
} from './execute.instructions';

const listing = (...names: string[]): Map<string, unknown> =>
  new Map(names.map((name) => [name, {}]));

const firstLine = (description: string): string =>
  description.slice(0, description.indexOf('\n'));

describe("execute's answer lane", () => {
  it.each([
    [['record_outcome', 'goals'], false, 'user'],
    [['record_outcome', 'goals'], true, 'call'],
    [['read_analyzed_thread', 'propose_lessons'], false, 'lessons'],
    [['read_analyzed_thread', 'check_lessons'], false, 'lessons_check'],
    [['goals'], false, 'none'],
    [['record_outcome', 'propose_lessons'], false, 'user'],
  ] as const)(
    'reads %j, answering a call: %s, as %s',
    (names, answeringACall, lane) => {
      expect(answerLaneOfListing(listing(...names), answeringACall)).toBe(lane);
    },
  );

  it('does not take a name that merely holds a tool name for the tool', () => {
    expect(
      answerLaneOfListing(listing('not_record_outcome_at_all'), false),
    ).toBe('none');
  });
});

describe("execute's answer-marking sentence", () => {
  it('gives an ordinary reply to the user the recipe', () => {
    expect(
      firstLine(
        executeInstructions('record_outcome(input)', [], undefined, 'user'),
      ),
    ).toContain(
      'Last call before answering the user: `geniro.record_outcome({answer: "final"})`.',
    );
  });

  it('says nothing of marking where record_outcome is not offered', () => {
    const first = firstLine(
      executeInstructions('goals(input)', [], undefined, 'none'),
    );

    expect(first).not.toContain('record_outcome');
    expect(first).not.toContain('answer');
  });

  it('tells a conversation answering a call to return its report to the caller', () => {
    const description = executeInstructions(
      'record_outcome(input)',
      [],
      undefined,
      'call',
    );

    expect(firstLine(description)).toContain(
      'Return your report to the caller. Do not mark a user answer.',
    );
    expect(description).not.toContain('Last call before answering the user');
  });

  it.each([
    ['lessons', 'propose_lessons'],
    ['lessons_check', 'check_lessons'],
  ] as const)(
    'tells a %s run to end with its short reply after its receipt and not to call record_outcome',
    (lane, tool) => {
      const description = executeInstructions(
        `${tool}(input)`,
        [],
        undefined,
        lane,
      );

      expect(firstLine(description)).toContain(
        `After a successful \`${tool}\` receipt, end with the required short reply; do not call \`record_outcome\`.`,
      );
      expect(description).not.toContain('Last call before answering the user');
    },
  );

  it('says a script must write the geniro. prefix the index lines leave out, and that a bare name is not defined', () => {
    const first = firstLine(
      executeInstructions('goals(input)', [], undefined, 'none'),
    );

    expect(first).toContain(
      'A Geniro function is listed without its `geniro.` prefix, but a script must write it — `await geniro.<name>(input)`; a bare `<name>(input)` is not defined',
    );
  });

  it('says it in the opening sentence whatever lane and namespaces the run has', () => {
    for (const lane of ['user', 'call', 'lessons', 'none'] as const) {
      expect(
        firstLine(executeInstructions('goals(input)', [], undefined, lane)),
      ).toContain('a bare `<name>(input)` is not defined');
    }
  });
});
