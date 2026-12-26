import { asRecord } from './json-util';

/**
 * The mark of a row the boot reconcile dates by the last moment the stopped
 * daemon was seen at work instead of by the boot, so the clocks read it as the
 * end of the turn or call it closes. A row from before the mark is dated by the
 * boot and measures nothing.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/turn-duration.ts` → `isDatedByStop`.
 */
export const DATED_BY_STOP = { datedByStop: true } as const;

export function isDatedByStop(payload: unknown): boolean {
  return asRecord(payload)?.datedByStop === true;
}

/** The later of the run's last row and the daemon's last beat: the last sign of work on it. */
export function lastSignOfWork(
  lastRowAt: Date | undefined,
  lastSeenAt: number | null,
): Date | undefined {
  return lastSeenAt === null || (lastRowAt?.getTime() ?? 0) >= lastSeenAt
    ? lastRowAt
    : new Date(lastSeenAt);
}
