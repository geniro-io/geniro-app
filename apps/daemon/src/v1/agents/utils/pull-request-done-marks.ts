import type {
  PullRequestDoneMark,
  RunPullRequestOutcomes,
} from '../chat.types';

/** When the run first recorded an outcome for this pull request, which is how its agents say it is done; none before that. */
export function doneMarksOf(
  outcomes: RunPullRequestOutcomes | undefined,
): PullRequestDoneMark[] {
  const first = outcomes?.outcomes.at(-1);
  return first === undefined
    ? []
    : [
        {
          seq: first.seq,
          at: first.at,
          source: 'record_outcome',
          memberId: first.nodeId,
        },
      ];
}
