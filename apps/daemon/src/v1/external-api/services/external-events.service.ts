import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { filter, map, merge, mergeAll } from 'rxjs';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { itemToWire } from '../../agents/utils/item-wire';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import { ANSWERABILITY_KINDS } from '../../agents/utils/unanswerable';
import {
  type MachineState,
  readMachineState,
} from '../../machines/utils/machine-state';
import { WsPresenceService } from '../../notifications/services/ws-presence.service';
import type {
  ExternalEventBody,
  ExternalState,
  ExternalWaiting,
  NumberedEvent,
} from '../external-api.types';
import { externalEventOf, waitingOf } from '../utils/external-event';
import { externalStatusOf } from '../utils/external-status';

const ROWS_PER_READ = 200;

/** Under the 30 s of silence after which the gateway drops a connection. */
const KEEPALIVE_MS = 15_000;

/** How often a row that is being written is looked for, beside the word of its writer. */
const WRITING_POLL_MS = 250;

/** How long a reading waits for a row that is being written, before it says that there is more. */
const WRITING_WAIT_MS = 5_000;

/** One frame of a followed chat: its state, a numbered event, or a sign of life. */
export type FollowFrame =
  | { kind: 'state'; state: ExternalState }
  | { kind: 'event'; event: NumberedEvent }
  | { kind: 'alive' };

/** Reads a chat's rows as events, never past one a slower writer has yet to put down. */
@Injectable()
export class ExternalEventsService {
  constructor(
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly items: ItemDao,
    private readonly seqs: ItemSeqAllocator,
    private readonly approvals: ApprovalRegistry,
    private readonly bus: AgentEventBus,
    private readonly presence: WsPresenceService,
  ) {}

  async page(
    runId: string,
    after: number,
    limit: number,
  ): Promise<{ events: NumberedEvent[]; next: number | null }> {
    const cursor = { seq: after };
    const events: NumberedEvent[] = [];
    await this.written(runId);
    const whole = !this.seqs.isWriting(runId);
    for await (const event of this.eventsAfter(runId, cursor)) {
      if (events.length === limit) {
        return { events, next: events.at(-1)!.seq };
      }
      events.push(event);
    }
    return { events, next: whole ? null : cursor.seq };
  }

  /** Waits for the rows that have a number and are not down yet, though not for a writer that takes too long. */
  private async written(runId: string): Promise<void> {
    if (!this.seqs.isWriting(runId)) {
      return;
    }
    const changes = new Changes();
    const listening = this.bus
      .all()
      .pipe(filter((event) => event.runId === runId))
      .subscribe(() => changes.note());
    const until = Date.now() + WRITING_WAIT_MS;
    try {
      while (this.seqs.isWriting(runId) && Date.now() < until) {
        await changes.after(changes.count, WRITING_POLL_MS);
      }
    } finally {
      listening.unsubscribe();
    }
  }

  /** Null once the chat is gone. */
  async state(runId: string): Promise<ExternalState | null> {
    const run = await this.runs.getById(runId, this.em.fork());
    if (run === null) {
      return null;
    }
    const there = readMachineState(run.remoteState ?? null);
    const waiting =
      there === null
        ? this.openHere(runId)
        : await this.openThere(runId, there);
    return {
      status: externalStatusOf(
        run.status,
        there === null
          ? this.approvals.awaitingFor(runId) !== null
          : isAwaited(there),
      ),
      waiting,
    };
  }

  async waiting(runId: string): Promise<ExternalState['waiting']> {
    return (await this.state(runId))?.waiting ?? [];
  }

  /**
   * The cards of a chat another machine runs, off the copy's own rows, so they
   * never run ahead of the events read beside them.
   */
  private async openThere(
    runId: string,
    there: MachineState,
  ): Promise<ExternalState['waiting']> {
    if (!isAwaited(there)) {
      return [];
    }
    const rows = await this.items.rowsOfKinds(
      runId,
      ANSWERABILITY_KINDS,
      undefined,
      this.em.fork(),
    );
    const open = new Map<string, NumberedEvent>();
    for (const row of rows) {
      const id = asRecord(parseJsonColumn(row.payload))?.id;
      if (typeof id !== 'string') {
        continue;
      }
      const event = externalEventOf(itemToWire(row));
      if (row.kind === 'approval_request' && event !== null) {
        open.set(id, event);
      } else {
        open.delete(id);
      }
    }
    return [...open.values()].flatMap(({ seq: _, at: __, ...event }) =>
      isWaiting(event) ? [event] : [],
    );
  }

