import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { Item } from '../../runs/entity/item.entity';
import type { ItemKind } from '../../runs/runs.types';
import type { SessionHoldsMessageInput } from '../adapters/adapter.types';
import { UI_OBSCURED_MASK } from '../chat.types';
import { untakenMessage } from './untaken-message';

interface Row {
  kind: ItemKind;
  role?: string;
  memberId?: string | null;
  payload?: Record<string, unknown>;
}

const said = (text: string, more: Record<string, unknown> = {}): Row => ({
  kind: 'message',
  role: 'user',
  payload: { text, ...more },
});
const forAnother = said('Postgres', { answerFor: 'b' });
const answered: Row = { kind: 'message', role: 'assistant' };
const cutOff: Row = {
  kind: 'error',
  payload: { interrupted: true, continues: true },
};

function read(
  rows: readonly Row[],
  {
    sessionId = null,
    holds = false,
    memberId = null,
  }: {
    sessionId?: string | null;
    holds?: boolean;
    memberId?: string | null;
  } = {},
) {
  const items = rows.map(
    (row, seq) =>
      ({
        id: `row-${seq}`,
        seq,
        kind: row.kind,
        role: row.role ?? null,
        memberId: row.memberId ?? null,
        payload: JSON.stringify(row.payload ?? {}),
      }) as Item,
  );
  const sessionHoldsMessage = vi.fn(
    async (_input: SessionHoldsMessageInput) => holds,
  );
  const answer = untakenMessage(
    {
      itemDao: {
        newestUserMessages: async (_run, limit) =>
          items
            .filter(({ role }) => role === 'user')
            .reverse()
            .slice(0, limit),
        rowsOfKinds: async (_run, kinds, range) =>
          items.filter(
            ({ kind, seq }) =>
              kinds.includes(kind) && seq > (range as { after: number }).after,
          ),
        rowsByPayloadId: async (_run, kinds, ids, range) =>
          items.filter(
            ({ kind, payload, seq }) =>
              kinds.includes(kind) &&
              seq < (range as { before: number }).before &&
              ids.includes((JSON.parse(payload) as { id: string }).id),
          ),
      },
      attachments: {
        read: (_run, id) => {
          if (id === 'gone') {
            throw new Error('no such file');
          }
          return {
            id,
            mediaType: 'image/png',
            bytes: Buffer.from(id),
          } as never;
        },
      },
      adapter: {
        geniroCommandFor: (text) =>
          text === '/compact' ? ({ name: 'compact' } as never) : null,
        sessionHoldsMessage,
      },
    },
    { runId: 'run-1', memberId },
    { sessionId, configDir: null, cwd: '/work' },
    {} as EntityManager,
  );
  return { answer, sessionHoldsMessage };
}

