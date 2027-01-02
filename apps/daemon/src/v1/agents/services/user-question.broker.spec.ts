import { describe, expect, it, vi } from 'vitest';

import type { HostQuestion, HostQuestionOutcome } from '../chat.types';
import { UserQuestionBroker } from './user-question.broker';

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

  it('never answers it again: every repeat is history, not an answer, with no new ask', async () => {
    const { broker, asker } = turn();
    const before = Date.now();
    await broker.ask('run-1', 'lead', merge(), 'Release');

    for (let pass = 0; pass < 3; pass += 1) {
      const repeat = await broker.ask('run-1', 'lead', merge(), 'Release');
      expect(repeat).toEqual({
        status: 'already_answered',
        earlier: { said: 'Merge', at: expect.any(String) },
      });
      expect(repeat).not.toHaveProperty('answer');
      const given =
        repeat.status === 'already_answered' ? repeat.earlier.at : '';
      expect(Date.parse(given)).toBeGreaterThanOrEqual(before);
    }
    expect(asker).toHaveBeenCalledTimes(1);
  });

  it('asks it again when the user answered with a question and the agent replies to it, once per reply', async () => {
    const { broker, asker } = turn({ status: 'answered', answer: 'Why?' });
    const ask = (reply: string | null) =>
      broker.ask(
        'run-1',
        'lead',
        merge(),
        null,
        undefined,
        [],
        undefined,
        undefined,
        reply,
      );
    await ask(null);

    await expect(ask('It is green.')).resolves.toMatchObject({
      status: 'answered',
    });
    expect(asker).toHaveBeenLastCalledWith(
      merge(),
      null,
      undefined,
      [],
      undefined,
      'It is green.',
    );
    await expect(ask('It is green.')).resolves.toMatchObject({
      status: 'already_answered',
    });
  });

  it('matches a card with several questions whole, and asks when one is left out', async () => {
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
      status: 'already_answered',
      earlier: { said: 'Merge; Yes' },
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

  it('forgets only the member a message reached, and nothing of another run', async () => {
    const { broker, asker } = turn();
    const helper = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'answered',
      answer: 'Wait',
    }));
    const elsewhere = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'answered',
      answer: 'Merge',
    }));
    broker.register('run-1', 'helper', helper);
    broker.register('run-2', 'lead', elsewhere);
    await broker.ask('run-1', 'lead', merge(), null);
    await broker.ask('run-1', 'helper', merge(), null);
    await broker.ask('run-2', 'lead', merge(), null);

    broker.forgetAnswers('run-1', 'helper');
    await broker.ask('run-1', 'lead', merge(), null);
    await broker.ask('run-1', 'helper', merge(), null);
    await broker.ask('run-2', 'lead', merge(), null);

    expect(asker).toHaveBeenCalledTimes(1);
    expect(helper).toHaveBeenCalledTimes(2);
    expect(elsewhere).toHaveBeenCalledTimes(1);
  });

  it('does not take back an answer that arrives after the member forgot', async () => {
    const broker = new UserQuestionBroker();
    let answer: (outcome: HostQuestionOutcome) => void = () => undefined;
    const asker = vi.fn(
      () =>
        new Promise<HostQuestionOutcome>((resolve) => {
          answer = resolve;
        }),
    );
    broker.register('run-1', 'lead', asker);
    const asked = broker.ask('run-1', 'lead', merge(), null);
    broker.forgetAnswers('run-1', 'lead');
    answer({ status: 'answered', answer: 'Merge' });
    await asked;

    void broker.ask('run-1', 'lead', merge(), null);

    expect(asker).toHaveBeenCalledTimes(2);
  });

  it('puts no question up for any member once Stop was pressed, until a new turn', async () => {
    const { broker, asker } = turn();
    const helper = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'posted',
    }));
    const elsewhere = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'posted',
    }));
    broker.register('run-1', 'helper', helper);
    broker.register('run-2', 'lead', elsewhere);
    await broker.ask('run-1', 'lead', merge(), null);

    broker.stopAsking('run-1');
    const stopped = { status: 'unavailable', reason: 'the user pressed Stop' };
    expect(await broker.ask('run-1', 'lead', merge(), null)).toEqual(stopped);
    expect(
      await broker.ask('run-1', 'lead', merge({ question: 'New one?' }), null),
    ).toEqual(stopped);
    expect(await broker.ask('run-1', 'helper', merge(), null)).toEqual(stopped);
    await broker.ask('run-2', 'lead', merge(), null);

    expect(asker).toHaveBeenCalledTimes(1);
    expect(helper).not.toHaveBeenCalled();
    expect(elsewhere).toHaveBeenCalledTimes(1);
    expect(broker.stopped(asker)).toBe(true);
    broker.register('run-1', 'lead', async () => ({ status: 'posted' }));
    expect((await broker.ask('run-1', 'lead', merge(), null)).status).toBe(
      'posted',
    );
  });

  it('puts no question of a stopped turn up in the turn after it, however long the call waited', async () => {
    const { broker, asker } = turn();
    const calledIn = broker.turnOf('run-1', 'lead');
    broker.stopAsking('run-1');
    const next = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'posted',
    }));
    broker.register('run-1', 'lead', next);

    const late = await broker.ask(
      'run-1',
      'lead',
      merge(),
      null,
      undefined,
      [],
      undefined,
      calledIn,
    );

    expect(late.status).toBe('unavailable');
    expect(asker).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('puts no question up for a call that arrived while no turn ran', async () => {
    const broker = new UserQuestionBroker();
    const calledIn = broker.turnOf('run-1', 'lead');
    const next = vi.fn(async (): Promise<HostQuestionOutcome> => ({
      status: 'posted',
    }));
    broker.register('run-1', 'lead', next);

    const late = await broker.ask(
      'run-1',
      'lead',
      merge(),
      null,
      undefined,
      [],
      undefined,
      calledIn,
    );

    expect(late.status).toBe('unavailable');
    expect(next).not.toHaveBeenCalled();
  });

  it('tells the turn about each repeat, so it can be shown, and survives that failing', async () => {
    const broker = new UserQuestionBroker();
    const noteRepeat = vi.fn(async () => {
      throw new Error('disk full');
    });
    broker.register(
      'run-1',
      'lead',
      async () => ({ status: 'answered', answer: 'Merge' }),
      { noteRepeat },
    );
    const origin = { scriptCallId: 'x1#2' };
    await broker.ask('run-1', 'lead', merge(), null);
    expect(noteRepeat).not.toHaveBeenCalled();

    const repeat = await broker.ask(
      'run-1',
      'lead',
      merge(),
      null,
      undefined,
      [],
      origin,
    );

    expect(repeat.status).toBe('already_answered');
    expect(noteRepeat).toHaveBeenCalledExactlyOnceWith(merge(), origin);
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
      merge({ question: 'Merge this? Screenshot:\n/tmp/before.PNG' }),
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

  it.each([
    ['names a file type', merge({ question: 'Export the logo as .png?' })],
    ['names a file', merge({ question: 'Rename logo.png first?' })],
    [
      'names a relative path',
      merge({ question: 'Delete docs/brand/logo.png?' }),
    ],
    [
      'has a picture path in an option’s plain text',
      merge({
        options: [
          { label: 'Keep /tmp/a.png', description: 'As in /tmp/after.webp.' },
        ],
        header: '![x](/tmp/b.png)',
      }),
    ],
  ])(
    'still remembers a question that only %s in plain text',
    async (_what, questions) => {
      const { broker, asker } = turn();
      await broker.ask('run-1', 'lead', questions, null);
      await broker.ask('run-1', 'lead', questions, null);

      expect(asker).toHaveBeenCalledTimes(1);
    },
  );
});
