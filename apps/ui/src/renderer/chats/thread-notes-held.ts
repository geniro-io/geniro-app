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
  /** Another device had changed the notes first, so the user picks; otherwise a save is owed. */
  refused: boolean;
  /** Texts sent with no answer yet, which the daemon may have stored all the same. */
  sent: readonly string[];
}

const HELD_KEY = 'geniro.threadNotesHeld';
const HELD_KEPT = 30;

function isHeld(value: unknown): value is HeldNotes {
  const held = value as Partial<HeldNotes> | null;
  return (
    typeof held?.mine === 'string' &&
    typeof held.theirs === 'string' &&
    typeof held.refused === 'boolean' &&
    Array.isArray(held.sent)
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

/** Change a held text's record; nothing when none is held. */
export function patchHeldNotes(runId: string, patch: Partial<HeldNotes>): void {
  const held = heldNotesOf(runId);
  if (held !== null) {
    holdNotes(runId, { ...held, ...patch });
  }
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

/** {@link heldNotesOf}, redrawn as it changes. */
export function useHeldNotes(runId: string): HeldNotes | null {
  return useLiveValueFact(heldNotes, (records) => records[runId] ?? null);
}

export const subscribeHeldNotes = heldNotes.subscribe;