describe('untakenMessage', () => {
  it('is the message the agent did nothing after, with its pictures', async () => {
    const { answer } = read([
      said('hello'),
      answered,
      { kind: 'turn_complete' },
      said('rename it', { images: [{ id: 'pic' }, { id: 'gone' }] }),
      cutOff,
    ]);
    expect(await answer).toMatchObject({
      id: 'row-3',
      text: 'rename it',
      images: [
        {
          mediaType: 'image/png',
          data: Buffer.from('pic').toString('base64'),
        },
      ],
    });
  });

  it('is never an answer sent to another member, but the lead’s own message before it', async () => {
    const rows = [said('rename it'), forAnother, cutOff];
    expect(await read(rows, { memberId: 'a' }).answer).toMatchObject({
      text: 'rename it',
    });
    expect(await read(rows, { memberId: 'b' }).answer).toMatchObject({
      text: 'Postgres',
    });
  });

  it('is still that message though the stop closed the turn it was to continue', async () => {
    const { answer } = read(
      [
        said('rename it'),
        {
          kind: 'turn_cancelled',
          memberId: 'lead',
          payload: { continues: true },
        },
        cutOff,
      ],
      { memberId: 'lead' },
    );
    expect((await answer)?.text).toBe('rename it');
  });

  it('is still that message after a second stop cut its continuation off', async () => {
    const { answer } = read([
      said('rename it'),
      cutOff,
      { kind: 'system', payload: { woke: true } },
      cutOff,
    ]);
    expect((await answer)?.text).toBe('rename it');
  });

  it.each<[string, Row[]]>([
    [
      'the agent had answered, whose turn a monitor then followed',
      [said('rename it'), { kind: 'turn_complete' }, cutOff],
    ],
    [
      'the user saw fail',
      [said('rename it'), { kind: 'error', payload: {} }, cutOff],
    ],
    [
      'the user stopped',
      [said('rename it'), { kind: 'turn_cancelled' }, cutOff],
    ],
    ['is Geniro’s own command', [said('/compact'), cutOff]],
    ['is empty', [said('  '), cutOff]],
  ])('is nothing for one %s', async (_which, rows) => {
    expect(await read(rows).answer).toBeNull();
  });

  it('is never a message that joined a running turn, but the one that opened it', async () => {
    const joined = said('and the tests', { deliveryId: 'd1' });
    expect((await read([said('rename it'), joined, cutOff]).answer)?.text).toBe(
      'rename it',
    );
  });

  describe('beside a message shown as not sent', () => {
    const notSent = (
      text: string,
      id: string,
      images: { id: string }[] = [],
    ): Row[] => [
      said(text, { deliveryId: id, images }),
      { kind: 'system', payload: { unsentMessages: [id] } },
    ];

    it('is never that message, which only the user sends again', async () => {
      const { answer: untaken } = read([
        said('hello'),
        answered,
        { kind: 'turn_complete' },
        ...notSent('Use Amber', 'd1'),
        cutOff,
      ]);
      expect(await untaken).toBeNull();
    });

    it('leaves the user’s own message of the same words and picture to be given', async () => {
      const { answer: untaken } = read([
        said('Use it', { images: [{ id: 'pic' }] }),
        ...notSent('Use it', 'd1', [{ id: 'pic-copy' }]),
        cutOff,
      ]);
      expect((await untaken)?.id).toBe('row-0');
    });

    describe('left by a stop during an answer’s hand-over', () => {
      const card = (id: string): Row => ({
        kind: 'approval_verdict',
        payload: { id, allow: true },
      });
      const leftOver = (id: string): Row =>
        said(id, { deliveryId: `d-${id}`, cardIds: [id] });

      it.each<[string, Row[]]>([
        [
          'names its cards',
          [card('c1'), said('Amber', { cardIds: ['c1'] }), cutOff],
        ],
        [
          'names its one card as betas 150 to 153 wrote it',
          [card('c1'), said('Amber', { answersCard: 'c1' }), cutOff],
        ],
      ])('leaves an answer to its Resend whose row %s', async (_how, rows) => {
        expect(await read([...rows, leftOver('c1')]).answer).toBeNull();
        expect((await read([...rows, leftOver('c2')]).answer)?.text).toBe(
          'Amber',
        );
      });

      it('leaves answers sent together to their Resend, whose row those betas gave no card', async () => {
        const { answer } = read([
          card('c1'),
          card('c2'),
          said('Amber\n\nIndigo'),
          cutOff,
          leftOver('c1'),
          leftOver('c2'),
        ]);
        expect(await answer).toBeNull();
      });

      it.each<[string, Row[]]>([
        [
          'typed by the user',
          [
            card('c1'),
            card('c2'),
            said('Ship it', { clientMessageId: 'm1' }),
            cutOff,
          ],
        ],
        [
          'whose turn the cards were answered in',
          [said('Ship it'), card('c1'), card('c2'), cutOff],
        ],
      ])('still gives another message, %s', async (_which, rows) => {
        const { answer } = read([...rows, leftOver('c1'), leftOver('c2')]);
        expect((await answer)?.text).toBe('Ship it');
      });
    });

    it('is still given when the same words joined the turn and were not dropped', async () => {
      const { answer: untaken } = read([
        said('go on'),
        said('go on', { deliveryId: 'd1' }),
        cutOff,
      ]);
      expect((await untaken)?.text).toBe('go on');
    });
  });

  it('gives a card’s answer that opens with / as the agent was given it', async () => {
    const { answer } = read([said('/compact', { literal: true }), cutOff]);
    expect((await answer)?.text).toBe('The user responded: /compact');
  });

  it('never gives the text of a card with a hidden field, and says so instead', async () => {
    const pressed = `Token: ${UI_OBSCURED_MASK}`;
    const { answer } = read([said(pressed, { withheld: true }), cutOff]);
    const { text } = (await answer)!;
    expect(text).not.toContain(UI_OBSCURED_MASK);
    expect(text).toContain('show the card again');

    const typed = read([said(pressed, { withheld: false }), cutOff]);
    expect((await typed.answer)?.text).toBe(pressed);
  });

  it('is nothing once its CLI’s own store holds it by its id', async () => {
    const { answer, sessionHoldsMessage } = read(
      [said('hello'), answered, said('rename it'), answered, cutOff],
      { sessionId: 'sess-1', holds: true },
    );
    expect(await answer).toBeNull();
    expect(sessionHoldsMessage).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      configDir: null,
      cwd: '/work',
      messageId: 'row-2',
    });
  });

  it.each<[string, Row[]]>([
    ['the agent did nothing after', [said('rename it'), cutOff]],
    ['the agent began on', [said('rename it'), answered, cutOff]],
    ['is pictures alone', [said('', { images: [{ id: 'pic' }] }), cutOff]],
    [
      'repeats an earlier one',
      [
        said('rename it'),
        { kind: 'turn_cancelled' },
        said('rename it', { images: [{ id: 'pic' }] }),
        cutOff,
      ],
    ],
  ])('is given again unproven, though %s', async (_which, rows) => {
    const at = rows.findLastIndex(({ role }) => role === 'user');
    expect(await read(rows, { sessionId: 'sess-1' }).answer).toMatchObject({
      id: `row-${at}`,
    });
  });

  it('is nothing once a turn of its own member ended, not another’s', async () => {
    const rows: Row[] = [
      said('rename it'),
      { kind: 'turn_complete', memberId: 'lead' },
      cutOff,
    ];
    expect(await read(rows, { memberId: 'lead' }).answer).toBeNull();
    expect((await read(rows, { memberId: 'builder' }).answer)?.text).toBe(
      'rename it',
    );
  });
});
