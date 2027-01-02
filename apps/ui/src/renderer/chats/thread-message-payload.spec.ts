import { describe, expect, it } from 'vitest';

import {
  readThreadMessageRow,
  waitingMessageReasonWords,
} from './thread-message-payload';

const RECEIVED = {
  severity: 'info',
  message: 'Message from Pelican: hi',
  threadMessages: [
    {
      id: 'm1',
      fromRunId: 'r-pelican',
      fromTitle: 'Pelican',
      fromMember: null,
      text: 'hi',
    },
    {
      id: 'm2',
      fromRunId: 'r-otter',
      fromTitle: 'Otter',
      fromMember: 'Backend Engineer',
      text: 'line one\nline two',
    },
  ],
  woke: false,
};

const SENT = (sent: Record<string, unknown>) => ({
  severity: 'info',
  message: 'Message to Otter waits.',
  threadMessageSent: sent,
  woke: false,
});

describe('readThreadMessageRow', () => {
  it('reads every message a turn took, keeping each sender and its whole text', () => {
    expect(readThreadMessageRow(RECEIVED)).toEqual({
      kind: 'received',
      messages: [
        {
          id: 'm1',
          fromRunId: 'r-pelican',
          fromTitle: 'Pelican',
          fromMember: null,
          text: 'hi',
          inReplyTo: null,
        },
        {
          id: 'm2',
          fromRunId: 'r-otter',
          fromTitle: 'Otter',
          fromMember: 'Backend Engineer',
          text: 'line one\nline two',
          inReplyTo: null,
        },
      ],
    });
  });

  it('reads the reply a message answers, and null for a message that answers none', () => {
    const row = readThreadMessageRow({
      ...RECEIVED,
      threadMessages: [
        {
          ...RECEIVED.threadMessages[1],
          inReplyTo: { text: 'which build?', at: '2026-11-06T10:00:00.000Z' },
        },
        { ...RECEIVED.threadMessages[0], inReplyTo: null },
        { ...RECEIVED.threadMessages[0], id: 'm3', inReplyTo: 'a reply' },
      ],
    });
    expect(row).toEqual({
      kind: 'received',
      messages: [
        {
          id: 'm2',
          fromRunId: 'r-otter',
          fromTitle: 'Otter',
          fromMember: 'Backend Engineer',
          text: 'line one\nline two',
          inReplyTo: { text: 'which build?', at: '2026-11-06T10:00:00.000Z' },
        },
        {
          id: 'm1',
          fromRunId: 'r-pelican',
          fromTitle: 'Pelican',
          fromMember: null,
          text: 'hi',
          inReplyTo: null,
        },
        {
          id: 'm3',
          fromRunId: 'r-pelican',
          fromTitle: 'Pelican',
          fromMember: null,
          text: 'hi',
          inReplyTo: null,
        },
      ],
    });
  });

  it('reads the thread that woke a turn', () => {
    expect(
      readThreadMessageRow({
        severity: 'info',
        message: 'Woken by a message from Pelican.',
        threadWake: { fromRunId: 'r-pelican', fromTitle: 'Pelican' },
        woke: true,
      }),
    ).toEqual({ kind: 'woken', fromRunId: 'r-pelican', fromTitle: 'Pelican' });
  });

  it('reads a send with its outcome, and its reason when it waits', () => {
    expect(
      readThreadMessageRow(
        SENT({
          toRunId: 'r-otter',
          title: 'Otter',
          outcome: 'waiting',
          reason: 'stopped',
        }),
      ),
    ).toEqual({
      kind: 'sent',
      sent: {
        toRunId: 'r-otter',
        title: 'Otter',
        outcome: 'waiting',
        reason: 'stopped',
        text: null,
      },
    });
    expect(
      readThreadMessageRow(
        SENT({
          toRunId: 'r-otter',
          title: 'Otter',
          outcome: 'joined',
          reason: null,
        }),
      ),
    ).toEqual({
      kind: 'sent',
      sent: {
        toRunId: 'r-otter',
        title: 'Otter',
        outcome: 'joined',
        reason: null,
        text: null,
      },
    });
  });

  it('reads the text a send carries', () => {
    expect(
      readThreadMessageRow(
        SENT({
          toRunId: 'r-otter',
          title: 'Otter',
          outcome: 'woken',
          reason: null,
          text: 'Please rebase on main.',
        }),
      ),
    ).toEqual({
      kind: 'sent',
      sent: {
        toRunId: 'r-otter',
        title: 'Otter',
        outcome: 'woken',
        reason: null,
        text: 'Please rebase on main.',
      },
    });
  });

  it('reads every finished thread a row carries, each summary and pull request optional', () => {
    expect(
      readThreadMessageRow({
        severity: 'info',
        message: 't22 is done',
        threadDone: [
          {
            runId: 'r-otter',
            title: 'Otter',
            handle: 't22',
            summary: 'PRI-10 cancelled.',
            pullRequest: 146,
          },
          { runId: 'r-elves', title: 'Elves', handle: 't23' },
        ],
        woke: true,
      }),
    ).toEqual({
      kind: 'done',
      done: [
        {
          runId: 'r-otter',
          title: 'Otter',
          handle: 't22',
          summary: 'PRI-10 cancelled.',
          pullRequest: 146,
          pullRequestUrl: null,
        },
        {
          runId: 'r-elves',
          title: 'Elves',
          handle: 't23',
          summary: null,
          pullRequest: null,
          pullRequestUrl: null,
        },
      ],
    });
  });

  it('keeps a finished thread’s pull request URL only when it names that number', () => {
    const url = 'https://git.acme.dev/acme/platform/web/-/merge_requests/42';
    const done = (pullRequest: number, pullRequestUrl: string) => {
      const row = readThreadMessageRow({
        severity: 'info',
        message: 't22 is done',
        threadDone: [
          {
            runId: 'r-otter',
            title: 'Otter',
            handle: 't22',
            pullRequest,
            pullRequestUrl,
          },
        ],
      });
      return row?.kind === 'done' ? row.done[0]?.pullRequestUrl : undefined;
    };
    expect(done(42, url)).toBe(url);
    expect(done(43, url)).toBeNull();
    expect(done(42, 'https://example.com/not-a-pull-request')).toBeNull();
  });

  it('reads what became of the previous event from a done row, keeping only well-formed facts', () => {
    const previous = (value: unknown) => {
      const row = readThreadMessageRow({
        threadDone: [
          { runId: 'r-otter', title: 'Otter', handle: 't22', previous: value },
        ],
      });
      return row?.kind === 'done' ? row.done[0]?.previous : undefined;
    };
    expect(
      previous({
        answered: { text: 'Go on', at: '2026-12-07T07:30:00.000Z' },
        dismissedAt: '2026-12-07T07:31:00.000Z',
        restoredAt: '2026-12-07T07:32:00.000Z',
      }),
    ).toEqual({
      answered: { text: 'Go on', at: '2026-12-07T07:30:00.000Z' },
      dismissedAt: '2026-12-07T07:31:00.000Z',
      restoredAt: '2026-12-07T07:32:00.000Z',
    });
    expect(previous({})).toEqual({});
    expect(previous({ answered: { text: 'Go on' }, dismissedAt: 7 })).toEqual(
      {},
    );
    expect(previous('Go on')).toBeUndefined();
  });

  it('reads nothing from a done row missing its thread or handle, as rows before it was written', () => {
    expect(
      readThreadMessageRow({
        severity: 'info',
        message: 't22 is done',
        woke: true,
      }),
    ).toBeNull();
    expect(
      readThreadMessageRow({
        threadDone: [{ runId: 'r-otter', title: 'Otter' }],
      }),
    ).toBeNull();
  });

  it('reads nothing from a row that carries none of the four fields', () => {
    expect(
      readThreadMessageRow({ severity: 'info', message: 'plain', woke: false }),
    ).toBeNull();
    expect(readThreadMessageRow(null)).toBeNull();
    expect(readThreadMessageRow('threadWake')).toBeNull();
  });

  it('reads nothing from a send with an outcome or reason it does not know', () => {
    expect(
      readThreadMessageRow(
        SENT({
          toRunId: 'r-otter',
          title: 'Otter',
          outcome: 'sent',
          reason: null,
        }),
      ),
    ).toBeNull();
    expect(
      readThreadMessageRow(
        SENT({
          toRunId: 'r-otter',
          title: 'Otter',
          outcome: 'waiting',
          reason: 'bored',
        }),
      ),
    ).toBeNull();
    expect(
      readThreadMessageRow({ threadWake: { fromRunId: 'r-pelican' } }),
    ).toBeNull();
  });

  it('skips a message missing a field and keeps the valid ones', () => {
    const row = readThreadMessageRow({
      threadMessages: [
        { id: 'm0', fromRunId: 'r-x', fromTitle: 'X', fromMember: null },
        RECEIVED.threadMessages[0],
      ],
    });
    expect(row).toEqual({
      kind: 'received',
      messages: [{ ...RECEIVED.threadMessages[0], inReplyTo: null }],
    });
  });
});

