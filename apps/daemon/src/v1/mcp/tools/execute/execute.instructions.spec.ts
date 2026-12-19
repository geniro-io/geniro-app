import { describe, expect, it } from 'vitest';

import { executeInstructions } from './execute.instructions';

const lines = (...names: string[]): string =>
  names.map((name) => `geniro.${name}(input)`).join('\n');

const FIRST_LINE = (description: string): string =>
  description.slice(0, description.indexOf('\n'));

describe("execute's answer-marking sentence", () => {
  it('gives an ordinary reply to the user the recipe, where record_outcome is offered', () => {
    const description = executeInstructions(lines('record_outcome', 'goals'));

    expect(FIRST_LINE(description)).toContain(
      'Last call before answering the user: `geniro.record_outcome({answer: "final"})`.',
    );
  });

  it('says nothing of marking where record_outcome is not offered', () => {
    const first = FIRST_LINE(executeInstructions(lines('goals')));

    expect(first).not.toContain('record_outcome');
    expect(first).not.toContain('answer');
  });

  it('tells a conversation answering a call to return its report to the caller, whatever else is offered', () => {
    const description = executeInstructions(
      lines('record_outcome', 'goals'),
      [],
      undefined,
      true,
    );

    expect(FIRST_LINE(description)).toContain(
      'Return your report to the caller. Do not mark a user answer.',
    );
    expect(description).not.toContain('Last call before answering the user');
  });

  it.each([['propose_lessons'], ['check_lessons']])(
    'tells a lessons worker listed %s to end with its short reply and not to call record_outcome',
    (tool) => {
      const description = executeInstructions(
        lines('read_analyzed_thread', 'memory_search', tool),
      );

      expect(FIRST_LINE(description)).toContain(
        `After a successful \`${tool}\` receipt, end with the required short reply; do not call \`record_outcome\`.`,
      );
      expect(description).not.toContain('Last call before answering the user');
    },
  );

  it('keeps the recipe for a listing that holds record_outcome beside a lessons tool, since record_outcome is offered', () => {
    const first = FIRST_LINE(
      executeInstructions(lines('record_outcome', 'propose_lessons')),
    );

    expect(first).toContain('Last call before answering the user');
    expect(first).not.toContain('After a successful');
  });
});
