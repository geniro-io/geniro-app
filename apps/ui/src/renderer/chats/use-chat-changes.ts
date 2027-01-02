import { useEffect, useMemo, useRef, useState } from 'react';

import type {
  ChangesPullRequest,
  GitChanges,
  ThreadFolderChanges,
} from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import { describeMainError } from '../daemon-api';
import { type FolderHost, THIS_COMPUTER } from '../folder-host';
import { folderName } from './directory-select';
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
  /** A folder holds more files than its list carries; all of them are counted. */
  truncated: boolean;
  /** Which folders git gave no answer about and what stands here is without; null for none. */
  incomplete: string | null;
  /**
   * The folders the newest read has no answer about, also while the last whole
   * reading stands in its place; null when that is all of them.
   */
  unreadFolders: readonly string[] | null;
  /** Why there is no answer at all about the thread's own folder. */
  unavailableReason: string | null;
  /**
   * The checkout moved off the chat's starting commit, so its changes are what
   * is uncommitted now rather than what changed since that commit.
   */
  movedOffStart: boolean;
  /** What the thread's own folder is measured against instead of the start, or null. */
  upstreamBase: GitChanges['upstreamBase'];
  /** Why the newest read gave nothing; what stands here is then the last whole one. */
  error: string | null;
  loading: boolean;
  /** A read with the pull requests known now has ended. */
  settled: boolean;
  /** Read again, resolved once it ended. `force` ignores {@link CHANGES_FRESHNESS_MS}. */
  refresh: (force?: boolean) => Promise<void>;
}

interface Held {
  runId: string;
  folders: ThreadFolderChanges[];
  incomplete: string | null;
  /** The folders as text, to tell a reading that says the same. */
  text: string;
}

function unansweredOf(folders: readonly ThreadFolderChanges[]): string | null {
  const names = folders.flatMap(({ folder, result }, at) =>
    result.failed !== true
      ? []
      : [at === 0 ? 'this chat’s folder' : folderName(folder)],
  );
  return names.length === 0
    ? null
    : `Git gave no answer about ${names.join(', ')}.`;
}

function unreadOf(folders: readonly ThreadFolderChanges[]): string[] {
  return folders.flatMap(({ folder, result }) =>
    result.failed === true ||
    (result.unavailableReason !== null && result.changes.length === 0)
      ? [folder]
      : [],
  );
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
 * Main finds the thread's folders itself, its own and the worktrees its agents
 * made, so one answer holds all of them read against each other. `pullRequests`
 * are the thread's; their answer lands after the first read, so a change of them
 * reads again.
 *
 * A reading lands whole or not at all: which folder counts a commit depends on
 * all of them and on the pull requests, so while git gives no answer about one,
 * the last whole reading stands entire and `error` says so. Only a thread never
 * read whole shows what there is, `incomplete`.
 */
export function useChatChanges(
  runId: string | null,
  cwd: string | null,
  startSha: string | null,
  pullRequests: readonly ChangesPullRequest[] = [],
  host: FolderHost = THIS_COMPUTER,
): ChatChanges {
  // Callers rebuild the array every render; the key is what stays stable.
  const pullRequestsKey = JSON.stringify(pullRequests);
  const [held, setHeld] = useState<Held | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unreadFolders, setUnreadFolders] = useState<readonly string[] | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const readKey = `${runId}\0${pullRequestsKey}`;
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
    async (force = false): Promise<void> => {
      if (runId === null || cwd === null || startSha === null) {
        return;
      }
      const now = Date.now();
      const wait = lastReadAt.current + CHANGES_FRESHNESS_MS - now;
      if (!force && wait > 0) {
        if (owedRead.current === null) {
          owedRead.current = setTimeout(() => {
            owedRead.current = null;
            void refresh(true);
          }, wait);
        }
        return;
      }
      dropOwedRead();
      lastReadAt.current = now;
      const mine = (generation.current += 1);
      unread.current = true;
      setLoading(true);
      const land = (
        failure: string | null,
        answers: readonly ThreadFolderChanges[] | null,
      ): void => {
        setError(failure);
        setUnreadFolders(answers === null ? null : unreadOf(answers));
        setLoading(false);
        setSettledKey(readKey);
      };
      let folders: ThreadFolderChanges[];
      try {
        folders = await host.getThreadChanges({ runId, pullRequests });
      } catch (err) {
        if (generation.current === mine) {
          land(describeMainError(err), null);
        }
        return;
      }
      if (generation.current !== mine) {
        return;
      }
      const unanswered = unansweredOf(folders);
      unread.current = unanswered !== null;
      const before = heldRef.current?.runId === runId ? heldRef.current : null;
      if (
        unanswered !== null &&
        before !== null &&
        before.incomplete === null
      ) {
        land(unanswered, folders);
        return;
      }
      const text = JSON.stringify(folders);
      if (before?.text !== text) {
        heldRef.current = { runId, folders, incomplete: unanswered, text };
        setHeld(heldRef.current);
      }
      land(null, folders);
    },
    [runId, cwd, startSha, pullRequestsKey, host],
  );
  useWhenBack(
    () => unread.current,
    () => void refresh(true),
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
    setUnreadFolders(null);
    setSettledKey(null);
    lastReadAt.current = 0;
  }, [runId, cwd, startSha]);

  // Apart from the reset above, and after it: a pull request found later re-reads
  // WITHOUT clearing, so the chip keeps its figures until the new ones land.
  useEffect(() => {
    void refresh(true);
  }, [runId, cwd, startSha, refresh]);

  const read = held !== null && held.runId === runId ? held : null;
  const folders = useMemo<FolderReading[]>(() => {
    if (cwd === null || startSha === null) {
      return [];
    }
    const [own, ...others] = read?.folders ?? [];
    return [
      readingOf(cwd, true, own?.result),
      ...others.flatMap(({ folder, result }) =>
        result.changes.length > 0 ? [readingOf(folder, false, result)] : [],
      ),
    ];
  }, [cwd, startSha, read]);
  const primary = read?.folders[0]?.result;

  return {
    folders,
    truncated:
      read !== null && read.folders.some(({ result }) => result.truncated),
    incomplete: read?.incomplete ?? null,
    unreadFolders,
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
    ...(result?.rest === undefined ? {} : { rest: result.rest }),
    ...(result?.mayRepeat === undefined ? {} : { mayRepeat: result.mayRepeat }),
    upstreamBase: result?.upstreamBase ?? null,
    baseSha: result?.baseSha ?? null,
    pullRequest: result?.pullRequest ?? null,
  };
}
