import { Dialog } from '../components/ui/dialog';
import { RunWaterfallDialog, TIME_AND_COST } from './run-waterfall-dialog';
import type { WaterfallPeople } from './run-waterfall-people';
import type { RunWaterfallState } from './use-run-waterfall';

/**
 * Time and cost, opened from the chat's details. This wrapper owns the states
 * with nothing to draw (the first read still out, a failed read, a chat nothing
 * has run in): each says so in a small dialog rather than on an empty page.
 */
export function RunWaterfallPopup({
  open,
  onClose,
  state,
  onJump,
  subtitle,
  people,
}: {
  open: boolean;
  onClose: () => void;
  state: RunWaterfallState;
  /** Open a transcript row by seq — the full view's "Open in chat". */
  onJump?: (seq: number) => void;
  /** The chat's title, beside the full view's own. */
  subtitle?: string;
  people?: WaterfallPeople;
}): React.JSX.Element | null {
  const { data, loading, error } = state;
  if (error === null && data !== null && data.lanes.length > 0) {
    return (
      <RunWaterfallDialog
        open={open}
        onClose={onClose}
        data={data}
        onJump={onJump}
        subtitle={subtitle}
        people={people}
      />
    );
  }
  // A read that has not started yet (the popup's first frame, before the
  // owner's effect raises `loading`) is still a read on its way.
  const message =
    error ??
    (loading || data === null
      ? 'Reading what happened in this chat…'
      : 'Nothing has run in this chat yet.');
  return (
    <Dialog open={open} onClose={onClose} title={TIME_AND_COST}>
      <p className="text-[13px] text-muted-foreground max-sm:text-[15px]">
        {message}
      </p>
    </Dialog>
  );
}
