import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';
import { daemonErrorStatus } from '../daemon-api';
import type { ArtifactAnswersStore } from './published-artifact';

/** How long a page's answers settle before they are kept, so typing saves once. */
export const ANSWERS_SAVE_DELAY_MS = 400;

/** How long a save that did not get through waits before it is sent again. */
export const ANSWERS_RETRY_MS = 2000;

/** The same wait once the user has been told. */
export const ANSWERS_SLOW_RETRY_MS = 10_000;

/** How many sends in a row may fail before the page says so. */
const QUIET_ATTEMPTS = 3;

const KEPT_KEY = 'geniro.unsavedPicks';
const PAGES_KEPT = 30;
/** A pick older than this is not sent over what may have been picked since. */
const KEPT_FOR_MS = 24 * 60 * 60_000;

interface KeptPicks {
  at: number;
  values: Record<string, unknown>;
}

const isKeptPicks = (value: unknown): value is KeptPicks =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as KeptPicks).at === 'number' &&
  typeof (value as KeptPicks).values === 'object' &&
  (value as KeptPicks).values !== null;

export interface ArtifactAnswersWatcher {
  /** The whole kept set, with the save counts of this frame's own picks in it, null when none was its own. */
  saved: (
    values: Record<string, unknown>,
    confirmed: Record<string, number> | null,
  ) => void;
  /** What to say about picks that are not kept, or null when there is nothing to say. */
  notice: (text: string | null) => void;
}

interface UnsavedPick {
  value: unknown;
  frame: symbol;
  seq: number | null;
}

interface PageAnswers {
  store: ArtifactAnswersStore;
  artifactId: string;
  unsaved: Map<string, UnsavedPick>;
  sending: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  failedAttempts: number;
  outage: string | null;
  refused: Set<string>;
  refusal: string | null;
  watchers: Map<symbol, ArtifactAnswersWatcher>;
}

/**
 * Picks the daemon has not taken yet, by page: shared by every frame of a page
 * and outliving each of them, so a lost connection, a closed page or a restarted
 * daemon delays a pick instead of dropping it.
 */
const pages = new Map<string, PageAnswers>();

const outbox = Symbol('artifact answers outbox');

/** Writes what the page still owes, so a reload or a quit drops nothing. */
function keepOnDevice(key: string, page: PageAnswers): void {
  const records = readRunRecords(KEPT_KEY, isKeptPicks);
  if (page.unsaved.size === 0) {
    const { [key]: saved, ...rest } = records;
    if (saved !== undefined) {
      writeRunRecords(KEPT_KEY, rest);
    }
    return;
  }
  const values = Object.fromEntries(
    [...page.unsaved].map(([name, { value }]) => [name, value]),
  );
  writeRunRecords(
    KEPT_KEY,
    withRunRecord(records, key, { at: Date.now(), values }, PAGES_KEPT),
  );
}

function keptOnDevice(key: string): Map<string, UnsavedPick> {
  const kept = readRunRecords(KEPT_KEY, isKeptPicks)[key];
  return new Map(
    kept === undefined || Date.now() - kept.at > KEPT_FOR_MS
      ? []
      : Object.entries(kept.values).map(([name, value]) => [
          name,
          { value, frame: outbox, seq: null },
        ]),
  );
}

const keyOf = (page: PageAnswers): string =>
  `${page.store.runId}:${page.artifactId}`;

function pageOf(store: ArtifactAnswersStore, artifactId: string): PageAnswers {
  const key = `${store.runId}:${artifactId}`;
  const known = pages.get(key);
  if (known !== undefined) {
    known.store = store;
    return known;
  }
  const page: PageAnswers = {
    store,
    artifactId,
    unsaved: keptOnDevice(key),
    sending: false,
    timer: null,
    failedAttempts: 0,
    outage: null,
    refused: new Set(),
    refusal: null,
    watchers: new Map(),
  };
  pages.set(key, page);
  return page;
}

const noticeOf = (page: PageAnswers): string | null =>
  page.outage ?? page.refusal;

function schedule(page: PageAnswers, delay: number): void {
  if (page.timer !== null) {
    clearTimeout(page.timer);
  }
  page.timer = setTimeout(() => send(page), delay);
}

function isRefusal(error: unknown): boolean {
  const status = daemonErrorStatus(error);
  return (
    status !== null &&
    status >= 400 &&
    status < 500 &&
    ![401, 408, 429].includes(status)
  );
}

