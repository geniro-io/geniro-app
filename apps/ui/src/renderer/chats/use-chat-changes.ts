import { useEffect, useMemo, useRef, useState } from 'react';

import type { ChangesPullRequest, GitChanges } from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import type { FolderReading } from './use-changes-source';

const NO_CHANGES: FolderReading['changes'] = [];

/**
 * How long an automatic re-read is skipped for.
 *
 * The trigger is a turn SETTLING, and a chat routinely settles several turns in
 * a minute — a delegate reporting back opens a continuation turn of its own, so
 * the ending is not rare. Each read is a real `git diff` over the branch, so
 * without a floor a busy thread would spend most of its life running one. An
 * explicit refresh (opening the dialog) ignores the floor, which is the whole
 * difference between "keep this roughly current" and "I am looking at it now".
 * A read the floor held back is taken when the floor ends: the turn that asked
 * for it may be the thread's last.
 */
const CHANGES_FRESHNESS_MS = 15_000;

export interface ChatChanges {
  /**
   * Every folder of the thread that was read: its own first, then the ones its
   * agents worked in that hold changes. Apart rather than one list, because
   * paths are repository-relative and collide across them.
   */
  folders: readonly FolderReading[];
  /** Some file or folder is missing: more files than one read lists, or a folder never read. */
  truncated: boolean;
  /** Why there is no answer at all about the thread's own folder. */
  unavailableReason: string | null;
  /**
   * The checkout moved off the chat's starting commit, so its changes are what
   * is uncommitted now rather than what changed since that commit.
   */
  movedOffStart: boolean;
  /** What the thread's own folder is measured against instead of the start, or null. */
  upstreamBase: GitChanges['upstreamBase'];
  /** An IPC failure, which is a different thing from git having no answer. */
  error: string | null;
  loading: boolean;
  /** The folders and pull requests named now have been read, all of them. */
  settled: boolean;
  /** Read again. `force` ignores {@link CHANGES_FRESHNESS_MS}. */
  refresh: (force?: boolean) => void;
}

interface Held {
  /** The thread's folder and start the reading is of. */
  of: string;
  folders: { folder: string; result: GitChanges }[];
  short: boolean;
  /** The folders as text, to tell a reading that says the same. */
  text: string;
}

/**
 * What the run's folder holds now that it did not at the chat's starting commit.
 *
 * ONE read serves both the header chip and the dialog, and that is the reason
 * this is a hook rather than state inside the dialog. The dialog used to read on
 * every open and own the result, which is fine while the only consumer is the
 * dialog — a chip that STATES the figures needs them before anything is opened,
 * and a second reader would mean two `git diff` runs whose answers could differ
 * by whatever the agent wrote in between.
 *
 * It is READ ON PURPOSE rather than polled. A poll would run git on a timer for
 * the life of every open thread; the two moments the answer can have changed are
 * the thread being opened and a turn ending, and the caller drives both. That is
 * the same shape `use-pull-requests.ts` uses for the same reason, freshness
 * floor included.
 *
 * `workFolders` are the other folders the thread's agents worked in
 * (`useRunWorkFolders`), read in the same pass against the same start, since
 * an agent that commits in a worktree of its own leaves `cwd` untouched.
 * `pullRequests` are the thread's; their answer lands after the first read, so a
 * change of them reads again.
 *
 * A reading lands whole or not at all: a folder git could not read this time
 * keeps what it said before, and a reading that says the same changes nothing on
 * screen.
 */
