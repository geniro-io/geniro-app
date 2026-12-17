import type { Run } from '../../runs/entity/run.entity';
import { readRunPullRequests } from './pull-request-capture';
import type { RunPullRequestRow } from './team-note-sheet';

/** The pull requests a run opened, then the ones its agents touched. */
export function runPullRequestRows(
  run: Pick<Run, 'pullRequests' | 'touchedPullRequests'> | null,
): RunPullRequestRow[] {
  return [
    ...readRunPullRequests(run?.pullRequests).map((row) => ({
      ...row,
      opened: true,
    })),
    ...readRunPullRequests(run?.touchedPullRequests).map((row) => ({
      ...row,
      opened: false,
    })),
  ];
}
