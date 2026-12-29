import { useContext, useEffect, useMemo, useState } from 'react';

import type { CommitEntry, PullRequestRef } from '../../shared/contracts';
import { useReadAgain } from '../components/use-retried-read';
import { type FolderHost, FolderHostContext } from '../folder-host';
import {
  commitLines,
  type RunCommitMember,
  useRunCommitMembersContext,
} from './run-commit-members';

const HELD_FOR_MS = 120_000;

interface Held {
  at: number;
  commits: Promise<readonly CommitEntry[] | null>;
}

/** One read per pull request and machine that reads it, shared by every row that names it. */
let held = new WeakMap<FolderHost, Map<string, Held>>();

function commitsOf(
  ref: PullRequestRef,
  host: FolderHost,
): Promise<readonly CommitEntry[] | null> {
  const there = held.get(host) ?? new Map<string, Held>();
  held.set(host, there);
  const known = there.get(ref.url);
  if (known !== undefined && Date.now() - known.at < HELD_FOR_MS) {
    return known.commits;
  }
  const commits = host.getPullRequestCommits([ref]).then(
    ([answer]) =>
      answer === undefined || answer.unavailableReason !== null
        ? null
        : answer.commits,
    () => {
      there.delete(ref.url);
      return null;
    },
  );
  there.set(ref.url, { at: Date.now(), commits });
  return commits;
}

export function forgetPullRequestCommits(): void {
  held = new WeakMap();
}

export function usePullRequestCommitters(
  ref: PullRequestRef,
  active: boolean,
): RunCommitMember[] {
  const context = useRunCommitMembersContext();
  const host = useContext(FolderHostContext);
  const [commits, setCommits] = useState<readonly CommitEntry[] | null>(null);
  const wanted = active && context !== null;
  const { attempt } = useReadAgain(wanted && commits === null);
  useEffect(() => {
    if (!wanted) {
      return;
    }
    let cancelled = false;
    void commitsOf(ref, host).then((read) => {
      if (!cancelled) {
        setCommits(read);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [wanted, ref, host, attempt]);
  return useMemo(
    () =>
      commits === null || context === null
        ? []
        : commitLines(commits, context).present,
    [commits, context],
  );
}
