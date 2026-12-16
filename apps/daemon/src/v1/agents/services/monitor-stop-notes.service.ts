import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { MonitorStopNote } from '../../runs/entity/monitor-stop-note.entity';
import type { MonitorOwner, OwedMonitorStop } from '../chat.types';
import { MonitorStopNoteDao } from '../dao/monitor-stop-note.dao';
import { RunDao } from '../dao/run.dao';
import { parseJsonColumn } from '../utils/json-util';
import {
  mergeMonitorMessages,
  type MonitorMessage,
  monitorRowEntry,
  stoppedByUserNote,
} from '../utils/monitor-text';
import {
  AgentSessionRegistry,
  type OwedNoteSource,
} from './agent-session.registry';
import { HostWakeBus, hostWakeSessionKey } from './host-wake.bus';
import { type MonitorRowOwner, MonitorRowWriter } from './monitor-row.writer';

/** The turn the user's "Tell the agent now" opens; the note beside it names what was stopped. */
const TELL_NOW_PROMPT =
  '[geniro] The user asked geniro to tell you now about a monitor they stopped. What was stopped, and what it printed that you have not read, is in the note with this message.';

interface OwedStop {
  row: MonitorStopNote;
  message: MonitorMessage;
  telling: boolean;
  /** Every write of {@link row} so far, so its delete never overtakes one. */
  written: Promise<void>;
}

/**
 * The monitors the user stopped whose agents were not woken for it: a chat's,
 * and a member's own conversation's. The stop is on disk before the Stop
 * answers, so a restart right after it neither loses it nor reads the monitor
 * as cut off; the conversation's next turn carries it, whoever starts that
 * turn, and {@link tell} starts one at the user's press.
 */
@Injectable()
export class MonitorStopNotes implements OnModuleInit, OwedNoteSource {
  private readonly logger = new Logger(MonitorStopNotes.name);
  private readonly owed = new Map<string, OwedStop[]>();
  /** Every monitor stopped this way in this launch, told or not. */
  private readonly stopped = new Map<string, MonitorStopNote>();
  private readonly listeners = new Set<(runId: string) => void>();

  constructor(
    private readonly em: EntityManager,
    private readonly notes: MonitorStopNoteDao,
    private readonly runDao: RunDao,
    private readonly rows: MonitorRowWriter,
    private readonly sessions: AgentSessionRegistry,
    private readonly wakes: HostWakeBus,
  ) {}

  onModuleInit(): void {
    this.sessions.carryNotesOf(this);
  }

  /** Read back what an earlier launch left owed, before anything starts a turn. */
  async restore(): Promise<void> {
    for (const row of await this.notes.listAll(this.em.fork())) {
      const message = parseJsonColumn(row.message) as MonitorMessage | null;
      if (message === null) {
        continue;
      }
      this.keep({
        row,
        message,
        telling: false,
        written: Promise.resolve(),
      });
    }
  }

  /** Told with the run whenever what it is owed changes. */
  onChanged(listener: (runId: string) => void): void {
    this.listeners.add(listener);
  }

  /** The user stopped this monitor: `message` is its last one, undelivered output included. */
  async record(owner: MonitorOwner, message: MonitorMessage): Promise<void> {
    const row = new MonitorStopNote();
    row.runId = owner.runId;
    row.monitorId = message.id;
    row.memberId = owner.memberId;
    row.caller = owner.caller;
    row.target = owner.target;
    row.sessionKey = hostWakeSessionKey(owner);
    const stop = this.owe(row, message);
    // Before the end row: a stop with no row is closed at the next boot
    // (`MonitorOutcomeSweep`), one with no note would never be told.
    await stop.written;
    await this.rows.write(rowOwnerOf(row), monitorRowEntry(message, 'end'));
  }

  /**
   * Output of a monitor the user has stopped since, handed back by a delivery
   * that could not start its turn: told with the stop rather than as a wake.
   * False for any other monitor.
   */
  takeBack(runId: string, message: MonitorMessage): boolean {
    const stopped = this.stopped.get(stopKey(runId, message.id));
    if (stopped === undefined) {
      return false;
    }
    const owed = this.find(runId, message.id);
    if (owed === undefined) {
      const row = new MonitorStopNote();
      Object.assign(row, {
        runId,
        monitorId: message.id,
        memberId: stopped.memberId,
        caller: stopped.caller,
        target: stopped.target,
        sessionKey: stopped.sessionKey,
      });
      this.owe(row, { ...message, end: { kind: 'stopped', by: 'user' } });
    } else {
      owed.message = mergeMonitorMessages(message, owed.message);
      this.write(owed);
    }
    void this.rows.write(
      rowOwnerOf(stopped),
      monitorRowEntry(message, 'batch'),
    );
    return true;
  }

  /** What the run's agents have not been told, oldest first. */
  list(runId: string): OwedMonitorStop[] {
    return (this.owed.get(runId) ?? []).map(({ row, telling }) => ({
      id: row.monitorId,
      memberId: row.target === 'chat' ? null : row.memberId,
      telling,
    }));
  }

  count(runId: string): number {
    return this.owed.get(runId)?.length ?? 0;
  }