  private openHere(runId: string): ExternalState['waiting'] {
    return this.approvals.listByRun(runId).map((card) =>
      waitingOf(card.origin, {
        id: card.requestId,
        toolName: card.toolName,
        input: card.input,
      }),
    );
  }

  /**
   * The state first, then every event after `after`, then the state again once
   * none is left: a reader that waits for the turn to end takes a settled state
   * only from the second one on. A row still being written may belong to that
   * turn, so no state overtakes one. Open until `signal` aborts or the chat is gone.
   */
  async *follow(
    runId: string,
    after: number,
    signal: AbortSignal,
  ): AsyncGenerator<FollowFrame> {
    const cursor = { seq: after };
    const changes = new Changes();
    const listening = merge(
      this.bus.all({ copies: true }),
      this.bus.allStatuses({ copies: true }),
      this.bus.allChanged({ copies: true }).pipe(mergeAll()),
      this.bus.allDeleted().pipe(map((deleted) => ({ runId: deleted }))),
    )
      .pipe(
        filter(
          (event) => ('runId' in event ? event.runId : event.id) === runId,
        ),
      )
      .subscribe(() => changes.note());
    const abort = (): void => changes.note();
    signal.addEventListener('abort', abort);
    const presenceId = `api:${randomUUID()}`;
    this.presence.opened(presenceId);
    try {
      let told = await this.state(runId);
      if (told === null) {
        return;
      }
      yield { kind: 'state', state: told };
      let caughtUp = false;
      let polls = 0;
      while (!signal.aborted) {
        const seen = changes.count;
        const state = await this.state(runId);
        if (state === null) {
          return;
        }
        for await (const event of this.eventsAfter(runId, cursor)) {
          yield { kind: 'event', event };
          if (signal.aborted) {
            return;
          }
        }
        if (changes.count !== seen) {
          continue;
        }
        if (this.seqs.isWriting(runId)) {
          // A write that failed tells nobody, so it is asked for as well.
          await changes.after(seen, WRITING_POLL_MS);
          polls += 1;
          if (polls % (KEEPALIVE_MS / WRITING_POLL_MS) === 0) {
            yield { kind: 'alive' };
          }
          continue;
        }
        if (!caughtUp || JSON.stringify(state) !== JSON.stringify(told)) {
          caughtUp = true;
          told = state;
          yield { kind: 'state', state };
        }
        if (!(await changes.after(seen, KEEPALIVE_MS))) {
          yield { kind: 'alive' };
        }
      }
    } finally {
      listening.unsubscribe();
      signal.removeEventListener('abort', abort);
      this.presence.closed(presenceId);
    }
  }

  /** Moves `cursor` past every row it has read, one that is no event included. */
  private async *eventsAfter(
    runId: string,
    cursor: { seq: number },
  ): AsyncGenerator<NumberedEvent> {
    for (;;) {
      const em = this.em.fork();
      const through = this.seqs.writtenThrough(
        runId,
        await this.items.maxSeq(runId, em),
      );
      if (cursor.seq >= through) {
        return;
      }
      const rows = await this.items.getByRun(runId, cursor.seq, em, {
        limit: ROWS_PER_READ,
        beforeSeq: through + 1,
        take: 'oldest',
      });
      for (const row of rows) {
        cursor.seq = row.seq;
        const event = externalEventOf(itemToWire(row));
        if (event !== null) {
          yield event;
        }
      }
      if (rows.length < ROWS_PER_READ) {
        cursor.seq = through;
      }
    }
  }
}

function isAwaited({ wire }: MachineState): boolean {
  return (wire.awaiting ?? null) !== null;
}

function isWaiting(event: ExternalEventBody): event is ExternalWaiting {
  return (
    event.event === 'question' ||
    event.event === 'approval' ||
    event.event === 'waiting_in_geniro'
  );
}

/** Counts what happened to a chat, so nothing that came while its rows were read is slept through. */
class Changes {
  count = 0;
  private wake: (() => void) | null = null;

  note(): void {
    this.count += 1;
    this.wake?.();
  }

  /** True once something came after `seen`; false when `ms` passed in silence. */
  async after(seen: number, ms: number): Promise<boolean> {
    if (this.count === seen) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
    return this.count !== seen;
  }
}
