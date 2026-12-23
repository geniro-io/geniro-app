import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HostQuestion, HostQuestionOutcome } from '../chat.types';
import { REPEAT_ANSWER_MS, UserQuestionBroker } from './user-question.broker';

const QUESTIONS: HostQuestion[] = [
  { question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] },
];

describe('UserQuestionBroker', () => {
  it('reports unavailable when no turn is registered, rather than hanging', async () => {
    const broker = new UserQuestionBroker();
    expect(broker.canAsk('run-1', 'agent')).toBe(false);
    const outcome = await broker.ask('run-1', 'agent', QUESTIONS, null);
    expect(outcome.status).toBe('unavailable');
  });

  it('hands the question to the registered asker and returns its outcome', async () => {
    const broker = new UserQuestionBroker();
    const seen: HostQuestion[][] = [];
    broker.register('run-1', 'agent', async (questions) => {
      seen.push(questions);
      return { status: 'answered', answer: 'A' };
    });
    expect(broker.canAsk('run-1', 'agent')).toBe(true);
    expect(await broker.ask('run-1', 'agent', QUESTIONS, null)).toEqual({
      status: 'answered',
      answer: 'A',
    });
    expect(seen).toEqual([QUESTIONS]);
  });

  it('keys by member, so one run’s member cannot answer another’s', async () => {
    const broker = new UserQuestionBroker();
    broker.register('run-1', 'agent', async () => ({
      status: 'answered',
      answer: 'A',
    }));
    expect(broker.canAsk('run-1', 'other')).toBe(false);
    expect(broker.canAsk('run-2', 'agent')).toBe(false);
  });

  it('turns an asker that throws into an outcome, never a tool error', async () => {
    const broker = new UserQuestionBroker();
    broker.register('run-1', 'agent', async () => {
      throw new Error(
        "ENOENT: no such file or directory, open '/Users/me/Library/geniro.db'",
      );
    });
    const outcome = await broker.ask('run-1', 'agent', QUESTIONS, null);
    // A fixed sentence, never the error: an fs message names absolute paths,
    // and this reason goes to a model whose provider is off this machine.
    expect(outcome).toEqual({
      status: 'unavailable',
      reason: 'this app failed internally while trying to ask the user',
      failure: 'internal',
    });
  });

  it('disposes only its OWN asker, so a settling turn cannot unregister its successor', async () => {
    const broker = new UserQuestionBroker();
    const disposeFirst = broker.register('run-1', 'agent', async () => ({
      status: 'answered',
      answer: 'first',
    }));
    broker.register('run-1', 'agent', async () => ({
      status: 'answered',
      answer: 'second',
    }));

    disposeFirst();

    expect(broker.canAsk('run-1', 'agent')).toBe(true);
    expect(await broker.ask('run-1', 'agent', QUESTIONS, null)).toEqual({
      status: 'answered',
      answer: 'second',
    });
  });
});

