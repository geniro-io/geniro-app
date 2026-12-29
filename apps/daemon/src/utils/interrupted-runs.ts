import type { PreviousStop } from './previous-stop';
import {
  continuesUnattended,
  type InterruptCause,
  resumesUnattended,
} from './stop-cause';

/** What the boot needs from each service that closes an interrupted run. */
export interface InterruptedRunsDeps {
  /** Read and remove the notes of why and how the previous daemon stopped. */
  readStop: () => PreviousStop;
  chats: {
    reconcileOrphanedRuns: (
      cause: InterruptCause,
      detail: string | null,
      unattended: boolean,
      lastSeenAt: number | null,
    ) => Promise<void>;
  };
  teams: {
    reconcileOrphanedRuns: (
      cause: InterruptCause,
      detail: string | null,
      unattended: boolean,
      lastSeenAt: number | null,
    ) => Promise<void>;
  };
  tasks: { settleCutOffCards: (projectId: null) => Promise<void> };
  schedules: { settleEndedFires: () => Promise<void> };
  /**
   * Forget every chat's continuation an earlier boot recorded and no drain
   * reached — called when this stop is not one a chat continues after.
   */
  dropChatRestartContinuations?: () => Promise<void>;
  /**
   * Make every team run's continuation an earlier boot recorded wait for the
   * user's choice — called when this stop is not one a team run continues
   * after unattended.
   */
  holdTeamRestartContinuations?: () => Promise<void>;
  logError: (message: string) => void;
  /**
   * False on a stand (`GENIRO_STAND=1`): nothing continues by itself after
   * any stop — a chat is closed as interrupted and a team run held for the
   * user's choice, as after a crash.
   */
  unattended?: boolean;
}

/**
 * Close every run the previous daemon left `running`, and settle the board
 * cards and the schedules they belonged to.
 *
 * The note is read ONCE, for both reconciles: it describes the one stop that
 * cut off every run either finds. Both are settled here rather than by
 * `TaskSettleService` and `ScheduleSettleService` hearing the reconciles' status announcements, because at
 * boot neither has subscribed yet — a quit's card would wait for a board to be
 * opened before the autopilot continued it, and a crash's for the hold.
 */
export async function closeInterruptedRuns(
  deps: InterruptedRunsDeps,
): Promise<PreviousStop> {
  const stop = deps.readStop();
  const { cause, detail, lastSeenAt } = stop;
  const unattended = deps.unattended ?? true;
  // Before the reconciles: a record left over from an update the daemon then
  // crashed out of must not be continued unasked, nor read as already announced.
  if (!unattended || !continuesUnattended(cause)) {
    await deps.dropChatRestartContinuations?.().catch((err: unknown) => {
      deps.logError(
        `could not drop the chat continuations a crash cut short: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }
  if (!unattended || !resumesUnattended(cause)) {
    await deps.holdTeamRestartContinuations?.().catch((err: unknown) => {
      deps.logError(
        `could not hold the team continuations a crash cut short: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }
  await deps.chats.reconcileOrphanedRuns(cause, detail, unattended, lastSeenAt);
  await deps.teams.reconcileOrphanedRuns(cause, detail, unattended, lastSeenAt);
  await deps.tasks.settleCutOffCards(null).catch((err: unknown) => {
    deps.logError(
      `boot settle of interrupted task cards failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
  await deps.schedules.settleEndedFires().catch((err: unknown) => {
    deps.logError(
      `boot settle of interrupted scheduled runs failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
  // Handed back because the note was removed as it was read: whatever else
  // the boot reconciles from it takes this value, never a second read.
  return stop;
}
