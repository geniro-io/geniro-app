import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { WsPresenceService } from '../../notifications/services/ws-presence.service';
import type { Item } from '../../runs/entity/item.entity';
import {
  ExternalEventsService,
  type FollowFrame,
} from './external-events.service';

const RUN = '7b1ab30a-6f0c-4a8e-9f61-3f2f7ec5a001';
const em = { fork: () => ({}) } as never;

let rows: Item[];
let status: string;
let remoteState: string | null;
let seqs: ItemSeqAllocator;
let bus: AgentEventBus;
let presence: WsPresenceService;
let events: ExternalEventsService;

const items = {
  maxSeq: () => Promise.resolve(Math.max(-1, ...rows.map(({ seq }) => seq))),
  rowsOfKinds: (_run: string, kinds: readonly string[]) =>
    Promise.resolve(rows.filter(({ kind }) => kinds.includes(kind))),
  getByRun: (
    _run: string,
    after: number,
    _em: unknown,
    { limit, beforeSeq }: { limit: number; beforeSeq: number },
  ) =>
    Promise.resolve(
      rows
        .filter(({ seq }) => seq > after && seq < beforeSeq)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit),
    ),
} as unknown as ItemDao;

/** A row put down, as the one insert seam does it: written, then no longer awaited, then told. */
function put(seq: number, text: string): void {
  rows.push({
    id: String(seq),
    runId: RUN,
    memberId: null,
    seq,
    kind: 'message',
    role: 'assistant',
    payload: JSON.stringify({ text }),
    createdAt: new Date(0),
    inCall: '',
  } as Item);
  seqs.settle(RUN, seq);
  bus.publishRunStatus({ runId: RUN, status: null });
}

const textsOf = (frames: FollowFrame[]): unknown[] =>
  frames.map((frame) =>
    frame.kind === 'event'
      ? (frame.event.data as { text: string }).text
      : frame.kind,
  );

beforeEach(() => {
  rows = [];
  status = 'running';
  remoteState = null;
  seqs = new ItemSeqAllocator(em, items);
  bus = new AgentEventBus();
  presence = new WsPresenceService();
  events = new ExternalEventsService(
    em,
    {
      getById: () => Promise.resolve({ status, remoteState }),
    } as unknown as RunDao,
    items,
    seqs,
    new ApprovalRegistry(),
    bus,
    presence,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('what a chat of another machine waits for', () => {
  it('lists no card that can no longer be answered beside the one asked again', async () => {
    remoteState = JSON.stringify({
      machine: { id: 'dev', name: 'Dev server', geniroId: 'g' },
      wire: { awaiting: 'approval' },
      heardAt: new Date(0).toISOString(),
    });
    const card = (seq: number, kind: string, id: string): Item =>
      ({
        id: String(seq),
        runId: RUN,
        seq,
        kind,
        payload: JSON.stringify({
          id,
          toolName: 'Bash',
          input: { command: 'make' },
          cardOrigin: 'cli_command',
        }),
        createdAt: new Date(0),
      }) as Item;
    rows = [
      card(0, 'approval_request', 'given-up'),
      card(1, 'unanswerable', 'given-up'),
      card(2, 'approval_request', 'asked-again'),
    ];

    expect(await events.waiting(RUN)).toMatchObject([
      { event: 'approval', data: { id: 'asked-again' } },
    ]);
  });
});

describe('following a chat', () => {
  it('never hands out a number while a lower one is still being written, so a reader that goes on from it misses nothing', async () => {
    const [slow, quick] = [await seqs.reserve(RUN), await seqs.reserve(RUN)];
    const hangUp = new AbortController();
    const frames: FollowFrame[] = [];
    const reading = (async () => {
      for await (const frame of events.follow(RUN, -1, hangUp.signal)) {
        frames.push(frame);
        if (frame.kind === 'event' && frame.event.seq === quick) {
          hangUp.abort();
        }
      }
    })();

    put(quick, 'later row, written first');
    expect((await events.page(RUN, -1, 50)).events).toEqual([]);
    put(slow, 'earlier row, written last');
    await reading;

    expect(textsOf(frames.filter(({ kind }) => kind === 'event'))).toEqual([
      'earlier row, written last',
      'later row, written first',
    ]);
  });

  it('shows life every 15 seconds of silence, and keeps the daemon from leaving as idle while it is read', async () => {
    vi.useFakeTimers();
    const hangUp = new AbortController();
    const frames = events.follow(RUN, -1, hangUp.signal);
    expect((await frames.next()).value).toMatchObject({ kind: 'state' });
    expect((await frames.next()).value).toMatchObject({ kind: 'state' });
    expect(presence.connected).toBe(1);

    const next = frames.next();
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await next).value).toEqual({ kind: 'alive' });

    const last = frames.next();
    hangUp.abort();
    expect((await last).done).toBe(true);
    expect(presence.connected).toBe(0);
  });

  it('never says a turn ended while a row of it is still being written, whichever was written first', async () => {
    const [slow, quick] = [await seqs.reserve(RUN), await seqs.reserve(RUN)];
    status = 'completed';
    put(quick, 'the end');
    const hangUp = new AbortController();
    const told: unknown[] = [];
    const reading = (async () => {
      for await (const frame of events.follow(RUN, -1, hangUp.signal)) {
        told.push(frame.kind === 'event' ? textsOf([frame])[0] : frame.kind);
        if (told.length === 4) {
          hangUp.abort();
        }
      }
    })();
    const page = events.page(RUN, -1, 50);

    await vi.waitFor(() => expect(told).toEqual(['state']));
    put(slow, 'the answer');
    await reading;

    expect(told).toEqual(['state', 'the answer', 'the end', 'state']);
    expect(await page).toMatchObject({
      events: [{ data: { text: 'the answer' } }, { data: { text: 'the end' } }],
      next: null,
    });
  });

  it('says there is more when a row takes too long, so nobody takes the reading for the whole', async () => {
    vi.useFakeTimers();
    const [quick] = [await seqs.reserve(RUN), await seqs.reserve(RUN)];
    put(quick, 'the answer');

    const page = events.page(RUN, -1, 50);
    await vi.advanceTimersByTimeAsync(5_000);

    expect(await page).toMatchObject({
      events: [{ data: { text: 'the answer' } }],
      next: quick,
    });
  });

  it('says a turn ended only after everything said in it', async () => {
    const hangUp = new AbortController();
    const frames = events.follow(RUN, -1, hangUp.signal);
    await frames.next();
    await frames.next();
    const seq = await seqs.reserve(RUN);
    const next = frames.next();
    status = 'completed';
    put(seq, 'the answer');

    expect(textsOf([(await next).value as FollowFrame])).toEqual([
      'the answer',
    ]);
    expect((await frames.next()).value).toEqual({
      kind: 'state',
      state: { status: 'completed', waiting: [] },
    });
    hangUp.abort();
    await frames.next();
  });
});
