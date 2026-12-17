import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it } from 'vitest';

import { teamNoteBrokerOver } from '../__tests__/team-note-broker';
import type {
  ItemWire,
  TeamNoteWriteInput,
  TeamNoteWriteOutcome,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { TeamNoteBroker } from './team-note.broker';
import { type TeamNoteSink, type TeamNoteWriter } from './team-note.broker';

/** An in-memory `items` table for `team_note` rows, payloads kept as JSON text. */
class FakeItems {
  readonly rows = new Map<string, { seq: number; payload: string }[]>();
  private nextSeq = 1;

  async persist(runId: string, payload: unknown): Promise<ItemWire> {
    const seq = this.nextSeq++;
    const list = this.rows.get(runId) ?? [];
    list.push({ seq, payload: JSON.stringify(payload) });
    this.rows.set(runId, list);
    return { seq } as ItemWire;
  }

  payloadsOf(runId: string): Record<string, unknown>[] {
    return (this.rows.get(runId) ?? []).map(
      (row) => JSON.parse(row.payload) as Record<string, unknown>,
    );
  }

  dao(): ItemDao {
    return {
      teamNoteRows: (runId: string) =>
        Promise.resolve(
          [...(this.rows.get(runId) ?? [])].map((row) => ({
            seq: row.seq,
            payload: row.payload,
            createdAt: new Date(row.seq * 1000),
          })),
        ),
      teamNoteCount: (runId: string) =>
        Promise.resolve((this.rows.get(runId) ?? []).length),
    } as unknown as ItemDao;
  }
}

const NAMES: Record<string, string> = { engineer: 'Backend Engineer' };

function writerOf(caller: string): TeamNoteWriter {
  const [memberId, conversationId] = caller.split('/');
  return {
    memberId: memberId!,
    conversationId: conversationId ?? null,
    callId: conversationId === undefined ? null : `call-${conversationId}`,
  };
}

function sinkFor(items: FakeItems, runId: string): TeamNoteSink {
  return {
    persistItem: (_nodeId, _kind, _role, payload) =>
      items.persist(runId, payload),
    writer: writerOf,
    agentName: (memberId) => NAMES[memberId] ?? memberId,
    pullRequests: () => Promise.resolve([]),
  };
}

function setUp(): { broker: TeamNoteBroker; items: FakeItems } {
  const items = new FakeItems();
  const em = { fork: () => em } as unknown as EntityManager;
  return { broker: teamNoteBrokerOver(em, items.dao()), items };
}

function written(outcome: TeamNoteWriteOutcome | { status: string }): void {
  if (outcome.status !== 'written') {
    throw new Error(`expected a write, got ${JSON.stringify(outcome)}`);
  }
}

const NOTE: TeamNoteWriteInput = {
  kind: 'contract',
  text: 'POST /orders returns { id, status }',
};

describe('TeamNoteBroker stamps the team_note row a script call writes', () => {
  it('writes the origin it is given on the top level of the note row', async () => {
    const { broker, items } = setUp();
    broker.register('run-a', 'engineer', sinkFor(items, 'run-a'));

    written(
      await broker.write('run-a', 'engineer', 'engineer/c1', NOTE, {
        scriptCallId: 'toolu_execute_1#4',
      }),
    );

    const [row] = items.payloadsOf('run-a');
    expect(row).toMatchObject({
      kind: 'contract',
      scriptCallId: 'toolu_execute_1#4',
    });
  });

  it('writes a note made outside any script with no scriptCallId', async () => {
    const { broker, items } = setUp();
    broker.register('run-a', 'engineer', sinkFor(items, 'run-a'));

    written(await broker.write('run-a', 'engineer', 'engineer/c1', NOTE));

    const [row] = items.payloadsOf('run-a');
    expect(row).toMatchObject({ kind: 'contract', callId: 'call-c1' });
    expect(row).not.toHaveProperty('scriptCallId');
  });
});
