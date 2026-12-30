import { Link2, RefreshCw } from 'lucide-react';

import { Button } from '../components/ui/button';
import { ageWords } from './due-date';

/** Over the board's list: how many of the tasks on show are linked to a tracker, how old their text is, and the press that reads it again. */
export function LinkedStrip({
  count,
  oldestReadAt,
  busy,
  onRefresh,
}: {
  count: number;
  oldestReadAt: string;
  busy: boolean;
  onRefresh: () => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="linked-strip"
      className="flex h-[36px] shrink-0 items-center gap-[8px] pr-[13px] pl-[24px] text-[12.5px] text-muted-foreground max-sm:h-[44px] max-sm:pr-[8px] max-sm:pl-[16px] max-sm:text-[14px]">
      <Link2 className="size-[14px] shrink-0" aria-hidden />
      <span className="min-w-0 truncate tabular-nums">
        {count} linked ·{' '}
        <time dateTime={oldestReadAt} title="How old the oldest of them is">
          {ageWords(oldestReadAt)}
        </time>
      </span>
      <Button
        variant="ghost"
        size="sm"
        busy={busy}
        className="ml-auto"
        onClick={onRefresh}>
        <RefreshCw aria-hidden />
        Refresh
      </Button>
    </div>
  );
}
