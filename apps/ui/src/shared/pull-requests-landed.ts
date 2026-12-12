import type { PullRequestRefResult } from './contracts';

/**
 * Whether a card's pull requests have all landed: none is open or unreadable,
 * and at least one was merged. A closed one beside a merged one does not hold
 * the card back. The archive dialog's "PR not merged" and the merge watcher's
 * move to Done both read it.
 */
export function pullRequestsMerged(
  results: readonly Pick<PullRequestRefResult, 'pullRequest'>[],
): boolean {
  return (
    results.every(
      ({ pullRequest }) => pullRequest !== null && pullRequest.state !== 'open',
    ) && results.some(({ pullRequest }) => pullRequest?.state === 'merged')
  );
}
