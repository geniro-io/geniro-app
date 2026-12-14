import { TriangleAlert, WifiOff } from 'lucide-react';

import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';

/** The open thread's rows on screen may lag the daemon's. */
export interface TailCatchUp {
  runId: string;
  phase: 'loading' | 'failed' | 'offline';
}

/**
 * Floats over the transcript's bottom edge, like the jump to the latest: rows
 * that come and go there would otherwise move the text being read.
 */
export function TailCatchUpStatus({
  catchUp,
  aside,
  onRetry,
  onShown,
}: {
  catchUp: TailCatchUp | null;
  /** The jump to the latest is up in the corner, so this sits to the left of it. */
  aside: boolean;
  onRetry: () => void;
  /** The pill is painted, once its late fade begins. */
  onShown: () => void;
}): React.JSX.Element {
  return (
    <div
      role="status"
      data-slot="tail-catch-up-row"
      className="pointer-events-none relative z-10 h-0 w-full overflow-visible">
      {catchUp === null ? null : (
        <div
          data-slot="tail-catch-up"
          onAnimationStart={(event) => {
            // The spinner's own frames bubble up here too.
            if (event.target === event.currentTarget) {
              onShown();
            }
          }}
          className={cn(
            'pointer-events-auto absolute flex h-[26px] w-max animate-fade-in-late items-center gap-[6px] rounded-full border border-border/60 bg-card px-[10px] text-[12px] whitespace-nowrap text-foreground shadow-panel-lg',
            // Aside, its centre sits on the round button's in the corner.
            aside
              ? 'bottom-[18px] left-3 max-w-[calc(100%-68px)]'
              : 'bottom-[-10px] left-1/2 max-w-[calc(100%-24px)] -translate-x-1/2',
            catchUp.phase !== 'loading' && 'pr-[2px] max-sm:h-[36px]',
            catchUp.phase !== 'loading' && aside && 'max-sm:bottom-[13px]',
          )}>
          {catchUp.phase === 'loading' ? (
            <Spinner />
          ) : catchUp.phase === 'offline' ? (
            <WifiOff className="size-3 shrink-0 text-destructive" />
          ) : (
            <TriangleAlert className="size-3 shrink-0 text-destructive" />
          )}
          <span className="truncate">{LABELS[catchUp.phase]}</span>
          {catchUp.phase === 'loading' ? null : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-[22px] shrink-0 rounded-full px-[8px] text-[12px] max-sm:h-[32px]"
              onClick={onRetry}>
              Retry
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const LABELS: Record<TailCatchUp['phase'], string> = {
  loading: 'Loading newest messages…',
  failed: 'Newest messages didn’t load',
  offline: 'Not connected · may be behind',
};
