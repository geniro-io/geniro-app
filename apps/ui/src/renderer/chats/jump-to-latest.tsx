import { ArrowDown, TriangleAlert, WifiOff } from 'lucide-react';
import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { TAIL_BAND_SLOT } from './reading-surface';

/** The open thread's rows on screen may lag the daemon's. */
export interface TailCatchUp {
  runId: string;
  phase: 'loading' | 'failed' | 'offline';
  quiet?: boolean;
}

const LABELS: Record<TailCatchUp['phase'], string> = {
  loading: 'Loading newest…',
  failed: 'Newest didn’t load',
  offline: 'Not connected',
};

/** The air the pill keeps to each edge of the transcript it hangs over. */
const PILL_AIR_PX = 12;

/**
 * Whether the transcript is a strip too short to hold `pill`, which would then
 * lie on the chat's header, or one whose larger half a phone's band would take.
 */
function useShortTranscript(
  endRef: RefObject<HTMLElement | null> | undefined,
  pillRef: RefObject<HTMLElement | null>,
  bandRef: RefObject<HTMLElement | null>,
): boolean {
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const scroller = endRef?.current?.parentElement;
    const pill = pillRef.current;
    if (!scroller || pill === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      const room = scroller.clientHeight;
      const needed = Math.max(
        pill.offsetHeight + 2 * PILL_AIR_PX,
        2 * (bandRef.current?.offsetHeight ?? 0),
      );
      setShort(room > 0 && room < needed);
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [endRef, pillRef, bandRef]);
  return short;
}

/**
 * The transcript's one floating pill: the jump to the latest message while the
 * reader is above the tail, and whether the newest rows are still being read.
 *
 * It hangs over the transcript's bottom edge from a zero-height row, so
 * nothing it shows or hides resizes the transcript under the reader. Both
 * halves share one pill, centred in the column, so they can never cover each
 * other. On a phone, where the pill is as tall as a row, the jump stands on a
 * band of its own across the transcript's foot, so rows end above it instead of
 * running under it. Over a strip a tall docked card leaves, the jump gives way
 * and what is said of the newest rows stands on the strip's edge.
 */
export function JumpToLatest({
  visible: offered,
  onJump,
  endRef,
  count = 0,
  catchUp = null,
  onRetry,
  className,
}: {
  visible: boolean;
  onJump: () => void;
  /** The sentinel at the transcript's end; its parent is the scroller. */
  endRef?: RefObject<HTMLElement | null>;
  /** Messages that arrived while the reader was above the tail. */
  count?: number;
  catchUp?: TailCatchUp | null;
  onRetry?: () => void;
  className?: string;
}): React.JSX.Element {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const bandRef = useRef<HTMLDivElement | null>(null);
  const short = useShortTranscript(endRef, pillRef, bandRef);
  const visible = offered && !short;
  const shown = visible || catchUp !== null;
  const loadingOnly = !visible && catchUp?.phase === 'loading';
  return (
    <div
      data-slot="jump-to-latest-row"
      className={cn(
        'pointer-events-none relative z-10 h-0 w-full overflow-visible',
        className,
      )}>
      <div
        ref={bandRef}
        data-slot={TAIL_BAND_SLOT}
        data-shown={visible ? '' : undefined}
        className={cn(
          'absolute inset-x-0 bottom-0 h-[50px] bg-background sm:hidden',
          visible ? 'pointer-events-auto' : 'invisible',
        )}
      />
      <div
        ref={pillRef}
        data-slot="tail-pill"
        aria-hidden={!shown}
        className={cn(
          'absolute left-1/2 flex h-[28px] max-w-[calc(100%-24px)] -translate-x-1/2 items-center overflow-hidden rounded-full border border-border/60 bg-card text-[12px] whitespace-nowrap text-foreground shadow-panel-lg transition-opacity duration-fast max-sm:bottom-0 max-sm:h-[46px]',
          short ? 'bottom-0' : 'bottom-3',
          shown ? 'pointer-events-auto opacity-100' : 'opacity-0',
          loadingOnly && 'animate-fade-in-late',
        )}>
        <button
          type="button"
          data-slot="jump-to-latest"
          aria-label="Jump to the latest message"
          title="Jump to the latest message"
          aria-hidden={!visible}
          tabIndex={visible ? 0 : -1}
          onClick={onJump}
          className={cn(
            'flex h-full shrink-0 cursor-pointer items-center gap-1.5 pr-3 pl-[9px] text-[12px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset',
            catchUp === null && 'rounded-full',
            !visible && 'hidden',
          )}>
          <ArrowDown className="size-3.5 shrink-0" />
          <span>Latest</span>
          {count > 0 ? (
            <span className="font-normal text-muted-foreground">
              · {count} new
            </span>
          ) : null}
        </button>
        {visible && catchUp !== null ? (
          <span aria-hidden className="h-3.5 w-px shrink-0 bg-border" />
        ) : null}
        <span
          role="status"
          data-slot="tail-catch-up"
          className={cn(
            'flex min-w-0 items-center gap-[6px]',
            catchUp !== null && 'pr-3 pl-[10px]',
            catchUp !== null && catchUp.phase !== 'loading' && 'pr-[3px]',
            visible && catchUp?.phase === 'loading' && 'animate-fade-in-late',
          )}>
          {catchUp === null ? null : (
            <>
              {catchUp.phase === 'loading' ? (
                <Spinner />
              ) : catchUp.phase === 'offline' ? (
                <WifiOff className="size-3 shrink-0 text-destructive" />
              ) : (
                <TriangleAlert className="size-3 shrink-0 text-destructive" />
              )}
              <span className="truncate text-muted-foreground">
                {LABELS[catchUp.phase]}
              </span>
              {catchUp.phase === 'loading' || onRetry === undefined ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-[22px] shrink-0 rounded-full px-[8px] text-[12px] max-sm:h-touch"
                  onClick={onRetry}>
                  Retry
                </Button>
              )}
            </>
          )}
        </span>
      </div>
    </div>
  );
}
