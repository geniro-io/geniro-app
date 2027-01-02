import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { commandCenterDb } from '../../command-center/__tests__/command-center-db';
import { ItemDao } from '../dao/item.dao';
import { askedBackFields, picksOnly } from './asked-back';
import { hostCardQuestions } from './host-question';

const RUN = 'run-1';
const ASKED = [
  {
    question: 'How should duplicates be caught?',
    options: [{ label: 'Keep it' }, { label: 'Exact copies, only' }],
  },
];

describe('askedBackFields', () => {
  let db: Awaited<ReturnType<typeof commandCenterDb>>;
  let items: ItemDao;

  beforeEach(async () => {
    db = await commandCenterDb();
    await db.seedRun(RUN);
    items = new ItemDao(db.em);
  });

  afterEach(() => db.orm.close(true));

  async function card(
    id: string,
    seq: number,
    questions: unknown,
    verdict: Record<string, unknown>,
    memberId: string | null = null,
  ): Promise<void> {
    await db.seedItem(
      RUN,
      seq,
      new Date(seq),
      'approval_request',
      { id, toolName: 'ask_user_question', questions },
      { memberId },
    );
    await db.seedItem(
      RUN,
      seq + 1,
      new Date(seq + 1),
      'approval_verdict',
      { id, ...verdict },
      { memberId },
    );
  }

  const back = (memberId: string | null = null, questions = ASKED) =>
    askedBackFields(
      items,
      RUN,
      memberId,
      questions,
      'It compares texts.',
      null,
    );

  it('adds nothing to a question asked with no reply', async () => {
    await card('q1', 1, ASKED, { allow: true, answer: 'What is it?' });
    await expect(
      askedBackFields(items, RUN, null, ASKED, null, null),
    ).resolves.toEqual({});
  });

  it('takes what the user asked off their own answer, and names the card it was given on', async () => {
    await card('q1', 1, ASKED, { allow: true, answer: 'What is it?' });
    await expect(back()).resolves.toEqual({
      askedBack: {
        reply: 'It compares texts.',
        words: 'What is it?',
        requestId: 'q1',
      },
    });
  });

  it.each([
    [
      'the user answered another question',
      async () =>
        card(
          'q1',
          1,
          [{ question: 'Merge it?', options: [{ label: 'Merge' }] }],
          { allow: true, answer: 'Merge' },
        ),
    ],
    [
      'the user picked an option on a card with the same ones',
      async () =>
        card('q1', 1, [{ ...ASKED[0]!, question: 'And in the other list?' }], {
          allow: true,
          answer: 'Keep it',
        }),
    ],
    [
      'the user wrote a message since',
      async () => {
        await card('q1', 1, ASKED, { allow: true, answer: 'Hm?' });
        await db.seedItem(
          RUN,
          3,
          new Date(3),
          'message',
          { text: 'And what is it?' },
          { role: 'user' },
        );
      },
    ],
    [
      'another member of the team asked',
      async () =>
        card('q1', 1, ASKED, { allow: true, answer: 'What?' }, 'worker'),
    ],
  ])('puts no words in the user’s mouth when %s', async (_when, seed) => {
    await seed();
    await expect(back()).resolves.toEqual({
      askedBack: { reply: 'It compares texts.' },
    });
  });

  it('reads the answer a deferred card handed over as its next message', async () => {
    await card('q1', 1, ASKED, { allow: true, answer: 'What is it?' });
    await db.seedItem(
      RUN,
      3,
      new Date(3),
      'message',
      { text: 'What is it?', cardIds: ['q1'] },
      { role: 'user' },
    );
    expect((await back()).askedBack).toMatchObject({ requestId: 'q1' });
  });

  it('never repeats the words of a secret answer, which its row does not keep', async () => {
    const secret = [{ ...ASKED[0]!, secret: true }];
    await card('q1', 1, secret, { allow: true });
    await expect(back()).resolves.toEqual({
      askedBack: { reply: 'It compares texts.', requestId: 'q1' },
    });
  });
});

describe('picksOnly', () => {
  const both = hostCardQuestions([
    ...ASKED,
    { question: 'Merge now?', options: [{ label: 'Yes' }, { label: 'No' }] },
  ]);
  const one = both.slice(0, 1);

  it.each([
    ['an option', 'Keep it', one, true],
    ['an option that holds a comma', 'Exact copies, only', one, true],
    ['several options', 'Exact copies, only, Keep it', one, true],
    ['words of their own', 'What is it?', one, false],
    ['an option with words beside it', 'Keep it, but why?', one, false],
    [
      'options on every question',
      'How should duplicates be caught?: Keep it\nMerge now?: No',
      both,
      true,
    ],
    [
      'words on one question of two',
      'How should duplicates be caught?: Keep it\nMerge now?: What is merged?',
      both,
      false,
    ],
  ])('reads %s', (_what, answer, questions, picks) => {
    expect(picksOnly(answer, questions)).toBe(picks);
  });
});
