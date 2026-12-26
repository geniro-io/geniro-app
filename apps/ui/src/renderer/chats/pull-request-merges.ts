import { useSyncExternalStore } from 'react';

import type { PullRequestInfo } from '../../shared/contracts';

/** How long a merge its host did not confirm still reads as under way, as long as main looks for it. */
const CONFIRMING_MS = 60_000;
/** Past this an unconfirmed merge is no longer news. */
const UNCONFIRMED_MS = 10 * 60_000;

/** What the user's last press of Merge came to, until the pull request itself says more. */
export type PullRequestMerge =
  | { phase: 'merging' }
  | { phase: 'refused'; text: string }
  | { phase: 'unconfirmed' }
  /** The Mac did not answer the press: it may never have heard it. */
  | { phase: 'unanswered' };

interface Held {
  merge: PullRequestMerge;
  at: number;
  /** What the host first said after it; the merge is forgotten once that changes. */
  seen: string | null;
}

const held = new Map<string, Held>();
const watchers = new Set<() => void>();
const landedListeners = new Set<(url: string) => void>();
let shown: ReadonlyMap<string, PullRequestMerge> = new Map();

function shownNow(now: number): ReadonlyMap<string, PullRequestMerge> {
  return new Map(
    [...held].map(([url, { merge, at }]) => [
      url,
      merge.phase === 'unconfirmed' && now - at < CONFIRMING_MS
        ? { phase: 'merging' }
        : merge,
    ]),
  );
}

function changed(): void {
  shown = shownNow(Date.now());
  for (const watcher of watchers) {
    watcher();
  }
}

export function notePullRequestMerge(
  url: string,
  merge: PullRequestMerge,
): void {
  const entry: Held = { merge, at: Date.now(), seen: null };
  held.set(url, entry);
  if (merge.phase === 'unconfirmed') {
    setTimeout(changed, CONFIRMING_MS);
    setTimeout(() => {
      if (held.get(url) === entry) {
        held.delete(url);
        changed();
      }
    }, UNCONFIRMED_MS);
  }
  changed();
}

/** A host's reading of a pull request, asked for at `askedAt`. */
export function notePullRequestReading(
  url: string,
  info: PullRequestInfo,
  askedAt: number,
): void {
  const entry = held.get(url);
  if (entry === undefined) {
    return;
  }
  if (info.state === 'open') {
    if (entry.merge.phase === 'merging' || askedAt < entry.at) {
      return;
    }
    const says = JSON.stringify([info.headRefOid, info.isDraft, info.landing]);
    if (
      entry.merge.phase !== 'unanswered' &&
      (entry.seen === null || entry.seen === says)
    ) {
      entry.seen = says;
      return;
    }
  }
  held.delete(url);
  changed();
}

/** The user's presses of Merge by pull request URL, one record for every list that draws it. */
export function usePullRequestMerges(): ReadonlyMap<string, PullRequestMerge> {
  return useSyncExternalStore(watchMerges, () => shown);
}

function watchMerges(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** Geniro merged this pull request, from this window or another device. */
export function announcePullRequestMerged(url: string): void {
  if (held.delete(url)) {
    changed();
  }
  for (const listener of landedListeners) {
    listener(url);
  }
}

export function onPullRequestMerged(
  listener: (url: string) => void,
): () => void {
  landedListeners.add(listener);
  return () => landedListeners.delete(listener);
}
