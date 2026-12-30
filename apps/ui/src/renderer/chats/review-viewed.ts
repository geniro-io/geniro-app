import { useSyncExternalStore } from 'react';

import { textHash } from '../../shared/text-hash';
import { useLatestCallback } from '../components/use-latest-callback';

const PREFIX = 'geniro.reviewViewed.';
const INDEX = 'geniro.reviewViewedThreads';

/** Files one thread remembers as viewed; the one marked longest ago goes first. */
export const VIEWED_FILES_KEPT = 10_000;
/** Threads whose marks are kept, and how much text they may take together. */
const THREADS_KEPT = 30;
const CHARS_KEPT = 1_000_000;

/** The version of each file that was viewed, by {@link viewedKeyOf}. */
type Viewed = ReadonlyMap<string, string>;

const NONE: Viewed = new Map();
const parsed = new Map<string, { raw: string; viewed: Viewed }>();
const listeners = new Set<() => void>();
let version = 0;

/** A short name for a file, since a long path would be kept once for every mark. */
export const viewedKeyOf = (file: string): string =>
  `${textHash(file)}.${textHash(`viewed\0${file}`)}`;

function viewedOf(runId: string): Viewed {
  const raw = localStorage.getItem(PREFIX + runId);
  if (raw === null) {
    return NONE;
  }
  const held = parsed.get(runId);
  if (held?.raw === raw) {
    return held.viewed;
  }
  const viewed = new Map<string, string>();
  for (const line of raw.split('\n')) {
    const cut = line.indexOf(' ');
    if (cut > 0) {
      viewed.set(line.slice(0, cut), line.slice(cut + 1));
    }
  }
  parsed.set(runId, { raw, viewed });
  return viewed;
}

function indexed(): string[] {
  return (localStorage.getItem(INDEX) ?? '').split('\n').filter(Boolean);
}

function drop(runId: string): void {
  localStorage.removeItem(PREFIX + runId);
  parsed.delete(runId);
}

/** False when the browser would not keep it. */
function keep(key: string, text: string): boolean {
  try {
    localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

function save(runId: string, viewed: Viewed): void {
  const text = [...viewed].map(([file, body]) => `${file} ${body}`).join('\n');
  const others = indexed().filter((id) => id !== runId);
  const sizes = new Map(
    others.map((id) => [id, localStorage.getItem(PREFIX + id)?.length ?? 0]),
  );
  let chars = [...sizes.values()].reduce(
    (sum, size) => sum + size,
    text.length,
  );
  const forgetOldest = (): boolean => {
    const oldest = others.shift();
    if (oldest === undefined) {
      return false;
    }
    chars -= sizes.get(oldest) ?? 0;
    drop(oldest);
    return true;
  };
  while (others.length >= THREADS_KEPT || chars > CHARS_KEPT) {
    if (!forgetOldest()) {
      break;
    }
  }
  while (!keep(PREFIX + runId, text) && forgetOldest()) {
    // Each pass frees one thread's marks.
  }
  keep(INDEX, [...others, runId].join('\n'));
}

function announce(): void {
  version += 1;
  for (const notify of listeners) {
    notify();
  }
}

export function forgetViewed(runId: string): void {
  drop(runId);
  keep(
    INDEX,
    indexed()
      .filter((id) => id !== runId)
      .join('\n'),
  );
  announce();
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

/**
 * The files of a thread's review marked as viewed, each with the version it was
 * viewed at: apart from the thread's folds, so that a long review neither loses
 * its own marks nor pushes those out.
 */
export function useViewedFiles(runId: string): {
  /** The version last viewed, or undefined for never. */
  get: (key: string) => string | undefined;
  set: (key: string, body: string | null) => void;
} {
  useSyncExternalStore(subscribe, () => version);
  const set = useLatestCallback(
    (key: string, body: string | null): void => {
      const viewed = new Map(viewedOf(runId));
      viewed.delete(key);
      if (body !== null) {
        viewed.set(key, body);
      }
      for (const oldest of viewed.keys()) {
        if (viewed.size <= VIEWED_FILES_KEPT) {
          break;
        }
        viewed.delete(oldest);
      }
      save(runId, viewed);
      announce();
    },
    [runId],
  );
  const viewed = viewedOf(runId);
  return { get: (key) => viewed.get(key), set };
}