export function useChatChanges(
  cwd: string | null,
  startSha: string | null,
  workFolders: readonly string[] = [],
  pullRequests: readonly ChangesPullRequest[] = [],
): ChatChanges {
  // Callers rebuild the array every render; the key is what stays stable.
  const foldersKey = workFolders.join('\0');
  const pullRequestsKey = JSON.stringify(pullRequests);
  const of = `${cwd}\0${startSha}`;
  const [held, setHeld] = useState<Held | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const readKey = `${of}\0${foldersKey}\0${pullRequestsKey}`;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const heldRef = useRef(held);

  // Bumped on every request; a reply carrying an older one is dropped. Last to
  // RESOLVE is not last to be asked for — a slow read of the previous thread
  // landing after a fast read of this one would otherwise show the previous
  // folder's changes under this thread's name.
  const generation = useRef(0);
  const lastReadAt = useRef(0);

  /** A folder of the newest read has no answer yet. */
  const unread = useRef(false);

  /** The read a turn asked for inside the floor, taken when the floor ends. */
  const owedRead = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropOwedRead = (): void => {
    if (owedRead.current !== null) {
      clearTimeout(owedRead.current);
      owedRead.current = null;
    }
  };
  useEffect(() => dropOwedRead, []);

  const refresh = useLatestCallback(
    (force = false): void => {
      if (cwd === null || startSha === null) {
        return;
      }
      const now = Date.now();
      const wait = lastReadAt.current + CHANGES_FRESHNESS_MS - now;
      if (!force && wait > 0) {
        if (owedRead.current === null) {
          owedRead.current = setTimeout(() => {
            owedRead.current = null;
            refresh(true);
          }, wait);
        }
        return;
      }
      dropOwedRead();
      lastReadAt.current = now;
      const mine = (generation.current += 1);
      unread.current = true;
      let lost = false;
      setLoading(true);
      setError(null);
      const others = foldersKey === '' ? [] : foldersKey.split('\0');
      const all = [cwd, ...others];
      void Promise.all(
        all.map((folder, at) =>
          window.geniro
            .getChangesSince(folder, startSha, at > 0, pullRequests, all)
            .catch((err: unknown) => {
              if (at === 0) {
                throw err;
              }
              return null;
            }),
        ),
      )
        .then((results) => {
          if (generation.current !== mine) {
            return;
          }
          const before =
            heldRef.current?.of === of ? heldRef.current.folders : [];
          let short = false;
          const folders = results.flatMap((result, at) => {
            const folder = all[at]!;
            if (result !== null && result.failed !== true) {
              return [{ folder, result }];
            }
            lost = true;
            const kept = before.find((one) => one.folder === folder);
            if (kept !== undefined) {
              return [kept];
            }
            short ||= at > 0;
            return result === null ? [] : [{ folder, result }];
          });
          unread.current = lost;
          const text = JSON.stringify([short, folders]);
          if (heldRef.current?.of !== of || heldRef.current.text !== text) {
            heldRef.current = { of, folders, short, text };
            setHeld(heldRef.current);
          }
        })
        .catch((err: unknown) => {
          if (generation.current === mine) {
            setError(String(err));
          }
        })
        .finally(() => {
          if (generation.current === mine) {
            setLoading(false);
            setSettledKey(readKey);
          }
        });
    },
    [cwd, startSha, foldersKey, pullRequestsKey],
  );
  useWhenBack(
    () => unread.current,
    () => refresh(true),
  );

  useEffect(() => {
    // A thread switch invalidates everything, including the "already read" flag
    // — without clearing it the incoming thread would state the previous one's
    // totals until its own read landed.
    generation.current += 1;
    unread.current = false;
    dropOwedRead();
    heldRef.current = null;
    setHeld(null);
    setError(null);
    setSettledKey(null);
    lastReadAt.current = 0;
  }, [cwd, startSha]);

  // Apart from the reset above, and after it: a work folder or a pull request
  // found later re-reads WITHOUT clearing, so the chip keeps its figures until
  // the new ones land.
  useEffect(() => {
    if (cwd !== null && startSha !== null) {
      refresh(true);
    }
  }, [cwd, startSha, refresh]);

  // Only folders the caller still names: two threads in one folder share the
  // reset key above, and the previous one's worktree must not stand under the
  // next until its own read lands.
  const folders = useMemo<FolderReading[]>(() => {
    if (cwd === null || startSha === null) {
      return [];
    }
    const named = new Set(foldersKey === '' ? [] : foldersKey.split('\0'));
    const own = held?.of === of ? held.folders : [];
    return [
      readingOf(cwd, true, own.find(({ folder }) => folder === cwd)?.result),
      ...own.flatMap(({ folder, result }) =>
        named.has(folder) && result.changes.length > 0
          ? [readingOf(folder, false, result)]
          : [],
      ),
    ];
  }, [cwd, startSha, foldersKey, held, of]);
  const primary =
    held?.of === of
      ? held.folders.find(({ folder }) => folder === cwd)?.result
      : undefined;

  return {
    folders,
    truncated:
      held?.of === of &&
      (held.short || held.folders.some(({ result }) => result.truncated)),
    unavailableReason: primary?.unavailableReason ?? null,
    movedOffStart: primary?.movedOffStart ?? false,
    upstreamBase: primary?.upstreamBase ?? null,
    error,
    loading,
    settled: settledKey === readKey,
    refresh,
  };
}

function readingOf(
  folder: string,
  primary: boolean,
  result: GitChanges | undefined,
): FolderReading {
  return {
    folder,
    primary,
    changes: result?.changes ?? NO_CHANGES,
    upstreamBase: result?.upstreamBase ?? null,
    baseSha: result?.baseSha ?? null,
    pullRequest: result?.pullRequest ?? null,
  };
}
