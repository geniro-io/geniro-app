import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it } from 'vitest';

import {
  asEmbeddingIndex,
  FakeEmbeddingIndex,
} from '../../embeddings/__tests__/fake-embedding-index';
import { teamNoteBrokerOver } from '../__tests__/team-note-broker';
import {
  type ItemWire,
  TEAM_NOTE_MAX_CHARS,
  TEAM_NOTES_BRIEF_BUDGET_CHARS,
  TEAM_NOTES_PER_RUN,
  type TeamNotesQuery,
  type TeamNotesReadOutcome,
  type TeamNoteWriteOutcome,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { TEAM_NOTE_SUBJECT_EXAMPLES } from '../utils/team-note-subject';
import type { HostSinkUnavailable } from './host-sink.broker';
import { PullRequestStandings } from './pull-request-standings';
import type { TeamNoteBroker } from './team-note.broker';
import { type TeamNoteSink, type TeamNoteWriter } from './team-note.broker';

interface Row {
  seq: number;
  payload: string;
  createdAt: Date;
}

/**
 * An in-memory `items` table for `team_note` rows, keyed by run. Payloads are
 * stored as JSON TEXT, as the column holds them, so the broker's own parse is
 * what reads them back.
 */
class FakeItems {
  readonly rows = new Map<string, Row[]>();
  private nextSeq = 1;

  /** The write a sink makes; `delayMs` widens the window two racing writes share. */
  async persist(
    runId: string,
    payload: unknown,
    delayMs = 0,
  ): Promise<ItemWire> {
    if (delayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
    const seq = this.nextSeq++;
    const list = this.rows.get(runId) ?? [];
    list.push({
      seq,
      payload: JSON.stringify(payload),
      createdAt: new Date(seq * 1000),
    });
    this.rows.set(runId, list);
    return { seq } as ItemWire;
  }

  seed(runId: string, count: number): void {
    for (let i = 0; i < count; i += 1) {
      void this.persist(runId, {
        kind: 'fact',
        text: `seeded ${i}`,
        nodeId: 'seed',
        conversationId: null,
      });
    }
  }

  dao(): ItemDao {
    return {
      teamNoteRows: (runId: string) =>
        Promise.resolve([...(this.rows.get(runId) ?? [])]),
      teamNoteCount: (runId: string) =>
        Promise.resolve((this.rows.get(runId) ?? []).length),
    } as unknown as ItemDao;
  }
}

/** The thread's own list: #12 is in both of its repositories, #971 in one. */
const RUN_PULL_REQUESTS = [
  { owner: 'acme', repo: 'web', number: 971, opened: true },
  { owner: 'acme', repo: 'web', number: 12, opened: true },
  { owner: 'acme', repo: 'api', number: 12, opened: false },
];

const NAMES: Record<string, string> = {
  manager: 'Manager',
  engineer: 'Backend Engineer',
  reviewer: 'Code Reviewer',
};

/** Caller keys in this spec are `node` or `node/conversation`. */
function writerOf(caller: string): TeamNoteWriter {
  const [memberId, conversationId] = caller.split('/');
  return {
    memberId: memberId!,
    conversationId: conversationId ?? null,
    callId: conversationId === undefined ? null : `call-${conversationId}`,
  };
}

function sinkFor(items: FakeItems, runId: string, delayMs = 0): TeamNoteSink {
  return {
    persistItem: (_nodeId, _kind, _role, payload) =>
      items.persist(runId, payload, delayMs),
    writer: writerOf,
    agentName: (memberId) => NAMES[memberId] ?? memberId,
    pullRequests: () => Promise.resolve(RUN_PULL_REQUESTS),
  };
}

function setUp(deps: Parameters<typeof teamNoteBrokerOver>[2] = {}): {
  broker: TeamNoteBroker;
  items: FakeItems;
} {
  const items = new FakeItems();
  const em = { fork: () => em } as unknown as EntityManager;
  return { broker: teamNoteBrokerOver(em, items.dao(), deps), items };
}

/** Register every named member of `runId` on the broker. */
function register(
  broker: TeamNoteBroker,
  items: FakeItems,
  runId: string,
  nodes: string[],
  delayMs = 0,
): void {
  for (const memberId of nodes) {
    broker.register(runId, memberId, sinkFor(items, runId, delayMs));
  }
}

const QUERY: TeamNotesQuery = {
  kinds: [],
  author: null,
  subject: null,
  query: null,
  since: null,
  before: null,
  limit: 50,
  includeSuperseded: false,
  unreadOnly: false,
  ids: [],
};

const UNREAD: TeamNotesQuery = { ...QUERY, unreadOnly: true };

function written(outcome: TeamNoteWriteOutcome | HostSinkUnavailable): {
  seq: number;
  unread: number;
} {
  if (outcome.status !== 'written') {
    throw new Error(`expected a write, got ${JSON.stringify(outcome)}`);
  }
  return outcome;
}

function read(
  outcome: TeamNotesReadOutcome | HostSinkUnavailable,
): TeamNotesReadOutcome {
  if (outcome.status !== 'read') {
    throw new Error(`expected a read, got ${JSON.stringify(outcome)}`);
  }
  return outcome;
}

describe('TeamNoteBroker', () => {
  it('a note written by one agent is read by another agent of the same run and not by another run', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    register(broker, items, 'run-b', ['manager']);

    const note = written(
      await broker.write('run-a', 'engineer', 'engineer/c1', {
        kind: 'contract',
        text: 'POST /orders returns { id, status }',
      }),
    );

    const seen = read(await broker.read('run-a', 'manager', 'manager', QUERY));
    expect(seen.notes).toHaveLength(1);
    expect(seen.notes[0]).toMatchObject({
      seq: note.seq,
      kind: 'contract',
      text: 'POST /orders returns { id, status }',
      memberId: 'engineer',
      conversationId: 'c1',
      callId: 'call-c1',
      author: 'Backend Engineer',
    });

    const other = read(await broker.read('run-b', 'manager', 'manager', QUERY));
    expect(other.notes).toEqual([]);
  });

  it("reads the notes asked for by number, replaced ones included, and no other run's", async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    const note = async (text: string, supersedes?: number) =>
      written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'decision',
          text,
          ...(supersedes === undefined ? {} : { supersedes }),
        }),
      ).seq;
    const old = await note('use REST');
    await note('use gRPC', old);
    const last = await note('ship it');

    const seen = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        ids: [old, last, 999],
      }),
    );

    expect(seen.notes.map((entry) => entry.seq)).toEqual([last, old]);
    expect(seen.hidden).toEqual({ replaced: 0, settled: 0 });
  });

  it('is not offered, and answers unavailable, for a member with no sink', async () => {
    const { broker } = setUp();

    expect(broker.canUse('run-a', 'manager')).toBe(false);
    const outcome = await broker.write('run-a', 'manager', 'manager', {
      kind: 'fact',
      text: 'x',
    });
    expect(outcome.status).toBe('unavailable');
  });

  it('refuses text over 16,000 characters and the 5,001st note of a run, also when two writes race at 4,999', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer'], 5);

    const long = await broker.write('run-a', 'manager', 'manager', {
      kind: 'fact',
      text: 'x'.repeat(TEAM_NOTE_MAX_CHARS + 1),
    });
    expect(long).toMatchObject({ status: 'refused' });
    expect(items.rows.get('run-a')).toBeUndefined();

    items.seed('run-a', TEAM_NOTES_PER_RUN - 1);

    const [first, second] = await Promise.all([
      broker.write('run-a', 'manager', 'manager', {
        kind: 'fact',
        text: 'one',
      }),
      broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'two',
      }),
    ]);

    expect([first.status, second.status].sort()).toEqual([
      'refused',
      'written',
    ]);
    expect(items.rows.get('run-a')).toHaveLength(TEAM_NOTES_PER_RUN);
  });

  it('a superseding note hides the older one unless include_superseded', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);

    const old = written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'decision',
        text: 'use REST',
      }),
    );
    const newer = written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'decision',
        text: 'use gRPC — REST adds a gateway hop',
        supersedes: old.seq,
      }),
    );

    const plain = read(await broker.read('run-a', 'manager', 'manager', QUERY));
    expect(plain.notes.map((note) => note.seq)).toEqual([newer.seq]);
    expect(plain.notes[0]?.supersedes).toBe(old.seq);

    const all = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        includeSuperseded: true,
      }),
    );
    expect(all.notes.map((note) => [note.seq, note.supersededBy])).toEqual([
      [newer.seq, null],
      [old.seq, newer.seq],
    ]);
  });

  it('never counts a superseded note as unread, so a plain read clears the figure', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    const old = written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'decision',
        text: 'use REST',
      }),
    );
    await broker.write('run-a', 'engineer', 'engineer', {
      kind: 'decision',
      text: 'use gRPC',
      supersedes: old.seq,
    });
    const manager = { memberId: 'manager', conversationId: null };
    // Only the replacement is news.
    expect(broker.unreadCount('run-a', manager)).toBe(1);

    const plain = read(await broker.read('run-a', 'manager', 'manager', QUERY));
    expect(plain.unread).toBe(0);
    expect(broker.unreadCount('run-a', manager)).toBe(0);

    // And after a restart, rebuilt from the rows, it still does not count.
    broker.forgetRun('run-a');
    await broker.prime('run-a');
    expect(broker.unreadCount('run-a', manager)).toBe(1);
  });

  it('refuses supersedes naming another run or a later seq', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager']);
    register(broker, items, 'run-b', ['manager']);

    const elsewhere = written(
      await broker.write('run-b', 'manager', 'manager', {
        kind: 'fact',
        text: 'run b fact',
      }),
    );
    const otherRun = await broker.write('run-a', 'manager', 'manager', {
      kind: 'fact',
      text: 'tries to replace run b',
      supersedes: elsewhere.seq,
    });
    expect(otherRun).toMatchObject({ status: 'refused' });

    const later = await broker.write('run-a', 'manager', 'manager', {
      kind: 'fact',
      text: 'tries to replace the future',
      supersedes: elsewhere.seq + 100,
    });
    expect(later).toMatchObject({ status: 'refused' });
    expect(items.rows.get('run-a')).toBeUndefined();
  });

  it('pages past the 60,000-character budget with a before cursor and an older-count', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    const seqs: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      seqs.push(
        written(
          await broker.write('run-a', 'engineer', 'engineer', {
            kind: 'fact',
            text: `${i}`.repeat(15_000),
          }),
        ).seq,
      );
    }

    const first = read(await broker.read('run-a', 'manager', 'manager', QUERY));
    // Three notes of 15,000 characters fit 60,000 with their overhead; a fourth does not.
    expect(first.notes.map((note) => note.seq)).toEqual(
      seqs.slice(-3).reverse(),
    );
    expect(first.olderRemaining).toBe(7);
    expect(first.nextBefore).toBe(seqs[7]);

    const next = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        before: first.nextBefore,
      }),
    );
    expect(next.notes.map((note) => note.seq)).toEqual(
      seqs.slice(4, 7).reverse(),
    );
    expect(next.olderRemaining).toBe(4);
  });

  it('counts unread per conversation and a missing cursor counts every note the conversation did not write', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer', 'reviewer']);

    written(
      await broker.write('run-a', 'engineer', 'engineer/c1', {
        kind: 'pitfall',
        text: 'the seed script needs GENIRO_SEED_FORCE',
      }),
    );
    const own = written(
      await broker.write('run-a', 'reviewer', 'reviewer', {
        kind: 'fact',
        text: 'CI runs on ubuntu-22.04',
      }),
    );

    // The writer is not told about its own note, only the engineer's.
    expect(own.unread).toBe(1);
    // Never read anything: every note it did not write.
    expect(
      broker.unreadCount('run-a', {
        memberId: 'manager',
        conversationId: null,
      }),
    ).toBe(2);
    // The same member in another conversation is another reader.
    expect(
      broker.unreadCount('run-a', {
        memberId: 'engineer',
        conversationId: 'c1',
      }),
    ).toBe(1);
    expect(
      broker.unreadCount('run-a', {
        memberId: 'engineer',
        conversationId: 'c2',
      }),
    ).toBe(2);

    const seen = read(await broker.read('run-a', 'manager', 'manager', QUERY));
    expect(seen.unread).toBe(0);
    expect(
      broker.unreadCount('run-a', {
        memberId: 'manager',
        conversationId: null,
      }),
    ).toBe(0);

    written(
      await broker.write('run-a', 'engineer', 'engineer/c1', {
        kind: 'fact',
        text: 'one more',
      }),
    );
    expect(
      broker.unreadCount('run-a', {
        memberId: 'manager',
        conversationId: null,
      }),
    ).toBe(1);
  });

  it('leaves the notes a narrowed read did not show unread', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    await broker.write('run-a', 'engineer', 'engineer', {
      kind: 'decision',
      text: 'd',
    });
    await broker.write('run-a', 'engineer', 'engineer', {
      kind: 'contract',
      text: 'c',
    });
    const manager = { memberId: 'manager', conversationId: null };

    // Contracts only, as the description asks before an interface changes:
    // the older decision was not shown, so it is still unread.
    const contracts = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        kinds: ['contract'],
      }),
    );
    expect(contracts.notes.map((note) => note.text)).toEqual(['c']);
    expect(contracts.unread).toBe(1);
    expect(broker.unreadCount('run-a', manager)).toBe(1);

    read(await broker.read('run-a', 'manager', 'manager', QUERY));
    expect(broker.unreadCount('run-a', manager)).toBe(0);
  });

  it('rebuilds a forgotten run from its rows: the notes stay readable and all count as unread again', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'kept in the transcript',
      }),
    );
    read(await broker.read('run-a', 'manager', 'manager', QUERY));

    // A daemon restart is a broker with no memory of the run.
    broker.forgetRun('run-a');
    expect(
      broker.unreadCount('run-a', {
        memberId: 'manager',
        conversationId: null,
      }),
    ).toBe(0);
    await broker.prime('run-a');
    expect(
      broker.unreadCount('run-a', {
        memberId: 'manager',
        conversationId: null,
      }),
    ).toBe(1);
  });

  it('a no-filter read shows only the notes the conversation was not shown and did not write, and then none', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer', 'reviewer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'first',
      }),
    );
    written(
      await broker.write('run-a', 'reviewer', 'reviewer', {
        kind: 'fact',
        text: 'second',
      }),
    );

    const first = read(
      await broker.read('run-a', 'manager', 'manager', UNREAD),
    );
    expect(first.notes.map((note) => note.text)).toEqual(['second', 'first']);
    expect(first.seenLeftOut).toBe(0);
    expect(first.unreadOnly).toBe(true);

    const again = read(
      await broker.read('run-a', 'manager', 'manager', UNREAD),
    );
    expect(again.notes).toEqual([]);
    expect(again.seenLeftOut).toBe(2);

    written(
      await broker.write('run-a', 'reviewer', 'reviewer', {
        kind: 'fact',
        text: 'third',
      }),
    );
    const later = read(
      await broker.read('run-a', 'manager', 'manager', UNREAD),
    );
    expect(later.notes.map((note) => note.text)).toEqual(['third']);
    expect(later.seenLeftOut).toBe(2);
  });

  it('since 0 reads every note, and a kind or author read still returns the notes already shown', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'shown',
      }),
    );
    read(await broker.read('run-a', 'manager', 'manager', UNREAD));

    const all = read(
      await broker.read('run-a', 'manager', 'manager', { ...QUERY, since: 0 }),
    );
    expect(all.notes.map((note) => note.text)).toEqual(['shown']);
    expect(all.unreadOnly).toBe(false);
    expect(all.seenLeftOut).toBe(0);

    const byAuthor = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        author: 'engineer',
      }),
    );
    expect(byAuthor.notes.map((note) => note.text)).toEqual(['shown']);
  });

  it('keeps a conversation’s own notes out of the no-filter read, and since 0 still returns them', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer/c1', {
        kind: 'fact',
        text: 'mine',
      }),
    );

    const unread = read(
      await broker.read('run-a', 'engineer', 'engineer/c1', UNREAD),
    );
    expect(unread.notes).toEqual([]);
    expect(unread.seenLeftOut).toBe(1);

    const all = read(
      await broker.read('run-a', 'engineer', 'engineer/c1', {
        ...QUERY,
        since: 0,
      }),
    );
    expect(all.notes.map((note) => note.text)).toEqual(['mine']);
  });

  it('a fresh conversation of a member gets every note it did not write on its first no-filter read', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'one',
      }),
    );
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'two',
      }),
    );
    read(await broker.read('run-a', 'manager', 'manager/c1', UNREAD));

    const other = read(
      await broker.read('run-a', 'manager', 'manager/c2', UNREAD),
    );
    expect(other.notes.map((note) => note.text)).toEqual(['two', 'one']);
  });

  it('forgetShown makes the next no-filter read show every note again', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'kept',
      }),
    );
    const manager = { memberId: 'manager', conversationId: null };
    read(await broker.read('run-a', 'manager', 'manager', UNREAD));
    expect(
      read(await broker.read('run-a', 'manager', 'manager', UNREAD)).notes,
    ).toEqual([]);

    broker.forgetShown('run-a', manager);
    expect(broker.unreadCount('run-a', manager)).toBe(1);
    const again = read(
      await broker.read('run-a', 'manager', 'manager', UNREAD),
    );
    expect(again.notes.map((note) => note.text)).toEqual(['kept']);
  });

  it('sessionOpened forgets what a conversation was shown only when its session id changes', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'kept',
      }),
    );
    const manager = { memberId: 'manager', conversationId: null };

    broker.sessionOpened('run-a', manager, 's1');
    read(await broker.read('run-a', 'manager', 'manager', UNREAD));
    broker.sessionOpened('run-a', manager, 's1');
    expect(
      read(await broker.read('run-a', 'manager', 'manager', UNREAD)).notes,
    ).toEqual([]);

    broker.sessionOpened('run-a', manager, 's2');
    expect(
      read(await broker.read('run-a', 'manager', 'manager', UNREAD)).notes.map(
        (note) => note.text,
      ),
    ).toEqual(['kept']);
  });

  it('a restart forgets what was shown and the session ids, so the first session after it forgets nothing more', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer']);
    written(
      await broker.write('run-a', 'engineer', 'engineer', {
        kind: 'fact',
        text: 'kept',
      }),
    );
    const manager = { memberId: 'manager', conversationId: null };
    broker.sessionOpened('run-a', manager, 's1');
    read(await broker.read('run-a', 'manager', 'manager', UNREAD));

    broker.forgetRun('run-a');
    await broker.prime('run-a');
    const afterRestart = read(
      await broker.read('run-a', 'manager', 'manager', UNREAD),
    );
    expect(afterRestart.notes.map((note) => note.text)).toEqual(['kept']);

    broker.sessionOpened('run-a', manager, 's2');
    expect(
      read(await broker.read('run-a', 'manager', 'manager', UNREAD)).notes,
    ).toEqual([]);
  });

  it('filters by kind and by author name or member id', async () => {
    const { broker, items } = setUp();
    register(broker, items, 'run-a', ['manager', 'engineer', 'reviewer']);
    await broker.write('run-a', 'engineer', 'engineer', {
      kind: 'contract',
      text: 'a',
    });
    await broker.write('run-a', 'reviewer', 'reviewer', {
      kind: 'pitfall',
      text: 'b',
    });
    await broker.write('run-a', 'engineer', 'engineer', {
      kind: 'pitfall',
      text: 'c',
    });

    const pitfalls = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        kinds: ['pitfall'],
      }),
    );
    expect(pitfalls.notes.map((note) => note.text)).toEqual(['c', 'b']);

    const byName = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        author: ' backend ENGINEER ',
      }),
    );
    expect(byName.notes.map((note) => note.text)).toEqual(['c', 'a']);

    const byId = read(
      await broker.read('run-a', 'manager', 'manager', {
        ...QUERY,
        author: 'reviewer',
      }),
    );
    expect(byId.notes.map((note) => note.text)).toEqual(['b']);
  });
  describe("a call's opening read", () => {
    const engineerCall = { memberId: 'engineer', conversationId: 'c1' };

    it('quotes what a no-filter read would show without counting it read, until markShown', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer', 'reviewer']);
      const old = written(
        await broker.write('run-a', 'manager', 'manager', {
          kind: 'decision',
          text: 'old plan',
        }),
      );
      written(
        await broker.write('run-a', 'manager', 'manager', {
          kind: 'decision',
          text: 'new plan',
          supersedes: old.seq,
        }),
      );
      written(
        await broker.write('run-a', 'reviewer', 'reviewer', {
          kind: 'pitfall',
          text: 'flaky spec',
        }),
      );
      written(
        await broker.write('run-a', 'engineer', 'engineer/c1', {
          kind: 'fact',
          text: 'my own note',
        }),
      );

      const opening = read(
        await broker.unreadForBrief(
          'run-a',
          'engineer',
          'engineer/c1',
          'go on',
        ),
      );
      expect(opening.notes.map((note) => note.text)).toEqual([
        'flaky spec',
        'new plan',
      ]);
      expect(opening.olderRemaining).toBe(0);
      expect(broker.unreadCount('run-a', engineerCall)).toBe(2);

      broker.markShown(
        'run-a',
        engineerCall,
        opening.notes.map((note) => note.seq),
      );
      expect(broker.unreadCount('run-a', engineerCall)).toBe(0);
      expect(
        read(await broker.read('run-a', 'engineer', 'engineer/c1', UNREAD))
          .notes,
      ).toEqual([]);
    });

    it('keeps the notes read when they are marked again after a new session id forgot them', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      written(
        await broker.write('run-a', 'manager', 'manager', {
          kind: 'fact',
          text: 'kept',
        }),
      );
      broker.sessionOpened('run-a', engineerCall, 's1');
      const seqs = read(
        await broker.unreadForBrief(
          'run-a',
          'engineer',
          'engineer/c1',
          'go on',
        ),
      ).notes.map((note) => note.seq);
      broker.markShown('run-a', engineerCall, seqs);

      broker.sessionOpened('run-a', engineerCall, 's2');
      expect(broker.unreadCount('run-a', engineerCall)).toBe(1);
      broker.markShown('run-a', engineerCall, seqs);
      expect(
        read(await broker.read('run-a', 'engineer', 'engineer/c1', UNREAD))
          .notes,
      ).toEqual([]);
    });

    it('quotes whole notes newest first within its budget and counts the rest, passing over a note larger than the budget', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      for (const letter of ['a', 'b', 'c', 'd']) {
        written(
          await broker.write('run-a', 'manager', 'manager', {
            kind: 'fact',
            text: letter.repeat(3_000),
          }),
        );
      }

      const opening = read(
        await broker.unreadForBrief(
          'run-a',
          'engineer',
          'engineer/c1',
          'go on',
        ),
      );
      expect(opening.notes.map((note) => note.text[0])).toEqual(['d', 'c']);
      expect(opening.olderRemaining).toBe(2);

      written(
        await broker.write('run-a', 'manager', 'manager', {
          kind: 'fact',
          text: 'e'.repeat(TEAM_NOTES_BRIEF_BUDGET_CHARS),
        }),
      );
      const tooLong = read(
        await broker.unreadForBrief(
          'run-a',
          'engineer',
          'engineer/c1',
          'go on',
        ),
      );
      expect(tooLong.notes.map((note) => note.text[0])).toEqual(['d', 'c']);
      expect(tooLong.olderRemaining).toBe(3);
    });

    const textsFor = async (
      broker: TeamNoteBroker,
      brief: string,
    ): Promise<{ texts: string[]; about: string[]; left: unknown }> => {
      const opening = await broker.unreadForBrief(
        'run-a',
        'engineer',
        'engineer/c1',
        brief,
      );
      if (opening.status !== 'read') {
        throw new Error('expected a read');
      }
      return {
        texts: opening.notes.map((note) => note.text),
        about: opening.taskSubjects,
        left: opening.taskRemaining,
      };
    };

    it('puts the notes about what the brief names first, then decisions and pitfalls, then the rest', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer', 'reviewer']);
      const notes: Parameters<TeamNoteBroker['write']>[3][] = [
        { kind: 'pointer', subject: '#971', text: 'shots of the panel' },
        { kind: 'fact', text: 'PR #971 needs the JVM to build' },
        { kind: 'decision', text: 'use gRPC' },
        { kind: 'pitfall', text: 'flaky spec' },
        { kind: 'pointer', subject: 'ticket:SHOP-4', text: 'the spec page' },
        { kind: 'fact', text: 'node 24' },
      ];
      for (const note of notes) {
        written(await broker.write('run-a', 'manager', 'manager', note));
      }

      const named = await textsFor(
        broker,
        'Review https://github.com/acme/web/pull/971 again',
      );
      expect(named.texts).toEqual([
        'PR #971 needs the JVM to build',
        'shots of the panel',
        'flaky spec',
        'use gRPC',
        'node 24',
        'the spec page',
      ]);
      expect(named.about).toEqual(['pr:acme/web#971']);
      expect((await textsFor(broker, 'Pick up SHOP-4')).texts[0]).toBe(
        'the spec page',
      );
      expect((await textsFor(broker, 'go on')).texts[0]).toBe('flaky spec');
      expect((await textsFor(broker, 'go on')).about).toEqual([]);
    });

    it('counts the notes about the task it had no room for, by subject', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      for (let i = 0; i < 4; i += 1) {
        written(
          await broker.write('run-a', 'manager', 'manager', {
            kind: 'fact',
            subject: 'pr:971',
            text: 'x'.repeat(3_000),
          }),
        );
      }
      expect((await textsFor(broker, 'fix #971')).left).toEqual([
        { subject: 'pr:acme/web#971', count: 2 },
      ]);
    });

    it('reads a stand or a file as the task when the brief says its name', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      for (const note of [
        { subject: 'stand:checkout-fix', text: 'port 47635' },
        { subject: 'stand:other-fix', text: 'port 47645' },
      ]) {
        written(
          await broker.write('run-a', 'manager', 'manager', {
            kind: 'pointer',
            ...note,
          }),
        );
      }
      const opening = await textsFor(broker, 'Open the checkout-fix stand');
      expect(opening.about).toEqual(['stand:checkout-fix']);
      expect(opening.texts[0]).toBe('port 47635');
    });
  });

  describe('a note with a subject', () => {
    const pointer = (
      broker: TeamNoteBroker,
      memberId: string,
      caller: string,
      subject: string,
      over: { supersedes?: number } = {},
    ) =>
      broker.write('run-a', memberId, caller, {
        kind: 'pointer',
        subject,
        text: `by ${caller}`,
        ...over,
      });
    const standing = async (broker: TeamNoteBroker): Promise<number[]> =>
      read(await broker.read('run-a', 'manager', 'manager', QUERY)).notes.map(
        (note) => note.seq,
      );

    it('takes the pointer the catalog shows, and a newer one about that subject replaces it alone', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const [subject] = TEAM_NOTE_SUBJECT_EXAMPLES.typed;
      const other = written(
        await pointer(broker, 'manager', 'manager', 'ticket:ABC-12'),
      );
      const fact = written(
        await broker.write('run-a', 'manager', 'manager', {
          kind: 'fact',
          text: 'a fact needs no subject',
        }),
      );
      const first = written(
        await pointer(broker, 'manager', 'manager', subject),
      );
      const second = await pointer(broker, 'manager', 'manager', subject);

      expect(second).toMatchObject({
        status: 'written',
        subject,
        replaced: first.seq,
      });
      expect(await standing(broker)).toEqual(
        [other.seq, fact.seq, written(second).seq].toReversed(),
      );
    });

    it('refuses a pointer that names none, and one whose number is in two repositories', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager']);
      const none = await broker.write('run-a', 'manager', 'manager', {
        kind: 'pointer',
        text: 'the page',
      });
      expect(none).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining('a pointer needs `subject`'),
      });
      expect(await pointer(broker, 'manager', 'manager', '#12')).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining('"pr:acme/web#12" or "pr:acme/api#12"'),
      });
      expect(items.rows.get('run-a')).toBeUndefined();
    });

    it('asks which repository a bare number means once the notes name it in two, and touches neither pointer', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const web = written(
        await pointer(broker, 'manager', 'manager', 'acme/web#101'),
      );
      const api = written(
        await pointer(broker, 'manager', 'manager', 'acme/api#101'),
      );
      expect(
        await pointer(broker, 'manager', 'manager', 'pr:101'),
      ).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining(
          '"pr:acme/web#101" or "pr:acme/api#101"',
        ),
      });
      expect(await standing(broker)).toEqual([api.seq, web.seq]);
    });

    it('gives a bare number the one repository the notes name it in, another agent’s included', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      await pointer(broker, 'engineer', 'engineer', 'acme/api#101');
      const bare = await pointer(broker, 'manager', 'manager', 'pr:101');
      expect(bare).toMatchObject({
        subject: 'pr:acme/api#101',
        replaced: null,
      });
      const other = await pointer(broker, 'manager', 'manager', 'acme/web#101');
      expect(other).toMatchObject({ replaced: null });
      expect(await standing(broker)).toHaveLength(3);
    });

    it('leaves a pointer written by bare number standing once the number is in two repositories', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const bare = written(
        await pointer(broker, 'manager', 'manager', 'pr:101'),
      );
      await pointer(broker, 'engineer', 'engineer', 'acme/web#101');
      const api = await pointer(broker, 'manager', 'manager', 'acme/api#101');
      expect(api).toMatchObject({ status: 'written', replaced: null });
      expect(await standing(broker)).toContain(bare.seq);
    });

    it("replaces the same member's earlier pointer about it, from any of its conversations, and says which", async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const first = written(
        await pointer(broker, 'engineer', 'engineer/c1', 'pr:971'),
      );
      const second = await pointer(
        broker,
        'engineer',
        'engineer/c2',
        'https://github.com/acme/web/pull/971',
      );
      expect(second).toMatchObject({
        status: 'written',
        subject: 'pr:acme/web#971',
        replaced: first.seq,
      });
      expect(await standing(broker)).toEqual([written(second).seq]);

      broker.forgetRun('run-a');
      expect(
        await pointer(broker, 'engineer', 'engineer/c1', '971'),
      ).toMatchObject({ replaced: written(second).seq });
    });

    it('leaves the pointers of other members and about other subjects standing', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer', 'reviewer']);
      const seqs = [
        await pointer(broker, 'engineer', 'engineer', 'pr:971'),
        await pointer(broker, 'reviewer', 'reviewer', 'pr:971'),
        await pointer(broker, 'engineer', 'engineer', 'acme/api#12'),
        await pointer(broker, 'engineer', 'engineer', 'acme/web#12'),
      ].map((outcome) => written(outcome).seq);
      expect(await standing(broker)).toEqual(seqs.toReversed());
    });

    it.each(['decision', 'fact', 'pitfall', 'contract'] as const)(
      'never replaces a %s, by a pointer or by a newer one of its kind',
      async (kind) => {
        const { broker, items } = setUp();
        register(broker, items, 'run-a', ['manager', 'engineer']);
        const note = { kind, subject: 'pr:971', text: 'kept' };
        const first = written(
          await broker.write('run-a', 'engineer', 'engineer', note),
        );
        const second = await broker.write(
          'run-a',
          'engineer',
          'engineer',
          note,
        );
        const third = await pointer(broker, 'engineer', 'engineer', 'pr:971');
        expect([second, third]).toMatchObject([
          { replaced: null },
          { replaced: null },
        ]);
        expect(await standing(broker)).toEqual([
          written(third).seq,
          written(second).seq,
          first.seq,
        ]);
      },
    );

    it('replaces both the note it names and the earlier pointer', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const fact = written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'fact',
          text: 'no page yet',
        }),
      );
      const old = written(
        await pointer(broker, 'engineer', 'engineer', 'pr:971'),
      );
      const newest = await pointer(broker, 'engineer', 'engineer', 'pr:971', {
        supersedes: fact.seq,
      });
      expect(newest).toMatchObject({ replaced: old.seq });
      expect(await standing(broker)).toEqual([written(newest).seq]);
      broker.forgetRun('run-a');
      await broker.prime('run-a');
      expect(
        broker.unreadCount('run-a', {
          memberId: 'manager',
          conversationId: null,
        }),
      ).toBe(1);
    });

    it('is read by subject, with a note of no subject that names the number', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const own = written(
        await pointer(broker, 'engineer', 'engineer', 'pr:971'),
      );
      const mention = written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'fact',
          text: 'CI of PR 971 is red',
        }),
      );
      written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'fact',
          text: 'CI of PR 972 is red, 971 lines',
        }),
      );
      const found = read(
        await broker.read('run-a', 'manager', 'manager', {
          ...QUERY,
          subject: 'pr:971',
        }),
      );
      expect(found.notes.map((note) => note.seq)).toEqual([
        mention.seq,
        own.seq,
      ]);
    });
  });

  describe('a pointer about a pull request that ended', () => {
    const ENDED = { state: 'merged', draft: false, checks: null } as const;
    const MANAGER = { memberId: 'manager', conversationId: null };

    async function withPointer(endedAt: string | null) {
      const standings = new PullRequestStandings();
      const { broker, items } = setUp({ standings });
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const pointer = written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'pointer',
          subject: 'pr:971',
          text: 'screenshots in /shots',
        }),
      );
      const decision = written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'decision',
          subject: 'pr:971',
          text: 'use gRPC',
        }),
      );
      const report = (): void =>
        standings.report([
          {
            pullRequest: RUN_PULL_REQUESTS[0]!,
            standing: { ...ENDED, endedAt },
          },
        ]);
      const standingSeqs = async (
        over: Partial<TeamNotesQuery> = {},
      ): Promise<number[]> =>
        read(
          await broker.read('run-a', 'manager', 'manager', {
            ...QUERY,
            ...over,
          }),
        ).notes.map((note) => note.seq);
      return { broker, standings, pointer, decision, report, standingSeqs };
    }

    it('leaves the default read, the opening notes and the unread figure; a decision about it stays', async () => {
      const { broker, pointer, decision, report, standingSeqs } =
        await withPointer('2026-12-16T10:00:00Z');
      expect(await standingSeqs({ unreadOnly: false, limit: 1 })).toEqual([
        decision.seq,
      ]);
      report();
      const brief = read(
        await broker.unreadForBrief('run-a', 'manager', 'manager:x', 'go'),
      );
      expect(brief.notes.map((note) => note.seq)).toEqual([decision.seq]);
      expect(await standingSeqs()).toEqual([decision.seq]);
      expect(broker.unreadCount('run-a', MANAGER)).toBe(0);
      expect(await standingSeqs({ includeSuperseded: true })).toEqual([
        decision.seq,
        pointer.seq,
      ]);
    });

    it('says how many a filtered read left out', async () => {
      const { broker, report } = await withPointer('2026-12-16T10:00:00Z');
      report();
      const about = read(
        await broker.read('run-a', 'manager', 'manager', {
          ...QUERY,
          subject: 'pr:971',
        }),
      );
      expect(about.hidden).toEqual({ replaced: 0, settled: 1 });
    });

    it.each([
      ['nobody could say where it stands', null, false],
      ['its end time is not known', null, true],
      ['it was written after the end', '1969-12-31T23:00:00Z', true],
    ])('stays while %s', async (_name, endedAt, reported) => {
      const { pointer, decision, report, standingSeqs } =
        await withPointer(endedAt);
      if (reported) {
        report();
      }
      expect(await standingSeqs()).toEqual([decision.seq, pointer.seq]);
    });
  });

  describe('the sheet of where things are', () => {
    const ENGINEER = { memberId: 'engineer', conversationId: null };

    async function noted() {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      written(
        await broker.write('run-a', 'manager', 'manager', {
          kind: 'pointer',
          subject: 'stand:checkout-fix',
          text: 'port 47625',
        }),
      );
      return {
        broker,
        sheet: () => broker.sheetFor('run-a', 'engineer', 'engineer', 'go on'),
      };
    }

    it('is handed out until a turn took it, and again once the context is compacted or replaced', async () => {
      const { broker, sheet } = await noted();
      expect(await sheet()).toContain('stand:checkout-fix');
      expect(await sheet()).toContain('port 47625');
      broker.markSheetShown('run-a', ENGINEER);
      expect(await sheet()).toBeNull();
      broker.contextReset('run-a', ENGINEER);
      expect(await sheet()).toContain('port 47625');

      broker.markSheetShown('run-a', ENGINEER);
      broker.sessionOpened('run-a', ENGINEER, 's1');
      expect(await sheet()).toBeNull();
      broker.sessionOpened('run-a', ENGINEER, 's2');
      expect(await sheet()).not.toBeNull();
    });

    it('answers a read with nothing unread', async () => {
      const { broker } = await noted();
      const first = read(
        await broker.read('run-a', 'engineer', 'engineer', UNREAD),
      );
      expect(first.sheet).toBeNull();
      const second = read(
        await broker.read('run-a', 'engineer', 'engineer', UNREAD),
      );
      expect(second.notes).toEqual([]);
      expect(second.sheet).toContain('port 47625');
    });

    it('is null for a run with no pointer', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['engineer']);
      expect(
        await broker.sheetFor('run-a', 'engineer', 'engineer', 'go'),
      ).toBeNull();
    });
  });

  describe('a word search', () => {
    async function searchable(deps: Parameters<typeof setUp>[0] = {}) {
      const { broker, items } = setUp(deps);
      register(broker, items, 'run-a', ['manager', 'engineer']);
      const seqs: number[] = [];
      for (const text of [
        'the stand boots with boot.mjs',
        'screenshots are in /shots',
        'never edit the generated client by hand',
      ]) {
        seqs.push(
          written(
            await broker.write('run-a', 'engineer', 'engineer', {
              kind: 'fact',
              text,
            }),
          ).seq,
        );
      }
      const search = async (query: string) =>
        read(
          await broker.read('run-a', 'manager', 'manager', { ...QUERY, query }),
        );
      return { seqs, search };
    }

    it('finds a note by its words and hands back no page cursor', async () => {
      const { seqs, search } = await searchable();
      const found = await search('boot stand');
      expect(found.notes.map((note) => note.seq)).toEqual([seqs[0]]);
      expect(found).toMatchObject({ matched: 'every-word', nextBefore: null });
    });

    it('finds a word on a page older than the first, within its own run and beside every filter', async () => {
      const { broker, items } = setUp();
      register(broker, items, 'run-a', ['manager', 'engineer']);
      register(broker, items, 'run-b', ['manager', 'engineer']);
      const old = written(
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'decision',
          text: 'the agentic-qa stand moves to opus',
        }),
      ).seq;
      for (let n = 1; n <= 55; n += 1) {
        await broker.write('run-a', 'engineer', 'engineer', {
          kind: 'fact',
          text: `filler note ${n}`,
        });
      }
      await broker.write('run-b', 'engineer', 'engineer', {
        kind: 'decision',
        text: 'the agentic-qa stand is another thread’s',
      });
      const find = async (extra: Partial<TeamNotesQuery> = {}) =>
        read(
          await broker.read('run-a', 'manager', 'manager', {
            ...QUERY,
            query: 'AGENTIC-QA',
            ...extra,
          }),
        );

      const firstPage = read(
        await broker.read('run-a', 'manager', 'manager', {
          ...QUERY,
          limit: 10,
        }),
      );
      expect(firstPage.notes.map((note) => note.seq)).not.toContain(old);

      expect((await find()).notes.map((note) => note.seq)).toEqual([old]);
      expect(
        (await find({ kinds: ['decision'] })).notes.map((note) => note.seq),
      ).toEqual([old]);
      expect(
        (await find({ author: 'Engineer' })).notes.map((note) => note.seq),
      ).toEqual([old]);
      expect(
        (await find({ since: old - 1, before: old + 1 })).notes.map(
          (note) => note.seq,
        ),
      ).toEqual([old]);
      for (const apart of [
        { kinds: ['pitfall' as const] },
        { author: 'manager' },
        { since: old },
        { before: old },
      ]) {
        expect((await find(apart)).notes).toEqual([]);
      }
    });

    it('adds the notes near it in meaning when search by meaning answers, and asks only about this run', async () => {
      const fake = new FakeEmbeddingIndex();
      const { seqs, search } = await searchable({
        embeddings: asEmbeddingIndex(fake),
      });
      expect(fake.enqueued).toContainEqual({
        source: 'team_notes',
        sourceIds: [`run-a/${seqs[0]}`],
      });
      fake.answerScores = () => [
        { sourceId: `run-a/${seqs[1]}`, similarity: 0.8 },
      ];
      const found = await search('pictures');
      expect(found.notes.map((note) => note.seq)).toEqual([seqs[1]]);
      expect(found.matched).toBe('meaning');
      expect(fake.scoreCalls.at(-1)?.sourceIds).toEqual(
        seqs.map((seq) => `run-a/${seq}`),
      );
    });
  });
});
