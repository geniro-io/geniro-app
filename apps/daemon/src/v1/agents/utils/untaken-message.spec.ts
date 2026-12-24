import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { Item } from '../../runs/entity/item.entity';
import type { ItemKind } from '../../runs/runs.types';
import type {
  SessionResumability,
  SessionResumableInput,
} from '../adapters/adapter.types';
import { pictureDigest } from '../adapters/utils/session-prompt.utils';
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
const answered: Row = { kind: 'message', role: 'assistant' };
const cutOff: Row = {
  kind: 'error',
  payload: { interrupted: true, continues: true },
};

function read(
  rows: readonly Row[],
  {
    sessionId = null,
    resumability = 'resumable',
    memberId = null,
  }: {
    sessionId?: string | null;
    resumability?: SessionResumability;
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
  const sessionResumable = vi.fn(
    async (_input: SessionResumableInput) => resumability,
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
        agentWorkedAfter: async (_run, member, after) =>
          items.some(
            (item) =>
              item.seq > after &&
              item.memberId === member &&
              (item.role === 'assistant' || item.kind === 'tool_call'),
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
            bytes: Buffer.from(id.replace(/-copy$/, '')),
          } as never;
        },
      },
      adapter: {
        geniroCommandFor: (text) =>
          text === '/compact' ? ({ name: 'compact' } as never) : null,
        sessionResumable,
      },
    },
    { runId: 'run-1', memberId },
    { sessionId, configDir: null, cwd: '/work' },
    {} as EntityManager,
  );
  return { answer, sessionResumable };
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
    expect(await answer).toEqual({
      id: 'row-3',
      text: 'rename it',
      begun: false,
      images: [
        {
          mediaType: 'image/png',
          data: Buffer.from('pic').toString('base64'),
        },
      ],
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
    ['the agent worked on', [said('rename it'), { kind: 'tool_call' }, cutOff]],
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
    expect(
      await read([said('rename it'), answered, joined, cutOff]).answer,
    ).toBeNull();
  });

  describe('beside a message shown as not sent', () => {
    const answer = said('Use Amber', { answersCard: 'card-1' });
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

    it.each([
      ['its own copy', answer, notSent('Use Amber', 'd1')],
      [
        'copies of the answers it joined',
        said('Use Amber\n\nShip on Friday'),
        [...notSent('Use Amber', 'd1'), ...notSent('Ship on Friday', 'd2')],
      ],
      [
        'its own copy, pictures included',
        said('Use Amber', { images: [{ id: 'pic' }] }),
        notSent('Use Amber', 'd1', [{ id: 'pic-copy' }]),
      ],
      [
        'its own copy of pictures alone',
        said('', { images: [{ id: 'pic' }] }),
        notSent('', 'd1', [{ id: 'pic-copy' }]),
      ],
    ])(
      'is nothing when the stop left %s shown as not sent',
      async (_which, opening, copy) => {
        expect(await read([opening, cutOff, ...copy]).answer).toBeNull();
      },
    );

    it.each(['and the tests', 'Amber'])(
      'is still given when the one not sent is another message: %s',
      async (text) => {
        const { answer: untaken } = read([
          answer,
          cutOff,
          ...notSent(text, 'd1'),
        ]);
        expect((await untaken)?.text).toBe('Use Amber');
      },
    );

    it.each<[string, Row, Row[]]>([
      [
        'the same words with another picture',
        said('Use it', { images: [{ id: 'pic' }] }),
        notSent('Use it', 'd1', [{ id: 'other' }]),
      ],
      [
        'the same words with no picture',
        said('Use it', { images: [{ id: 'pic' }] }),
        notSent('Use it', 'd1'),
      ],
      [
        'another picture alone',
        said('', { images: [{ id: 'pic' }] }),
        notSent('', 'd1', [{ id: 'other' }]),
      ],
      [
        'one paragraph of it',
        said('Rename it\n\nRun the tests'),
        notSent('Run the tests', 'd1'),
      ],
    ])(
      'is still given when the one not sent holds %s',
      async (_what, opening, other) => {
        expect(await read([opening, ...other, cutOff]).answer).toMatchObject({
          id: 'row-0',
        });
      },
    );

    it('is still given when the same words joined the turn and were not dropped', async () => {
      const { answer: untaken } = read([
        said('go on'),
        said('go on', { deliveryId: 'd1' }),
        cutOff,
      ]);
      expect((await untaken)?.text).toBe('go on');
    });
  });

  it.each(['prompt-missing', 'unsaved'] as const)(
    'is given again though the agent began on it when its session reads %s',
    async (resumability) => {
      const { answer, sessionResumable } = read(
        [said('hello'), answered, said('rename it'), answered, cutOff],
        { sessionId: 'sess-1', resumability },
      );
      expect(await answer).toMatchObject({ text: 'rename it', begun: true });
      expect(sessionResumable).toHaveBeenCalledWith({
        sessionId: 'sess-1',
        configDir: null,
        cwd: '/work',
        prompts: [
          { id: 'row-0', text: 'hello', images: [] },
          { id: 'row-2', text: 'rename it', images: [] },
        ],
      });
    },
  );

  it('is nothing once its CLI’s own store holds it, though the agent did nothing yet', async () => {
    const { answer } = read(
      [said('hello'), answered, said('rename it'), cutOff],
      {
        sessionId: 'sess-1',
        resumability: 'resumable',
      },
    );
    expect(await answer).toBeNull();
  });

  it('goes by the agent’s own work when the store gives no answer', async () => {
    const unknown = { sessionId: 'sess-1', resumability: 'unknown' } as const;
    expect(
      await read([said('rename it'), cutOff], unknown).answer,
    ).toMatchObject({ text: 'rename it', begun: false });
    expect(
      await read([said('rename it'), answered, cutOff], unknown).answer,
    ).toBeNull();
  });

  it('is nothing for a message of pictures alone that the store holds, and asks with their digests', async () => {
    const pictures = said('', { images: [{ id: 'pic' }] });
    const { answer, sessionResumable } = read([pictures, cutOff], {
      sessionId: 'sess-1',
      resumability: 'resumable',
    });
    expect(await answer).toBeNull();
    expect(sessionResumable.mock.calls[0]![0].prompts).toEqual([
      { id: 'row-0', text: '', images: [pictureDigest(Buffer.from('pic'))] },
    ]);
    expect(
      await read([pictures, cutOff], {
        sessionId: 'sess-1',
        resumability: 'unknown',
      }).answer,
    ).toMatchObject({ id: 'row-0', text: '', begun: false });
  });

  it('reads a team member’s own work, not another’s', async () => {
    const rows = (memberId: string): Row[] => [
      said('rename it'),
      { ...answered, memberId },
      cutOff,
    ];
    expect(await read(rows('lead'), { memberId: 'lead' }).answer).toBeNull();
    expect(
      (await read(rows('builder'), { memberId: 'lead' }).answer)?.text,
    ).toBe('rename it');
  });
});
