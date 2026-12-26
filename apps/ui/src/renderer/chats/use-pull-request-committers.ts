import { useEffect, useMemo, useState } from 'react';

import type { CommitEntry, PullRequestRef } from '../../shared/contracts';
import { useReadAgain } from '../components/use-retried-read';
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

/** One host read per pull request, shared by every row that names it. */
const held = new Map<string, Held>();

function commitsOf(
  ref: PullRequestRef,
): Promise<readonly CommitEntry[] | null> {
  const known = held.get(ref.url);
  if (known !== undefined && Date.now() - known.at < HELD_FOR_MS) {
    return known.commits;
  }
  const commits = window.geniro.getPullRequestCommits([ref]).then(
    ([answer]) =>
      answer === undefined || answer.unavailableReason !== null
        ? null
        : answer.commits,
    () => {
      held.delete(ref.url);
      return null;
    },
  );
  held.set(ref.url, { at: Date.now(), commits });
  return commits;
}

export function forgetPullRequestCommits(): void {
  held.clear();
}

export function usePullRequestCommitters(
  ref: PullRequestRef,
  active: boolean,
): RunCommitMember[] {
  const context = useRunCommitMembersContext();
  const [commits, setCommits] = useState<readonly CommitEntry[] | null>(null);
  const wanted = active && context !== null;
  const { attempt } = useReadAgain(wanted && commits === null);
  useEffect(() => {
    if (!wanted) {
      return;
    }
    let cancelled = false;
    void commitsOf(ref).then((read) => {
      if (!cancelled) {
        setCommits(read);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [wanted, ref, attempt]);
  return useMemo(
    () =>
      commits === null || context === null
        ? []
        : commitLines(commits, context).present,
    [commits, context],
  );
}