function settle(page: PageAnswers, batch: Map<string, UnsavedPick>): void {
  for (const [name, pick] of batch) {
    if (page.unsaved.get(name) === pick) {
      page.unsaved.delete(name);
    }
  }
  keepOnDevice(keyOf(page), page);
}

function confirmedFor(
  batch: Map<string, UnsavedPick>,
  frame: symbol,
): Record<string, number> | null {
  const own = [...batch].filter(([, pick]) => pick.frame === frame);
  return own.length === 0
    ? null
    : Object.fromEntries(
        own.flatMap(([name, { seq }]) => (seq === null ? [] : [[name, seq]])),
      );
}

function send(page: PageAnswers): void {
  if (page.timer !== null) {
    clearTimeout(page.timer);
    page.timer = null;
  }
  if (page.sending || page.unsaved.size === 0) {
    return;
  }
  const batch = new Map(page.unsaved);
  const said = noticeOf(page);
  page.sending = true;
  void page.store
    .save(
      page.artifactId,
      Object.fromEntries([...batch].map(([name, { value }]) => [name, value])),
      outbox,
    )
    .then(
      (values) => {
        settle(page, batch);
        page.failedAttempts = 0;
        page.outage = null;
        for (const name of batch.keys()) {
          page.refused.delete(name);
        }
        if (page.refused.size === 0) {
          page.refusal = null;
        }
        for (const [frame, watcher] of page.watchers) {
          watcher.saved(values, confirmedFor(batch, frame));
        }
      },
      (error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        if (isRefusal(error)) {
          settle(page, batch);
          page.failedAttempts = 0;
          page.outage = null;
          page.refused = new Set([...page.refused, ...batch.keys()]);
          page.refusal = `Your picks on this page were not saved: ${reason}`;
          return;
        }
        page.failedAttempts += 1;
        if (page.failedAttempts === QUIET_ATTEMPTS) {
          page.outage = `Your picks on this page are not saved yet. Geniro keeps trying: ${reason}`;
        }
      },
    )
    .finally(() => {
      page.sending = false;
      const say = noticeOf(page);
      if (say !== said) {
        for (const watcher of page.watchers.values()) {
          watcher.notice(say);
        }
      }
      if (page.unsaved.size > 0 && page.timer === null) {
        schedule(
          page,
          page.failedAttempts === 0
            ? 0
            : page.failedAttempts < QUIET_ATTEMPTS
              ? ANSWERS_RETRY_MS
              : ANSWERS_SLOW_RETRY_MS,
        );
      }
    });
}

/** Keeps one pick of a page until the daemon has it. */
export function keepArtifactAnswer(
  store: ArtifactAnswersStore,
  artifactId: string,
  name: string,
  pick: UnsavedPick,
): void {
  const page = pageOf(store, artifactId);
  page.unsaved.set(name, pick);
  keepOnDevice(keyOf(page), page);
  schedule(page, ANSWERS_SAVE_DELAY_MS);
}

/** The kept answers with the picks still on their way laid over them, as the page itself shows them. */
export function withUnsavedAnswers(
  store: ArtifactAnswersStore,
  artifactId: string,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const shown = { ...values };
  for (const [name, { value }] of pageOf(store, artifactId).unsaved) {
    if (value === null) {
      delete shown[name];
    } else {
      shown[name] = value;
    }
  }
  return shown;
}

/** Follows a page's answers for one frame. What still waits is sent at once when a frame comes or goes. */
export function watchArtifactAnswers(
  store: ArtifactAnswersStore,
  artifactId: string,
  frame: symbol,
  watcher: ArtifactAnswersWatcher,
): () => void {
  const page = pageOf(store, artifactId);
  page.watchers.set(frame, watcher);
  watcher.notice(noticeOf(page));
  send(page);
  return () => {
    page.watchers.delete(frame);
    send(page);
  };
}

/** Drops what a deleted thread's pages still had to save. */
export function forgetArtifactAnswers(runId: string): void {
  for (const [key, page] of pages) {
    if (key.startsWith(`${runId}:`)) {
      if (page.timer !== null) {
        clearTimeout(page.timer);
      }
      page.unsaved.clear();
      pages.delete(key);
    }
  }
  const records = readRunRecords(KEPT_KEY, isKeptPicks);
  writeRunRecords(
    KEPT_KEY,
    Object.fromEntries(
      Object.entries(records).filter(([key]) => !key.startsWith(`${runId}:`)),
    ),
  );
}