it('reads what a chat answered a message sent from the manager’s chat, and nothing without its words', () => {
  const replied = {
    runId: 'r-otter',
    title: 'Otter',
    handle: 't3',
    text: 'Pathing is open.',
    inReplyTo: { text: 'Which one?', at: '2027-01-02T10:00:00.000Z' },
  };
  expect(readThreadMessageRow({ threadReplied: replied })).toEqual({
    kind: 'replied',
    replied,
  });
  expect(
    readThreadMessageRow({ threadReplied: { ...replied, text: '' } }),
  ).toBeNull();
});

describe('readThreadMessageRow waiting items', () => {
  it('reads a kind with its items', () => {
    expect(
      readThreadMessageRow({
        waitingItems: {
          kind: 'lesson',
          items: [
            { id: 'l1', title: 'Run lint first' },
            { id: 'l2', title: 'Pin the node version' },
          ],
        },
      }),
    ).toEqual({
      kind: 'waiting',
      waiting: {
        kind: 'lesson',
        items: [
          { id: 'l1', title: 'Run lint first' },
          { id: 'l2', title: 'Pin the node version' },
        ],
      },
    });
  });

  it.each([
    ['an unknown kind', { kind: 'note', items: [{ id: 'a', title: 'b' }] }],
    ['no items', { kind: 'memory', items: [] }],
    ['items that are not a list', { kind: 'memory', items: 'a' }],
    ['an item without a title', { kind: 'memory', items: [{ id: 'a' }] }],
    ['an item without an id', { kind: 'knowledge', items: [{ title: 'a' }] }],
    ['a value that is not an object', 'memory'],
  ])('reads %s as no row', (_name, waitingItems) => {
    expect(readThreadMessageRow({ waitingItems })).toBeNull();
  });
});

describe('waitingMessageReasonWords', () => {
  it('speaks from the thread holding the message, never to the sender', () => {
    expect(waitingMessageReasonWords('sender_opted_out')).toBe(
      'Goes out with the next turn: the sender did not wake this chat',
    );
    expect(waitingMessageReasonWords('running_turn')).toBe(
      'Goes out when this turn ends',
    );
  });
});
