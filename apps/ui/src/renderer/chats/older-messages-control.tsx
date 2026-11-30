import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { TranscriptDivider } from './transcript-divider';

/**
 * "Load earlier messages", or the spinner standing in for it while a page
 * loads — the transcript's and an opened call card's alike, and the sidebar's
 * paged listing under its own words. Drawn as a transcript divider.
 *
 * A FIXED height: the button and the spinner differ by 8px, and a page load
 * must not shift the reader.
 */
export function OlderMessagesControl({
  loading,
  onLoad,
  slot,
  className,
  label = 'Load earlier messages',
  loadingLabel = 'Loading earlier messages…',
}: {
  loading: boolean;
  onLoad: () => void;
  /** The wrapper's `data-slot`; the button's is `<slot>-load`. */
  slot: string;
  className?: string;
  label?: string;
  loadingLabel?: string;
}): React.JSX.Element {
  return (
    <TranscriptDivider
      data-slot={slot}
      className={cn('h-8 shrink-0', className)}>
      {loading ? (
        <span className="flex items-center gap-1.5">
          <Spinner />
          {loadingLabel}
        </span>
      ) : (
        <button
          type="button"
          data-slot={`${slot}-load`}
          className="cursor-pointer rounded-sm text-hint outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={onLoad}>
          {label}
        </button>
      )}
    </TranscriptDivider>
  );
}
