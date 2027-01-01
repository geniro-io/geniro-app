import type { MikroORM } from '@mikro-orm/sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '../../../__tests__/profile-database';
import { Item } from '../../runs/entity/item.entity';
import { HOST_START_THREAD_TOOL, SINGLE_AGENT_NODE } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { type QuotedWords, UsersWordsService } from './users-words.service';

const RUN = 'run-1';
const ASKS = 'split it between two agents';

describe('UsersWordsService', () => {
  let orm: MikroORM;
  let words: UsersWordsService;
  let seq: number;

  beforeAll(async () => {
    orm = await openDatabase(':memory:', true);
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
    seq = -1;
    words = new UsersWordsService(orm.em, new ItemDao(orm.em.fork()));
  });

  async function row(
    kind: string,
    payload: Record<string, unknown>,
    role: string | null = null,
  ): Promise<void> {
    seq += 1;
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Item(), {
        id: `item-${seq + 1}`,
        runId: RUN,
        seq,
        kind,
        role,
        memberId: null,
        payload: JSON.stringify(payload),
        createdAt: new Date(1_000 * (seq + 1)),
      }),
    );
    await em.flush();
  }

  const typed = (text: string) =>
    row(
      'message',
      { text, typedAt: new Date(1_000 * (seq + 2)).toISOString() },
      'user',
    );
  const written = (text: string, more: Record<string, unknown> = {}) =>
    row('message', { text, ...more }, 'user');
  const turnEnds = () => row('turn_complete', {});
  const asks = (id: string, question: string) =>
    row('approval_request', {
      id,
      toolName: 'mcp__geniro__ask_user_question',
      questions: [
        {
          id: 'q',
          question,
          header: null,
          options: [{ label: 'Both files', description: null }],
          multiSelect: false,
        },
      ],
    });

  const asked = (quote: string, spent: QuotedWords[] = []) =>
    words.asked(RUN, SINGLE_AGENT_NODE, quote, spent);

  it('finds the user’s words in the message they typed for this turn', async () => {
    await typed(`Please ${ASKS}, one for the tests.`);

    expect(await asked(ASKS)).toMatchObject({ rowId: 'item-1' });
    expect(await asked('split it between three agents')).toBeNull();
  });

  it.each(['yes', 'да, давай'])(
    'finds %s where the user typed it, and leaves what it means to the agent',
    async (answer) => {
      await typed(answer);

      expect(await asked(answer)).toMatchObject({ rowId: 'item-1' });
    },
  );

  it.each([
    ['an answer Geniro wrote for a question card', { cardIds: ['card-1'] }],
    ['what Geniro wrote for another card the user pressed', { byGeniro: true }],
    ['a first message from the board, a schedule or the manager', {}],
    ['a message of an imported conversation', { imported: true }],
  ])('takes %s for no request', async (_name, more) => {
    await written(ASKS, more);

    expect(await asked(ASKS)).toBeNull();
  });

  it('forgets a request of an earlier turn', async () => {
    await typed(ASKS);
    await turnEnds();
    await typed('Now fix the footer');

    expect(await asked(ASKS)).toBeNull();
  });

  it('still counts a request whose turn asked a question, once it is answered', async () => {
    await typed(ASKS);
    await asks('card-1', 'Which files?');
    await turnEnds();
    await written('Both files', { cardIds: ['card-1'] });

    expect(await asked(ASKS)).toMatchObject({ rowId: 'item-1' });
  });

  it('counts what the user typed into the answer, never what the agent wrote on the card', async () => {
    await typed('Fix the checkout');
    await asks('card-1', 'May I split it between two agents?');
    await row('approval_verdict', {
      id: 'card-1',
      allow: true,
      answer: 'split it between two agents, and give one of them the docs',
    });

    expect(await asked('split it between two agents')).toBeNull();
    expect(await asked('give one of them the docs')).toMatchObject({
      rowId: 'item-3',
    });
  });

  it('takes the agent’s own question, quoted in an answer sent as a message, for no request', async () => {
    await typed(
      [
        'My answer to a question that is no longer open:',
        '> Two files are left.\n>\n> Should I do it with two agents?',
        'No, do it yourself. Give the docs to a third',
      ].join('\n\n'),
    );

    expect(await asked('do it with two agents')).toBeNull();
    expect(await asked('open: No, do it yourself')).toBeNull();
    expect(await asked('Give the docs to a third')).toMatchObject({
      rowId: 'item-1',
    });
  });

  it.each([
    ['a fenced block', `\`\`\`ts\nit('${ASKS}', () => {});\n\`\`\``],
    ['an indented block', `    it('first');\n\n    it('${ASKS}');`],
    ['code in a line', `What does \`${ASKS}\` test?`],
    ['a quote that goes on without its mark', `> The plan says:\n${ASKS}`],
  ])('takes the words of %s for no request', async (_name, pasted) => {
    await typed(
      ['Why does it fail?', pasted, 'Give the docs to a third'].join('\n\n'),
    );

    expect(await asked(ASKS)).toBeNull();
    expect(await asked('Give the docs to a third')).not.toBeNull();
  });

  it.each([
    ['an indented list item', `- the cart\n    - ${ASKS}`],
    ['a list right under a quote', `> The cart is slow.\n- ${ASKS}`],
    ['a line with an odd backtick', `It\`s slow, ${ASKS}`],
  ])('still counts the user’s own words in %s', async (_name, text) => {
    await typed(text);

    expect(await asked(ASKS)).toMatchObject({ rowId: 'item-1' });
  });

  it('lets one request start one group: the same words again prove nothing', async () => {
    await typed(`${ASKS}. Later give the docs to a third`);
    const first = (await asked(ASKS))!;

    expect(await asked(ASKS, [first])).toBeNull();
    expect(await asked('give the docs to a third', [first])).not.toBeNull();
  });

  it('leaves out of what the manager may quote the words Geniro wrote for a pressed card', async () => {
    await typed('Start the checkout thread');
    await written('The user approved starting "Merge everything"', {
      byGeniro: true,
    });

    expect((await words.saidInOpenTurn(RUN)).map(({ text }) => text)).toEqual([
      'Start the checkout thread',
    ]);
  });

  describe('a note typed beside a card’s button', () => {
    const START = { id: 'start-1', toolName: HOST_START_THREAD_TOOL };
    const told = () =>
      row('system', { severity: 'info', verdictsOf: [START.id], woke: true });
    const quotable = async () =>
      (await words.saidInOpenTurn(RUN)).map(({ text }) => text);

    it('is what the user said to the manager in the turn it opens, and starts no agent in a chat', async () => {
      await row('approval_request', START);
      await turnEnds();
      await row('approval_verdict', {
        id: START.id,
        allow: true,
        answer: ASKS,
      });
      await told();

      expect(await quotable()).toEqual([ASKS]);
      expect(await asked(ASKS)).toBeNull();

      await turnEnds();
      expect(await quotable()).toEqual([]);
    });

    it('is not what Geniro wrote there: why the act failed', async () => {
      await row('approval_request', START);
      await turnEnds();
      await row('approval_verdict', {
        id: START.id,
        allow: true,
        answer: 'the project is gone',
        outcome: { kind: 'not-saved' },
      });
      await told();

      expect(await quotable()).toEqual([]);
    });
  });

  it('dates the last typed message by its press, past what Geniro wrote after it', async () => {
    await typed('Fix the footer');
    await written('Declined', { byGeniro: true });

    expect(await words.lastTyped(RUN)).toMatchObject({ seq: 0 });
  });
});