describe('UserQuestionBroker — the answered question asked again', () => {
  const merge = (overrides: Partial<HostQuestion> = {}): HostQuestion[] => [
    {
      question: 'Merge the PR?',
      header: 'Merge',
      options: [{ label: 'Merge' }, { label: 'Wait' }],
      ...overrides,
    },
  ];

  const turn = (
    outcome: HostQuestionOutcome = { status: 'answered', answer: 'Merge' },
  ) => {
    const broker = new UserQuestionBroker();
    const asker = vi.fn(async (): Promise<HostQuestionOutcome> => outcome);
    broker.register('run-1', 'lead', asker);
    return { broker, asker };
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('repeats the delivered answer, marked with its age, without asking', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { broker, asker } = turn();
    await broker.ask('run-1', 'lead', merge(), 'Release');
    vi.advanceTimersByTime(21_000);

    expect(await broker.ask('run-1', 'lead', merge(), 'Release')).toEqual({
      status: 'answered',
      answer: 'Merge',
      repeatedAfterMs: 21_000,
    });
    expect(asker).toHaveBeenCalledTimes(1);
  });

  it('asks again once the answer is older than the window, which a repeat does not extend', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { broker, asker } = turn();
    await broker.ask('run-1', 'lead', merge(), null);
    vi.advanceTimersByTime(REPEAT_ANSWER_MS - 1);
    await broker.ask('run-1', 'lead', merge(), null);
    vi.advanceTimersByTime(1);
    await broker.ask('run-1', 'lead', merge(), null);

    expect(asker).toHaveBeenCalledTimes(2);
  });

  it('repeats the whole answer of a card with several questions, and asks when one is left out', async () => {
    const both = [
      ...merge(),
      { question: 'Deploy?', options: [{ label: 'Yes' }] },
    ];
    const { broker, asker } = turn({
      status: 'answered',
      answer: 'Merge; Yes',
    });
    await broker.ask('run-1', 'lead', both, null);
    expect(await broker.ask('run-1', 'lead', both, null)).toMatchObject({
      answer: 'Merge; Yes',
    });
    expect(asker).toHaveBeenCalledTimes(1);

    await broker.ask('run-1', 'lead', merge(), null);
    expect(asker).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['another question', merge({ question: 'Merge the other PR?' }), 'Release'],
    ['another option', merge({ options: [{ label: 'Merge' }] }), 'Release'],
    [
      'an option described',
      merge({
        options: [{ label: 'Merge', description: 'now' }, { label: 'Wait' }],
      }),
      'Release',
    ],
    ['another header', merge({ header: 'Deploy' }), 'Release'],
    ['several answers allowed', merge({ multiSelect: true }), 'Release'],
    ['another title', merge(), 'Hotfix'],
  ])('asks again for %s', async (_what, questions, title) => {
    const { broker, asker } = turn();
    await broker.ask('run-1', 'lead', merge(), 'Release');
    await broker.ask('run-1', 'lead', questions, title);

    expect(asker).toHaveBeenCalledTimes(2);
  });

  it('asks again in the next turn and for another member', async () => {
    const { broker, asker } = turn();
    await broker.ask('run-1', 'lead', merge(), null);
    const other = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'declined',
    }));
    broker.register('run-1', 'other', other);
    await broker.ask('run-1', 'other', merge(), null);
    expect(other).toHaveBeenCalledTimes(1);

    const nextTurn = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'declined',
    }));
    broker.register('run-1', 'lead', nextTurn);
    await broker.ask('run-1', 'lead', merge(), null);

    expect(nextTurn).toHaveBeenCalledTimes(1);
    expect(asker).toHaveBeenCalledTimes(1);
  });

  it.each<[string, HostQuestionOutcome]>([
    ['dismissed', { status: 'declined' }],
    ['put up to be answered later', { status: 'posted' }],
    ['never put to them', { status: 'unavailable', reason: 'no turn' }],
  ])('asks again after a question was %s', async (_what, outcome) => {
    const { broker, asker } = turn(outcome);
    await broker.ask('run-1', 'lead', merge(), null);
    await broker.ask('run-1', 'lead', merge(), null);

    expect(asker).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['pages', merge(), ['plan-page']],
    [
      'a picture',
      merge({ question: 'Merge this? ![before](/tmp/before.png)' }),
      [],
    ],
    [
      'a picture named by its bare path, which the card draws too',
      merge({ question: 'Merge this? Screenshot: /tmp/before.PNG' }),
      [],
    ],
  ])(
    'asks again for a question with %s, whose content can change under the same words',
    async (_what, questions, artifacts) => {
      const { broker, asker } = turn();
      await broker.ask('run-1', 'lead', questions, null, undefined, artifacts);
      await broker.ask('run-1', 'lead', questions, null, undefined, artifacts);

      expect(asker).toHaveBeenCalledTimes(2);
    },
  );
});
