import {
  readRunRecords,
  type RunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import { createLiveValue, useLiveValueFact } from '../components/live-value';

/** Notes typed here that the daemon has not stored. */
export interface HeldNotes {
  /** What was typed here, stored nowhere else. */
  mine: string;
  /** The stored notes it is to be saved over. */
  theirs: string;
  /** Another device had changed the notes first, so the user picks; otherwise the save failed. */
  refused: boolean;
}

const HELD_KEY = 'geniro.threadNotesHeld';
const HELD_KEPT = 30;

function isHeld(value: unknown): value is HeldNotes {
  const held = value as Partial<HeldNotes> | null;
  return (
    typeof held?.mine === 'string' &&
    typeof held.theirs === 'string' &&
    typeof held.refused === 'boolean'
  );
}

const heldNotes = createLiveValue<RunRecords<HeldNotes>>(
  readRunRecords(HELD_KEY, isHeld),
);

function write(next: RunRecords<HeldNotes>): void {
  writeRunRecords(HELD_KEY, next);
  heldNotes.set(next);
}

/** Keep a text until the daemon has stored it, past a closed panel and a reload. */
export function holdNotes(runId: string, held: HeldNotes): void {
  write(withRunRecord(heldNotes.get(), runId, held, HELD_KEPT));
}

export function forgetHeldNotes(runId: string): void {
  const { [runId]: held, ...others } = heldNotes.get();
  if (held !== undefined) {
    write(others);
  }
}

/** The text this device holds for a thread, or null. */
export function heldNotesOf(runId: string): HeldNotes | null {
  return heldNotes.get()[runId] ?? null;
}

const refusedOf = (held: HeldNotes | undefined): HeldNotes | null =>
  held?.refused === true ? held : null;

/** The text the user has yet to settle against another device's, or null. */
export function notesConflictOf(runId: string): HeldNotes | null {
  return refusedOf(heldNotes.get()[runId]);
}

/** {@link notesConflictOf}, redrawn as it changes. */
export function useNotesConflict(runId: string): HeldNotes | null {
  return useLiveValueFact(heldNotes, (records) => refusedOf(records[runId]));
}
