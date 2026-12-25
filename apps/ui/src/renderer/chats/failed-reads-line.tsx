import { ErrorLine } from '../components/error-line';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import type { FailedRead } from './use-run-daemon-read';

/** Says which of a thread's lists could not be read, what is drawn being their last answer, with one Retry for all. It stands at the foot of its screen, so coming and going it moves no control above it. */
export function FailedReadsLine({
  reads,
  className,
}: {
  reads: readonly FailedRead[];
  className?: string;
}): React.JSX.Element | null {
  const [first] = reads;
  if (first === undefined) {
    return null;
  }
  const what = reads.map(({ label }) => label).join(', ');
  return (
    <div
      data-slot="failed-reads"
      className={cn(
        'flex shrink-0 items-center gap-2 border-t border-border px-3 py-1',
        className,
      )}>
      <ErrorLine
        text={`Could not read ${what} — ${first.error}`}
        className="flex-1"
        detailsSide="top"
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0"
        onClick={() => {
          for (const { retry } of reads) {
            retry();
          }
        }}>
        Retry
      </Button>
    </div>
  );
}
