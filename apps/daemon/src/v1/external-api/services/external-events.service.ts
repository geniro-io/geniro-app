import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { filter, map, merge } from 'rxjs';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { itemToWire } from '../../agents/utils/item-wire';
import { WsPresenceService } from '../../notifications/services/ws-presence.service';
import type { ExternalState, NumberedEvent } from '../external-api.types';
import { externalEventOf, waitingOf } from '../utils/external-event';
import { externalStatusOf } from '../utils/external-status';

const ROWS_PER_READ = 200;

/** Under the 30 s of silence after which the gateway drops a connection. */
const KEEPALIVE_MS = 15_000;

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
    const events: NumberedEvent[] = [];
    for await (const event of this.eventsAfter(runId, { seq: after })) {
      if (events.length === limit) {
        return { events, next: events.at(-1)!.seq };
      }
      events.push(event);
    }
    return { events, next: null };
  }

  /** Null once the chat is gone. */
  async state(runId: string): Promise<ExternalState | null> {
    const run = await this.runs.getById(runId, this.em.fork());
    return run === null
      ? null
      : {
          status: externalStatusOf(
            run.status,
            this.approvals.awaitingFor(runId) !== null,
          ),
          waiting: this.waiting(runId),
        };
  }

  waiting(runId: string): ExternalState['waiting'] {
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
   * only from the second one on. Open until `signal` aborts or the chat is gone.
   */
  async *follow(
    runId: string,
    after: number,
    signal: AbortSignal,
  ): AsyncGenerator<FollowFrame> {
    const cursor = { seq: after };
    const changes = new Changes();
    const listening = merge(
      this.bus.all(),
      this.bus.allStatuses(),
      this.bus.allDeleted().pipe(map((deleted) => ({ runId: deleted }))),
    )
      .pipe(filter((event) => event.runId === runId))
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
