import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { RunLiveWork } from '../../agents/services/run-live-work.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { machineIdOf } from '../../machines/utils/machine-location';
import {
  liveOnItsMachine,
  readMachineState,
} from '../../machines/utils/machine-state';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { ScheduleFireDao } from '../dao/schedule-fire.dao';
import {
  SCHEDULE_KEPT_CHATS,
  type ScheduleBusy,
  type ScheduleWire,
} from '../schedules.types';
import { ScheduleEventBus } from './schedule-events.bus';

type ChatHold = Exclude<ScheduleBusy, 'starting'>;

type BusyWire = Pick<ScheduleWire, 'busy' | 'busyRun'>;

type HoldFacts = Pick<
  Run,
  'id' | 'status' | 'pendingQuestion' | 'location' | 'remoteState'
>;

/**
 * What a schedule asks of the chats it opened: whether the last one is still
 * at work, and which old ones to put away.
 */
@Injectable()
export class ScheduleRunsService implements OnModuleInit {
  private readonly logger = new Logger(ScheduleRunsService.name);
  /** Schedules whose claimed fire is being turned into a chat right now. */
  private readonly starting = new Set<string>();
  /** Every `busy` a reader was given of a schedule, and the chat it came from. */
  private readonly told = new Map<
    string,
    { runId: string; answers: Set<ScheduleBusy | null> }
  >();
  private readonly rechecks = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly fireDao: ScheduleFireDao,
    private readonly approvals: ApprovalRegistry,
    private readonly liveWork: RunLiveWork,
    private readonly chats: ChatService,
    private readonly bus: AgentEventBus,
    private readonly events: ScheduleEventBus,
    private readonly machineActs: MachineActs,
    private readonly links: MachineLinks,
  ) {}

  onModuleInit(): void {
    this.machineActs.answers('archiveIdle', async (runId) => ({
      archived: await this.chats.archiveIdle(runId, (run) => this.isBusy(run)),
    }));
    this.liveWork.changes().subscribe((runId) => this.recheck(runId));
    this.bus.allDeleted().subscribe((runId) => this.recheck(runId));
    this.bus.allChanged({ copies: true }).subscribe((runs) => {
      for (const run of runs) {
        this.recheck(run.id);
      }
    });
  }

  /** Whether a run is still working or waiting on the user. */
  isBusy(run: HoldFacts): boolean {
    return this.holdOf(run) !== null;
  }

  /** Whether a fire of the schedule is being turned into a chat right now. */
  isStarting(scheduleId: string): boolean {
    return this.starting.has(scheduleId);
  }

  /** Whether a start of the schedule is on its way, or the chat it opened last is still at work. */
  async previousRunBusy(
    scheduleId: string,
    em: EntityManager = this.em.fork(),
  ): Promise<boolean> {
    return (
      this.isStarting(scheduleId) ||
      (await this.fireDao.askedOf(scheduleId, em)) !== null ||
      (await this.previousRun(scheduleId, em)).hold !== null
    );
  }

  /**
   * What holds the schedule's next run back, as a client draws it. A reader is
   * told (`schedules_changed`) once the answer it was given stops being true.
   */
  async busyOf(scheduleId: string): Promise<BusyWire> {
    const { runId, busy, busyRun } = await this.readBusy(scheduleId);
    const entry = this.told.get(scheduleId);
    if (runId === null) {
      this.told.delete(scheduleId);
    } else if (entry?.runId === runId) {
      entry.answers.add(busy);
    } else {
      this.told.set(scheduleId, { runId, answers: new Set([busy]) });
    }
    return { busy, busyRun };
  }

  /** Run the start of a schedule's claimed fire, busy from its first write to its last. */
  async whileStarting<T>(
    scheduleId: string,
    start: () => Promise<T>,
  ): Promise<T> {
    this.starting.add(scheduleId);
    try {
      return await start();
    } finally {
      this.starting.delete(scheduleId);
    }
  }

  /**
   * The one rule behind a skipped fire, a refused Run now and `Schedule.busy`.
   * `RunStatus` has no waiting value, so waiting is asked of the row and the
   * registry.
   */
  private holdOf(run: HoldFacts): ChatHold | null {
    const there = this.onItsServer(run);
    if (
      run.pendingQuestion !== null ||
      (machineIdOf(run.location) === null &&
        this.approvals.listByRun(run.id).length > 0) ||
      there === 'waiting'
    ) {
      return 'waiting';
    }
    return !isTerminalRunStatus(run.status) ||
      this.liveWork.heldBy(run.id) !== null ||
      there === 'working'
      ? 'working'
      : null;
  }

  /** What holds the chat where it runs, as its server last said; a server gone or silent holds nothing. */
  private onItsServer(run: HoldFacts): ChatHold | null {
    const machineId = machineIdOf(run.location);
    return machineId === null || this.links.open(machineId) === null
      ? null
      : liveOnItsMachine(readMachineState(run.remoteState));
  }

  /** Whether only the copy is left of the chat, with no server to ask about it. */
  private isGoneThere(run: HoldFacts): boolean {
    const machineId = machineIdOf(run.location);
    return (
      machineId !== null &&
      (this.links.isRemoved(machineId) ||
        readMachineState(run.remoteState)?.gone === true)
    );
  }

  private async previousRun(
    scheduleId: string,
    em: EntityManager,
  ): Promise<{ last: BusyWire['busyRun']; hold: ChatHold | null }> {
    const fire = await this.fireDao.latestWithRun(scheduleId, em);
    if (fire === null || fire.runId === null) {
      return { last: null, hold: null };
    }
    const run = await this.runDao.holdFactsOf(fire.runId, em);
    return {
      last: { runId: fire.runId, at: fire.dueAt.toISOString() },
      hold: run === null || run.archivedAt !== null ? null : this.holdOf(run),
    };
  }

  private async readBusy(
    scheduleId: string,
  ): Promise<BusyWire & { runId: string | null }> {
    const em = this.em.fork();
    const { last, hold } = await this.previousRun(scheduleId, em);
    const starting =
      this.starting.has(scheduleId) ||
      (await this.fireDao.claimedOf(scheduleId, em)) !== null ||
      (await this.fireDao.askedOf(scheduleId, em)) !== null;
    return {
      runId: last?.runId ?? null,
      busy: starting ? 'starting' : hold,
      busyRun: starting || hold === null ? null : last,
    };
  }

  private recheck(runId: string): void {
    for (const [scheduleId, entry] of this.told) {
      if (entry.runId !== runId || this.rechecks.has(scheduleId)) {
        continue;
      }
      this.rechecks.add(scheduleId);
      // Past the writes an announce stands for: a card's column is cleared after its row.
      setImmediate(() => {
        this.rechecks.delete(scheduleId);
        void this.announceChange(scheduleId).catch((error: unknown) => {
          this.logger.warn(
            `could not tell whether schedule ${scheduleId} is still busy: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      });
    }
  }

  private async announceChange(scheduleId: string): Promise<void> {
    const entry = this.told.get(scheduleId);
    if (entry === undefined) {
      return;
    }
    const { busy } = await this.readBusy(scheduleId);
    if ([...entry.answers].some((told) => told !== busy)) {
      entry.answers = new Set([busy]);
      this.events.publish({ scheduleId, reason: 'busy' });
    }
  }

  /**
   * Archive a schedule's chats past the newest few — only ones that are
   * settled, idle, already seen and not pinned, since archiving stops a
   * running run and hides one the user has not read or keeps at hand.
   */
  async archiveBeyondKept(scheduleId: string): Promise<void> {
    const fires = await this.fireDao.listWithRuns(scheduleId);
    const em = this.em.fork();
    for (const fire of fires.slice(SCHEDULE_KEPT_CHATS)) {
      const run =
        fire.runId === null ? null : await this.runDao.getById(fire.runId, em);
      if (
        run === null ||
        run.archivedAt !== null ||
        run.pinnedPosition !== null ||
        this.isBusy(run)
      ) {
        continue;
      }
      if (
        run.attentionAt !== null &&
        (run.seenAt === null || run.seenAt < run.attentionAt)
      ) {
        continue;
      }
      try {
        if (this.isGoneThere(run)) {
          await this.machineActs.done(run.id, { kind: 'archive' });
          await this.chats.archive(run.id);
          continue;
        }
        // Judged where the chat runs, in one step with the archive.
        const { archived } = await this.machineActs.ask(run.id, {
          kind: 'archiveIdle',
        });
        if (
          archived &&
          (await this.machineActs.done(run.id, { kind: 'archived' }))
        ) {
          await this.chats.archive(run.id);
        }
      } catch (error) {
        this.logger.warn(
          `could not archive scheduled chat ${run.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