  /** The owed stop's last message, or null when the monitor has none. */
  messageOf(runId: string, monitorId: string): MonitorMessage | null {
    return this.find(runId, monitorId)?.message ?? null;
  }

  /**
   * Start a turn that carries the stop, once the agent is free. Every stop the
   * same conversation is owed goes with it. False when it was already told.
   */
  async tell(runId: string, monitorId: string): Promise<boolean> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `no run: ${runId}`);
    }
    const asked = this.find(runId, monitorId);
    if (asked === undefined) {
      return false;
    }
    const { sessionKey, memberId, caller } = asked.row;
    const mine = (): OwedStop[] =>
      (this.owed.get(runId) ?? []).filter(
        (stop) => stop.row.sessionKey === sessionKey,
      );
    this.setTelling(runId, mine(), true);
    this.wakes.publish({
      key: `monitor-stop:${sessionKey}`,
      owner: {
        runId,
        memberId,
        conversationId: null,
        caller,
        // A chat made a team since leads it under the same member id.
        target: run.teamId === null ? 'chat' : 'team',
      },
      prompt: TELL_NOW_PROMPT,
      note: null,
      row: {
        severity: 'info',
        message: `You asked to tell the agent that you stopped ${mine()
          .map(({ message }) => `“${message.description}”`)
          .join(', ')}.`,
        woke: true,
      },
      reopens: true,
      withdrawn: () => !mine().some((stop) => stop.telling),
      onDelivered: () => undefined,
      onDropped: () => this.setTelling(runId, mine(), false),
    });
    return true;
  }

  promptsFor(key: string): string[] {
    return this.owedTo(key).map(({ message }) => stoppedByUserNote(message));
  }

  carried(key: string): void {
    const told = new Set(this.owedTo(key));
    if (told.size === 0) {
      return;
    }
    const [{ row }] = [...told] as [OwedStop];
    const left = (this.owed.get(row.runId) ?? []).filter(
      (stop) => !told.has(stop),
    );
    if (left.length === 0) {
      this.owed.delete(row.runId);
    } else {
      this.owed.set(row.runId, left);
    }
    for (const stop of told) {
      void stop.written.then(() => this.drop(stop.row));
    }
    this.changed(row.runId);
  }

  /** The run is being deleted: its notes go with it. */
  async forgetRun(runId: string, em: EntityManager): Promise<void> {
    const owed = this.owed.get(runId) ?? [];
    this.owed.delete(runId);
    for (const key of [...this.stopped.keys()]) {
      if (key.startsWith(stopKey(runId, ''))) {
        this.stopped.delete(key);
      }
    }
    await Promise.all(owed.map(({ written }) => written));
    await this.notes.hardDeleteIncludingSoftDeleted({ runId }, em);
  }

  private owe(row: MonitorStopNote, message: MonitorMessage): OwedStop {
    const stop: OwedStop = {
      row,
      message,
      telling: false,
      written: Promise.resolve(),
    };
    this.keep(stop);
    this.write(stop);
    this.changed(row.runId);
    return stop;
  }

  private keep(stop: OwedStop): void {
    const { runId, monitorId } = stop.row;
    this.owed.set(runId, [...(this.owed.get(runId) ?? []), stop]);
    this.stopped.set(stopKey(runId, monitorId), stop.row);
  }

  private find(runId: string, monitorId: string): OwedStop | undefined {
    return this.owed.get(runId)?.find(({ row }) => row.monitorId === monitorId);
  }

  private owedTo(key: string): OwedStop[] {
    return [...this.owed.values()]
      .flat()
      .filter(({ row }) => row.sessionKey === key);
  }

  private setTelling(
    runId: string,
    stops: readonly OwedStop[],
    telling: boolean,
  ): void {
    const moved = stops.filter((stop) => stop.telling !== telling);
    for (const stop of moved) {
      stop.telling = telling;
    }
    if (moved.length > 0) {
      this.changed(runId);
    }
  }

  private write(stop: OwedStop): void {
    stop.row.message = JSON.stringify(stop.message);
    const row = Object.assign(new MonitorStopNote(), stop.row);
    stop.written = stop.written
      .then(() => this.notes.save(row, this.em.fork()))
      .catch((err: unknown) => this.failed('kept', stop.row, err));
  }

  private async drop(row: MonitorStopNote): Promise<void> {
    try {
      await this.notes.hardDeleteIncludingSoftDeleted(
        { id: row.id },
        this.em.fork(),
      );
    } catch (err) {
      this.failed('removed', row, err);
    }
  }

  private failed(what: string, row: MonitorStopNote, err: unknown): void {
    this.logger.error(
      `run ${row.runId}: the note that the user stopped monitor ${row.monitorId} could not be ${what}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  private changed(runId: string): void {
    for (const listener of this.listeners) {
      listener(runId);
    }
  }
}

function stopKey(runId: string, monitorId: string): string {
  return `${runId}\u0000${monitorId}`;
}

/** Where the monitor's rows are filed: a chat's own carry no member. */
function rowOwnerOf(row: MonitorStopNote): MonitorRowOwner {
  return {
    runId: row.runId,
    memberId: row.target === 'chat' ? null : row.memberId,
    callId: null,
    conversationId: null,
  };
}
