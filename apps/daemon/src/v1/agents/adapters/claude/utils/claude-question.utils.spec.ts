import { describe, expect, it } from 'vitest';

import {
  MAX_ANSWER_LENGTH,
  MAX_QUESTION_HEADER_LENGTH,
} from '../../../chat.types';
import { MAX_ANSWER_LABEL_LENGTH } from '../../../utils/card-questions';
import { claudeCardQuestions, withResponse } from './claude-question.utils';

const INPUT = {
  questions: [
    {
      question: 'Which color?',
      header: 'Color',
      options: [{ label: 'Red' }, { label: 'Blue' }],
      multiSelect: false,
    },
    { question: 'Deploy now?', options: [{ label: 'Yes' }] },
  ],
};

/** A card option as `claudeCardQuestions` writes one carrying a label alone. */
const option = (label: string) => ({ label, description: null, preview: null });

describe('claude question projections', () => {
  it('pins the twin limits to the NUMBERS the renderer restates as literals', () => {
    // The renderer card cannot import these — there is no daemon↔renderer
    // shared package, which is why the two parsers are declared TWINS — so it
    // hardcodes 32_768 and 64. Every other test here derives its expectation
    // from the constant, which means a change to either would sail through the
    // daemon suite while silently diverging from the card. These two lines are
    // what turn that drift into a failure on this side.
    expect(MAX_ANSWER_LENGTH).toBe(32_768);
    expect(MAX_QUESTION_HEADER_LENGTH).toBe(64);
  });

  it('reads claude’s questions, headers, option labels and multi-pick into the card', () => {
    // WHERE each of these sits in claude's payload is this file's to know;
    // what the card and the caller's envelope then do with them is the shared
    // code in card-questions.ts, pinned beside it.
    expect(claudeCardQuestions(INPUT)).toEqual([
      {
        question: 'Which color?',
        header: 'Color',
        multiSelect: false,
        options: [option('Red'), option('Blue')],
      },
      {
        question: 'Deploy now?',
        header: null,
        multiSelect: false,
        options: [option('Yes')],
      },
    ]);
    expect(
      claudeCardQuestions({
        questions: [{ question: 'Which files?', multiSelect: true }],
      })[0]?.multiSelect,
    ).toBe(true);
  });

  it('carries an option’s description and preview, which only the card shows', () => {
    expect(
      claudeCardQuestions({
        questions: [
          {
            question: 'Which plan?',
            options: [{ label: 'A', description: 'safer', preview: '# A' }],
          },
        ],
      })[0]?.options,
    ).toEqual([{ label: 'A', description: 'safer', preview: '# A' }]);
  });

  it('reads a non-string header as none, and a truthy non-true multiSelect as false', () => {
    // TWIN PARSER rule: a truthy STRING would let one twin offer multi-pick
    // while the other offers one.
    expect(
      claudeCardQuestions({
        questions: [
          { question: 'c', header: 42 },
          { question: 'd', multiSelect: 'yes' },
        ],
      }).map(({ header, multiSelect }) => ({ header, multiSelect })),
    ).toEqual([
      { header: null, multiSelect: false },
      { header: null, multiSelect: false },
    ]);
  });

  it('reads a malformed payload as no question at all instead of throwing', () => {
    for (const bad of [
      null,
      undefined,
      42,
      'text',
      [],
      {},
      { questions: 'nope' },
      { questions: [null, 7, { noQuestion: true }, { question: 42 }] },
    ]) {
      expect(claudeCardQuestions(bad)).toEqual([]);
    }
  });

  it('keeps the entries that parse and drops the parts that do not', () => {
    // A non-array options field is dropped while its question survives.
    expect(
      claudeCardQuestions({ questions: [{ question: 'ok', options: 'nope' }] }),
    ).toEqual([
      { question: 'ok', header: null, multiSelect: false, options: [] },
    ]);
    expect(
      claudeCardQuestions({
        questions: [{ question: 'ok', options: [{ label: 'A' }, { bad: 1 }] }],
      })[0]?.options,
    ).toEqual([option('A')]);
  });

  it('keys each of SEVERAL answers by its own question, a typed one and a picked one alike', () => {
    const submitted = 'Which color?: teal, but darker\nDeploy now?: Yes';

    expect(withResponse(INPUT, submitted)).toEqual({
      ...INPUT,
      answers: {
        'Which color?': 'teal, but darker',
        'Deploy now?': 'Yes',
      },
      response: submitted,
    });
  });

  it('keys two picked options by their questions', () => {
    expect(
      withResponse(INPUT, 'Which color?: Blue\nDeploy now?: Yes'),
    ).toMatchObject({
      answers: { 'Which color?': 'Blue', 'Deploy now?': 'Yes' },
    });
  });

  it('keys a long question by its FULL text, though the submission cut its label', () => {
    const long = `Which ${'very '.repeat(30)}long thing?`;
    const input = {
      questions: [{ question: long }, { question: 'Deploy now?' }],
    };
    const label = `${long.slice(0, MAX_ANSWER_LABEL_LENGTH - 1)}…`;

    expect(
      withResponse(input, `${label}: that one\nDeploy now?: Yes`),
    ).toMatchObject({
      answers: { [long]: 'that one', 'Deploy now?': 'Yes' },
    });
  });

  it('keeps the lines an answer ran onto, an image note included', () => {
    expect(
      withResponse(
        INPUT,
        'Which color?: red\nand a bit of blue\nDeploy now?: \n(1 image attached — sent as the next message)',
      ),
    ).toMatchObject({
      answers: {
        'Which color?': 'red\nand a bit of blue',
        'Deploy now?': '\n(1 image attached — sent as the next message)',
      },
    });
  });

  it('puts a reply that names no question whole under each one, never an empty `answers`', () => {
    const reply = 'Blue is fine, and hold the deploy.';

    expect(withResponse(INPUT, reply)).toEqual({
      ...INPUT,
      answers: { 'Which color?': reply, 'Deploy now?': reply },
      response: reply,
    });
  });

  it('writes no `answers` for a payload that is not an object', () => {
    expect(withResponse(null, 'x')).toEqual({ response: 'x' });
    expect(withResponse('junk', 'x')).toEqual({ response: 'x' });
  });

  it('withResponse carries a LONE question’s answer on `response` and on `answers`', () => {
    // `answers` is keyed by the question's own TEXT: the CLI matches the answer
    // back to its question with that key, and the `header` ("Color") would
    // silently answer nothing.
    const lone = { questions: [INPUT.questions[0]] };

    expect(withResponse(lone, 'Blue')).toEqual({
      ...lone,
      answers: { 'Which color?': 'Blue' },
      response: 'Blue',
    });
  });

  it('every answer reaches the CLI on `response`, a lone question included', () => {
    // A Code Mode script reads `response` on every card.
    for (const input of [{ questions: [INPUT.questions[0]] }, INPUT]) {
      expect(withResponse(input, 'Blue')).toMatchObject({ response: 'Blue' });
    }
  });

  it('a malformed lone-question payload still carries the answer somewhere', () => {
    // The card drops an entry with no question text, so this reads as ZERO
    // questions — the answer must not vanish with them.
    expect(withResponse({ questions: [{ options: [] }] }, 'x')).toEqual({
      questions: [{ options: [] }],
      response: 'x',
    });
  });
});
