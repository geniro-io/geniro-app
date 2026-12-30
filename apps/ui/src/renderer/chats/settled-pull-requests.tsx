import type { PullRequestRefResult } from '../../shared/contracts';
import { Button } from '../components/ui/button';
import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';

/** Whether a pull request is over: merged, or closed without merging. One not read yet is not. */
export function isSettledPullRequest(result: PullRequestRefResult): boolean {
  const state = result.pullRequest?.state;
  return state === 'merged' || state === 'closed';
}

/** What a fold of settled pull requests holds, and how many. */
export function settledPullRequestsLabel(
  settled: readonly PullRequestRefResult[],
): string {
  const merged = settled.some((row) => row.pullRequest?.state === 'merged');
  const closed = settled.some((row) => row.pullRequest?.state === 'closed');
  const word = !closed ? 'Merged' : merged ? 'Merged & closed' : 'Closed';
  return `${word} · ${settled.length}`;
}

/** The one line settled pull requests stand behind until it is pressed. */
export function SettledPullRequestsToggle({
  settled,
  open,
  onToggle,
  className,
}: {
  settled: readonly PullRequestRefResult[];
  open: boolean;
  onToggle: () => void;
  className?: string;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-slot="settled-pull-requests"
      aria-expanded={open}
      className={cn(
        'w-fit gap-1 px-1 text-xs text-muted-foreground max-sm:text-[13px]',
        className,
      )}
      onClick={onToggle}>
      <FoldChevron open={open} className="size-3" />
      {settledPullRequestsLabel(settled)}
    </Button>
  );
}
