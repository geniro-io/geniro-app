import { useEffect, useMemo, useState } from 'react';

import type { CommitEntry, PullRequestRef } from '../../shared/contracts';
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

/** One host read per pull request, shared by every row that names it, so scrolling a transcript does not ask again. */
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
    () => null,
  );
  held.set(ref.url, { at: Date.now(), commits });
  return commits;
}

export function forgetPullRequestCommits(): void {
  held.clear();
}

/**
 * The members of the open team run who made commits in a hosted pull request,
 * in team order; empty for a chat, until `active`, until the host has
 * answered and when it could not.
 */
export function usePullRequestCommitters(
  ref: PullRequestRef,
  active: boolean,
): RunCommitMember[] {
  const context = useRunCommitMembersContext();
  const [commits, setCommits] = useState<readonly CommitEntry[] | null>(null);
  const wanted = active && context !== null;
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
  }, [wanted, ref]);
  return useMemo(
    () =>
      commits === null || context === null
        ? []
        : commitLines(commits, context).present,
    [commits, context],
  );
}
