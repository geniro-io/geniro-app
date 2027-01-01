import { TriangleAlert, WifiOff } from 'lucide-react';
import { useState } from 'react';

import type { DaemonMigration } from '../../shared/contracts';
import { ChatListOutline } from '../chats/chat-list-outline';
import { isRemoteRuntime } from '../remote/remote-session';
import { parseRoute } from '../routing';
import { FailureScreen } from './failure-screen';
import { Logo } from './logo';
import { ProgressBar } from './ui/progress-bar';
import { cn } from './ui/utils';
import { useNarrowViewport } from './use-narrow-viewport';
import { useSecondNow } from './use-second-tick';

/** After this long the wait is counted out loud, so a slow start reads as working. */
const SHOW_ELAPSED_AFTER_MS = 4_000;

/** After this long the screen says why a start can be slow. */
const EXPLAIN_AFTER_MS = 12_000;

const SLOW_START =
  'Taking longer than usual. A long history opens slowly right after a restart.';

/** Whether the address opens a chat straight away: the chat list is then the page under it. */
function opensChat(): boolean {
  const route = parseRoute(window.location.hash);
  return (
    route?.view === 'command-center' ||
    (route?.view === 'chats' && route.runId !== null)
  );
}

/**
 * What the window shows until the local engine first answers, and — when it
 * could not be started — why, with the way back.
 *
 * A start is not an error, so nothing is red until the supervisor has actually
 * given up (`reason`). The clock counts from `since`, the moment the shell
 * began waiting, so a re-render never restarts it. The explanation below the
 * detail line has its two lines reserved from the first frame: it fades in
 * when the wait runs long, and nothing above or below it moves.
 *
 * A phone that opens a chat straight away starts on the outline of the chat
 * list: the browser takes its picture as the chat covers it, and a swipe back
 * slides the chat off that picture.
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
  const narrow = useNarrowViewport();
  // Asked once: the shell writes its own address as it mounts.
  const [underChat] = useState(opensChat);
  const title = migrating ? 'Updating your data' : 'Opening your chats';
  const detail = migrating
    ? migrating.of > 1
      ? `Step ${migrating.step} of ${migrating.of}`
      : 'Bringing your data up to this version'
    : 'Starting Geniro';
  // A migration of known length fills its line by step; anything else moves.
  const fraction =
    migrating && migrating.of > 1 ? migrating.step / migrating.of : null;

  if (reason !== null) {
    return (
      <div
        data-slot="startup-screen"
        data-state="failed"
        role="status"
        aria-live="polite"
        className={cn('h-full min-h-0', className)}>
        {unreachable ? (
          <FailureScreen
            icon={WifiOff}
            tone="quiet"
            title="Your Mac isn’t answering"
            text="Is it on, awake and on the same Wi-Fi? Geniro keeps trying by itself."
            details={reason}
            action="Retry"
            onAction={onRetry}
          />
        ) : (
          <FailureScreen
            icon={TriangleAlert}
            title="Geniro couldn’t start"
            text="Your chats are safe. Press Retry to start it again."
            details={reason}
            action="Retry"
            onAction={onRetry}
          />
        )}
      </div>
    );
  }

  if (underChat && narrow && migrating === null && isRemoteRuntime()) {
    return (
      <ChatListOutline
        waiting={
          elapsedMs >= SHOW_ELAPSED_AFTER_MS
            ? `${title} · ${Math.floor(elapsedMs / 1000)}s`
            : null
        }
        explanation={elapsedMs >= EXPLAIN_AFTER_MS ? SLOW_START : null}
      />
    );
  }

  return (
    <div
      data-slot="startup-screen"
      data-state="starting"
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
        <ProgressBar
          fraction={fraction}
          label={title}
          className="mt-[28px] h-[3px] w-[192px] rounded-full"
        />
        <p className="mt-[18px] text-[14px] font-semibold text-foreground max-sm:text-[17px]">
          {title}
        </p>
        <p className="mt-[4px] min-h-[1lh] text-[12px] text-muted-foreground tabular-nums max-sm:text-[13px]">
          {elapsedMs >= SHOW_ELAPSED_AFTER_MS
            ? `${detail} · ${Math.floor(elapsedMs / 1000)}s`
            : detail}
        </p>
        <p
          className={cn(
            'mt-[24px] min-h-[2lh] max-w-[300px] text-[12px] leading-relaxed text-muted-foreground transition-opacity duration-base max-sm:text-[13px]',
            elapsedMs >= EXPLAIN_AFTER_MS ? 'opacity-100' : 'opacity-0',
          )}
          aria-hidden={elapsedMs < EXPLAIN_AFTER_MS}>
          {migrating
            ? 'This runs once, on the first launch of a new version. Keep Geniro open until it finishes.'
            : SLOW_START}
        </p>
      </div>
    </div>
  );
}

/** The startup screen before the shell is drawn: on a phone it stands where the shell, with its tab bar, will show it. */
export function StartupPage(
  props: React.ComponentProps<typeof StartupScreen>,
): React.JSX.Element {
  return (
    <div className="h-full bg-background max-sm:pb-tab-bar">
      <StartupScreen {...props} />
    </div>
  );
}
