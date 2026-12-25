import { PlugZap, RefreshCw } from 'lucide-react';

import type { DaemonMigration } from '../../shared/contracts';
import { CopyButton } from './copy-button';
import { ErrorDetails } from './error-details';
import { Logo } from './logo';
import { Button } from './ui/button';
import { ProgressBar } from './ui/progress-bar';
import { Row } from './ui/row';
import { cn } from './ui/utils';
import { useSecondNow } from './use-second-tick';

/** After this long the wait is counted out loud, so a slow start reads as working. */
const SHOW_ELAPSED_AFTER_MS = 4_000;

/** After this long the screen says why a start can be slow. */
const EXPLAIN_AFTER_MS = 12_000;

/**
 * What the window shows until the local engine first answers, and — when it
 * could not be started — why, with the way back.
 *
 * A start is not an error, so nothing is red until the supervisor has actually
 * given up (`reason`). The clock counts from `since`, the moment the shell
 * began waiting, so a re-render never restarts it. The explanation below the
 * detail line has its two lines reserved from the first frame: it fades in
 * when the wait runs long, and nothing above or below it moves.
 */
export function StartupScreen({
  since,
  reason = null,
  unreachable = false,
  migrating = null,
  onRetry,
  className,
}: {
  /** When the wait began (epoch ms). */
  since: number;
  /** The supervisor's own words for why the start failed; null while starting. */
  reason?: string | null;
  /** `reason` is why a paired device got no answer from its Mac, not why a start failed. */
  unreachable?: boolean;
  /** The data migration the starting engine is running; null for an ordinary start. */
  migrating?: DaemonMigration | null;
  /** Starts again; the caller puts the screen back in its starting state. */
  onRetry?: () => void;
  className?: string;
}): React.JSX.Element {
  const failed = reason !== null;
  const now = useSecondNow(!failed);
  const elapsedMs = Math.max(0, now - since);
  const title = migrating ? 'Updating your data…' : 'Starting Geniro';
  const detail = migrating
    ? migrating.of > 1
      ? `Step ${migrating.step} of ${migrating.of}`
      : 'Bringing your data up to this version'
    : 'Opening your chats and teams';
  // A migration of known length fills its line by step; anything else moves.
  const fraction =
    migrating && migrating.of > 1 ? migrating.step / migrating.of : null;

  return (
    <div
      data-slot="startup-screen"
      data-state={failed ? 'failed' : 'starting'}
      // `status`, not `alert`: the starting phase is a standing condition, and
      // a failure that interrupts on every Retry would re-announce itself.
      role="status"
      aria-live="polite"
      className={cn(
        'flex h-full min-h-0 flex-col items-center justify-center px-[24px] py-[40px] text-center',
        className,
      )}>
      <div className="flex w-full max-w-[360px] flex-col items-center">
        <Logo size="hero" className="h-[46px] max-w-full opacity-90" />
        {reason === null ? (
          <>
            <ProgressBar
              fraction={fraction}
              label={title}
              className="mt-[28px] h-[3px] w-[192px] rounded-full"
            />
            <p className="mt-[18px] text-sm font-medium text-foreground">
              {title}
            </p>
            <p className="mt-[4px] min-h-[1lh] text-[12px] text-muted-foreground tabular-nums">
              {elapsedMs >= SHOW_ELAPSED_AFTER_MS
                ? `${detail} · ${Math.floor(elapsedMs / 1000)}s`
                : detail}
            </p>
            <p
              className={cn(
                'mt-[24px] min-h-[2lh] max-w-[300px] text-[12px] leading-relaxed text-muted-foreground transition-opacity duration-base',
                elapsedMs >= EXPLAIN_AFTER_MS ? 'opacity-100' : 'opacity-0',
              )}
              aria-hidden={elapsedMs < EXPLAIN_AFTER_MS}>
              {migrating
                ? 'This runs once, on the first launch of a new version. Keep Geniro open until it finishes.'
                : 'Still working. A large history takes longer to open, most of all on the first launch after a restart.'}
            </p>
          </>
        ) : (
          <>
            <Row gap={2} className="mt-[32px] font-medium text-foreground">
              <PlugZap
                aria-hidden="true"
                className="size-[14px] shrink-0 text-destructive"
              />
              <span className="text-sm">
                {unreachable
                  ? 'No answer from your Mac'
                  : 'The local engine didn’t start'}
              </span>
            </Row>
            <p className="mt-[8px] text-sm leading-relaxed text-muted-foreground">
              {unreachable
                ? 'Everything here comes from it. Geniro tries again when this device is back online.'
                : 'Everything in Geniro runs through it, so nothing can load until it does.'}
            </p>
            {/* The reason carries a pid, a path or a port, so it wraps. */}
            <ErrorDetails text={reason} className="mt-[14px] w-full" />
            <Row gap={2} className="mt-[14px]">
              {onRetry ? (
                <Button type="button" className="gap-[6px]" onClick={onRetry}>
                  <RefreshCw aria-hidden="true" className="size-[12px]" />
                  Retry
                </Button>
              ) : null}
              <CopyButton text={reason} label="Copy details" showLabel />
            </Row>
          </>
        )}
      </div>
    </div>
  );
}
