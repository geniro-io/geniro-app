import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import type { RunTaskGroup } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { asRecord } from '../utils/json-util';
import {
  foldTaskLists,
  readRunTaskList,
  writeRunTaskList,
} from '../utils/task-list-fold';
import { AgentEventBus } from './agent-events.bus';

/** How many runs' newest folds are kept for {@link TaskListCaptureService.hasOpenTasks}. */
const REMEMBERED_RUNS = 200;

/**
 * One `Item.payload` as an object, or null.
 *
 * The column is JSON TEXT — only the wire projection parses it — so every reader
 * of a raw row does this for itself, the same two lines
 * {@link PullRequestCaptureService} carries for the same reason.
 */
function parseRow(payload: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(payload));
  } catch {
    return null;
  }
}

/**
 * The agent's own task list, folded onto the run row and announced.
 *
 * The WHY is in `utils/task-list-fold.ts`; this is the pass that runs it. It is
 * a SUBSCRIBER rather than a call from the turn path, for the reason the stats
 * recorder and the pull-request capture are: the bus is where the chat path and
 * the team executor converge on one `persistItemAndEmit`, so neither has to
 * remember to do this, and a team member's list is covered by the same code.
 *
 * Two properties shape it:
 *
 * - It **re-folds the whole run** on every announcement rather than keeping a
 *   marker. That is affordable precisely because these rows are few (a few dozen
 *   in the longest conversation, against the 14k `tool_result` rows the
 *   pull-request scan has to page through), and it buys correctness with nothing
 *   to keep in step: a daemon restarted mid-conversation and a run created
 *   before this column existed both fold exactly as a live one does, so the
 *   backfill is free rather than a migration.
 * - It **never fails a caller**. A subscriber that rejects takes the RxJS stream
 *   down with it, which would cost far more than a chip showing an old count, so
 *   every error is logged and swallowed per run.
 */
@Injectable()
export class TaskListCaptureService implements OnModuleInit {
  private readonly logger = new Logger(TaskListCaptureService.name);

  /** Each run's newest fold, read synchronously by a team lead's wake. */
  private readonly latest = new Map<string, readonly RunTaskGroup[]>();

  constructor(
    private readonly itemDao: ItemDao,
    private readonly runDao: RunDao,
    private readonly em: EntityManager,
    private readonly bus: AgentEventBus,
  ) {}

  /**
   * Fold on every `task_list` row, which is the only kind that can change the
   * answer — unlike the pull-request capture next door, which runs on a turn's
   * END because its evidence is scattered through the transcript. A conversation
   * whose agent keeps no checklist therefore costs nothing at all here.
   */
  onModuleInit(): void {
    this.bus.all().subscribe((event) => {
      if (event.item.kind !== 'task_list') {
        return;
      }
      void this.captureAndAnnounce(event.runId);
    });
  }

  /**
   * Whether one conversation's list, as last folded since the daemon started,
   * holds a task not yet completed. False for a run not folded since then.
   */
  hasOpenTasks(
    runId: string,
    memberId: string | null,
    callId: string | null,
  ): boolean {
    return (this.latest.get(runId) ?? []).some(
      (group) =>
        group.memberId === memberId &&
        group.callId === callId &&
        group.tasks.some((task) => task.status !== 'completed'),
    );
  }

  private remember(runId: string, folded: readonly RunTaskGroup[]): void {
    this.latest.delete(runId);
    this.latest.set(runId, folded);
    if (this.latest.size > REMEMBERED_RUNS) {
      const oldest = this.latest.keys().next().value;
      if (oldest !== undefined) {
        this.latest.delete(oldest);
      }
    }
  }

  /**
   * Re-fold one run's list and tell every window what it holds now.
   *
   * `status: null`, like the activity, hold and pull-request announces beside
   * it: this says what the run HAS, never whether it is still going. A status
   * asserted by an event that never read the run is the defect the nullable
   * status exists to prevent.
   *
   * Silent when the fold did not MOVE. A single announcement routinely names a
   * row whose status did not change, and every chat with a checklist would
   * otherwise broadcast its whole list to every window on every tool call.
   */
  private async captureAndAnnounce(runId: string): Promise<void> {
    try {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      if (run === null) {
        return;
      }
      const rows = await this.itemDao.taskListRows(runId, em);
      const folded = foldTaskLists(
        rows.map((row) => ({
          memberId: row.memberId,
          payload: parseRow(row.payload),
        })),
      );
      this.remember(runId, folded);
      const taskList = writeRunTaskList(folded);
      if (taskList === run.taskList) {
        return;
      }
      await this.runDao.updateWithoutActivity(runId, { taskList }, em);
      run.taskList = taskList;
      // Read back through the same parser the wire projection uses, so a client
      // is handed exactly the shape a later `GET /v1/chats` would give it —
      // announcing the in-memory fold instead is how the live value and the
      // refetched one come to differ.
      this.bus.publishRunStatus({
        runId,
        status: null,
        taskList: readRunTaskList(taskList),
      });
    } catch (error) {
      this.logger.warn(
        `run ${runId}: could not capture the task list: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
