import { createLiveValue, useLiveValueFact } from '../components/live-value';
import { randomId } from '../random-id';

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
  /** The text as another tab left it, when it was taken from there. */
  adopted: string | null;
}

type RecordsByRun = Readonly<Record<string, HeldNotes>>;

const HELD_PREFIX = 'geniro.threadNotesHeld:';
const TAB_KEY = 'geniro.threadNotesTab';

function isHeld(value: unknown): value is HeldNotes {
  const held = value as Partial<HeldNotes> | null;
  return (
    typeof held?.mine === 'string' &&
    typeof held.theirs === 'string' &&
    typeof held.refused === 'boolean' &&
    Array.isArray(held.sent) &&
    (held.adopted === null || typeof held.adopted === 'string')
  );
}

/**
 * This tab's name in the keys below: a record is written by its own tab alone,
 * so two tabs never overwrite each other's drafts. The name lies in session
 * storage only from the page's going to its return, since a duplicated tab
 * starts with a copy of what lies there.
 */
function takeTabName(): string {
  let name = randomId();
  try {
    name = sessionStorage.getItem(TAB_KEY) ?? name;
    sessionStorage.removeItem(TAB_KEY);
  } catch {
    return name;
  }
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(TAB_KEY, name);
    } catch {
      return;
    }
  });
  return name;
}

const tab = takeTabName();
const keyOf = (runId: string): string => `${HELD_PREFIX}${runId}:${tab}`;

/** Every tab's records on this device: of one thread, or of all. */
function recordsOnDevice(
  runId?: string,
): { key: string; runId: string; held: HeldNotes }[] {
  try {
    return Object.keys(localStorage).flatMap((key) => {
      if (!key.startsWith(HELD_PREFIX)) {
        return [];
      }
      const of = key.slice(HELD_PREFIX.length, key.lastIndexOf(':'));
      if (runId !== undefined && of !== runId) {
        return [];
      }
      const held = parsed(localStorage.getItem(key));
      return held === null ? [] : [{ key, runId: of, held }];
    });
  } catch {
    return [];
  }
}

function parsed(text: string | null): HeldNotes | null {
  try {
    const value: unknown = JSON.parse(text ?? 'null');
    return isHeld(value) ? value : null;
  } catch {
    return null;
  }
}

const storedMark = (text: string): string => JSON.stringify({ stored: text });

function dropKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    return;
  }
}

/** This tab's own records. */
const heldNotes = createLiveValue<RecordsByRun>(
  Object.fromEntries(
    recordsOnDevice().flatMap(({ key, runId, held }) =>
      key === keyOf(runId) ? [[runId, held]] : [],
    ),
  ),
);

/** Keep a text until the daemon has stored it, past a closed panel and a reload. */
export function holdNotes(runId: string, held: HeldNotes): void {
  try {
    localStorage.setItem(keyOf(runId), JSON.stringify(held));
  } catch (err) {
    console.warn('thread notes are held in this page only', err);
  }
  heldNotes.set((records) => ({ ...records, [runId]: held }));
}

/** Change a held text's record; nothing when none is held. */
export function patchHeldNotes(runId: string, patch: Partial<HeldNotes>): void {
  const held = heldNotesOf(runId);
  if (held !== null) {
    holdNotes(runId, { ...held, ...patch });
  }
}

/** Let go of this tab's own text for a thread. */
export function releaseHeldNotes(runId: string): void {
  dropKey(keyOf(runId));
  heldNotes.set((records) => {
    const { [runId]: held, ...others } = records;
    return held === undefined ? records : others;
  });
}

/**
 * Drop the other tabs' records of exactly this text, which the daemon has
 * `stored` or the user gave up here. A tab still open lets go of a stored one
 * and puts back any other (the `storage` listener below).
 */
export function dropCopies(
  runId: string,
  text: string,
  why: 'stored' | 'given-up',
): void {
  for (const { key, held } of recordsOnDevice(runId)) {
    if (key === keyOf(runId) || held.mine !== text) {
      continue;
    }
    if (why === 'stored') {
      try {
        localStorage.setItem(key, storedMark(text));
      } catch {
        // The tab puts its record back, and settles it itself.
      }
    }
    dropKey(key);
  }
}

/** Forget every tab's text for a deleted thread. */
export function forgetHeldNotes(runId: string): void {
  for (const { key } of recordsOnDevice(runId)) {
    dropKey(key);
  }
  releaseHeldNotes(runId);
}

/**
 * Take up a text another tab left for the thread when this one holds none. It
 * is a copy: nothing says whether that tab is closed, so its record stays.
 */
export function claimHeldNotes(runId: string): void {
  const left = unsavedNotesOf(runId);
  if (left !== null && heldNotesOf(runId) === null) {
    holdNotes(runId, { ...left, adopted: left.mine });
  }
}

/** The text this tab holds for a thread, or null. */
export function heldNotesOf(runId: string): HeldNotes | null {
  return heldNotes.get()[runId] ?? null;
}

/** The text any tab of this device holds for a thread, this one's first, or null. */
export function unsavedNotesOf(runId: string): HeldNotes | null {
  return heldNotesOf(runId) ?? recordsOnDevice(runId)[0]?.held ?? null;
}

/** {@link heldNotesOf}, redrawn as it changes. */
export function useHeldNotes(runId: string): HeldNotes | null {
  return useLiveValueFact(heldNotes, (records) => records[runId] ?? null);
}

/** Calls `listener` when any tab's held text changes. */
export function subscribeHeldNotes(listener: () => void): () => void {
  const onStorage = ({ key }: StorageEvent): void => {
    if (key === null || key.startsWith(HELD_PREFIX)) {
      listener();
    }
  };
  const off = heldNotes.subscribe(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    off();
    window.removeEventListener('storage', onStorage);
  };
}

function onOtherTabsWrite({ key, newValue }: StorageEvent): void {
  for (const [runId, held] of Object.entries(heldNotes.get())) {
    if (key !== keyOf(runId)) {
      continue;
    }
    if (newValue === storedMark(held.mine)) {
      releaseHeldNotes(runId);
    } else {
      holdNotes(runId, held);
    }
  }
}

// Fired by the other tabs' writes alone, which touch this one's records only to drop them.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', onOtherTabsWrite);
}
