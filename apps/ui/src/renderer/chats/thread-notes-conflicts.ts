import {
  readRunRecords,
  type RunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import { createLiveValue, useLiveValueFact } from '../components/live-value';

/** Notes the daemon refused, since another device had changed the thread's notes first. */
export interface NotesConflict {
  /** What was typed here, stored nowhere else. */
  mine: string;
  /** The notes that stand on the thread. */
  theirs: string;
}

const CONFLICTS_KEY = 'geniro.threadNotesConflicts';
const CONFLICTS_KEPT = 30;

function isConflict(value: unknown): value is NotesConflict {
  const conflict = value as Partial<NotesConflict> | null;
  return (
    typeof conflict?.mine === 'string' && typeof conflict.theirs === 'string'
  );
}

const conflicts = createLiveValue<RunRecords<NotesConflict>>(
  readRunRecords(CONFLICTS_KEY, isConflict),
);

function write(next: RunRecords<NotesConflict>): void {
  writeRunRecords(CONFLICTS_KEY, next);
  conflicts.set(next);
}

/** Keep a refused text until the user settles it, past a closed panel and a reload. */
export function keepNotesConflict(
  runId: string,
  conflict: NotesConflict,
): void {
  write(withRunRecord(conflicts.get(), runId, conflict, CONFLICTS_KEPT));
}

export function forgetNotesConflict(runId: string): void {
  const { [runId]: held, ...others } = conflicts.get();
  if (held !== undefined) {
    write(others);
  }
}

/** The refused text this device holds for a thread, or null. */
export function notesConflictOf(runId: string): NotesConflict | null {
  return conflicts.get()[runId] ?? null;
}

/** {@link notesConflictOf}, redrawn as it changes. */
export function useNotesConflict(runId: string): NotesConflict | null {
  return useLiveValueFact(conflicts, (records) => records[runId] ?? null);
}
