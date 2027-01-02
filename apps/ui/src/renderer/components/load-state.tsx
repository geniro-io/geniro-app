import * as React from 'react';

import { readableDaemonError } from '../daemon-api';
import { EmptyState } from './empty-state';
import { CopyableDetails, DetailsToggle } from './error-details';
import { Button } from './ui/button';
import {
  resumeRetryFocus,
  useFocusHandOff,
  waitOnRetryFocus,
} from './ui/return-focus';
import { Spinner } from './ui/spinner';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/** How long a first read may take before its loader says it is a long one. */
export const SLOW_LOAD_MS = 12_000;

/**
 * What a pane draws before its first answer: the spinner and words naming what
 * loads. It is in the DOM at once but fades in late, so an answer that comes
 * back within a frame or two never flashes it.
 */
export function LoadingState({
  className,
  children,
  slow,
  ...props
}: React.ComponentProps<'div'> & {
  /** The words that take over once the wait runs long, counted from when the loader was drawn. */
  slow?: React.ReactNode;
}): React.JSX.Element {
  const [waitedLong, setWaitedLong] = React.useState(false);
  const counts = slow !== undefined;
  React.useEffect(() => {
    if (!counts) {
      return;
    }
    const timer = setTimeout(() => setWaitedLong(true), SLOW_LOAD_MS);
    return () => clearTimeout(timer);
  }, [counts]);
  return (
    <div
      role="status"
      data-slot="loading-state"
      className={cn(
        'flex h-full animate-fade-in-late items-center justify-center gap-[8px] p-[24px] text-center text-sm text-muted-foreground',
        className,
      )}
      {...props}>
      <Spinner className="size-[14px]" />
      <span>{waitedLong ? slow : children}</span>
    </div>
  );
}

/**
 * Asks again. The read draws its loader while it runs, which removes this
 * button, so a press by the keyboard user is remembered and the Retry of a
 * repeated failure takes focus back.
 */
function RetryButton({
  what,
  onRetry,
  className,
}: {
  what: string;
  onRetry: () => void;
  className: string;
}): React.JSX.Element {
  const ref = React.useRef<HTMLButtonElement | null>(null);
  React.useLayoutEffect(() => {
    resumeRetryFocus(what, ref.current);
  }, [what]);
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="sm"
      className={className}
      onClick={(event) => {
        if (document.activeElement === event.currentTarget) {
          waitOnRetryFocus(what);
        }
        onRetry();
      }}>
      Retry
    </Button>
  );
}

/**
 * A first read that failed: a sentence naming what did not load, the daemon's
 * own reason under it in small text, and a way to ask again. `inline` puts the
 * three on one line, for a read inside a row, a card or a list.
 */
export function LoadFailed({
  className,
  what,
  title = `Couldn’t load ${what}.`,
  message = '',
  technical = null,
  onRetry,
  layout = 'block',
  ...props
}: Omit<React.ComponentProps<'div'>, 'children' | 'title'> & {
  what: string;
  /** Said instead, where nothing is wrong with the thing itself. */
  title?: string;
  message?: string;
  /** The text behind the reason, opened by a Details press (block layout). */
  technical?: string | null;
  onRetry?: () => void;
  layout?: 'block' | 'inline';
}): React.JSX.Element {
  const [technicalOpen, setTechnicalOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  useFocusHandOff(rootRef);
  const detail = readableDaemonError(message).trim();
  // Wide enough that the longer "Hide details" stays on the sentence's line.
  const textWidth = technical === null ? 'max-w-[420px]' : 'max-w-[520px]';
  if (layout === 'inline') {
    return (
      <div
        ref={rootRef}
        role="alert"
        data-slot="load-failed"
        className={cn(
          'flex min-w-0 flex-wrap items-center gap-x-[6px] gap-y-[2px] text-[12px] text-muted-foreground',
          className,
        )}
        {...props}>
        <span data-slot="load-failed-title" className="text-foreground">
          {title}
        </span>
        {detail === '' ? null : (
          <span data-slot="load-failed-detail" className="min-w-0 break-words">
            {detail}
          </span>
        )}
        {onRetry === undefined ? null : (
          <RetryButton
            what={what}
            onRetry={onRetry}
            className={cn(
              'h-[24px] px-[8px] text-[12px]',
              PHONE_TOUCH_REACH_CLASS,
            )}
          />
        )}
      </div>
    );
  }
  return (
    <div
      ref={rootRef}
      role="alert"
      data-slot="load-failed"
      className={cn(
        'flex h-full flex-col items-center justify-center gap-[6px] p-[24px] text-center',
        className,
      )}
      {...props}>
      <p
        data-slot="load-failed-title"
        className="text-[13px] font-medium text-foreground">
        {title}
      </p>
      {detail === '' ? null : (
        <p
          data-slot="load-failed-detail"
          className={cn(
            'w-full text-[12px] break-words text-muted-foreground',
            textWidth,
          )}>
          {detail}
          {technical === null ? null : (
            <>
              {' '}
              <DetailsToggle
                open={technicalOpen}
                onClick={() => setTechnicalOpen((open) => !open)}
              />
            </>
          )}
        </p>
      )}
      {technical !== null && technicalOpen ? (
        <div className={cn('w-full text-left', textWidth)}>
          <CopyableDetails text={technical} textClassName="text-[12px]" />
        </div>
      ) : null}
      {onRetry === undefined ? null : (
        <RetryButton
          what={what}
          onRetry={onRetry}
          className={PHONE_TOUCH_REACH_CLASS}
        />
      )}
    </div>
  );
}

function isEmptyList(data: unknown): boolean {
  return Array.isArray(data) && data.length === 0;
}

/**
 * The one gate between a read and what it draws. Until the first answer: the
 * loader. A first read that failed: the error with Retry. Once data is here it
 * stays drawn, through a re-read and a re-read that fails (the screen's own
 * banner says so), and the empty state shows only for data that came back empty.
 */
export function DataState<T>({
  data,
  what,
  error = null,
  loading,
  onRetry,
  isEmpty = isEmptyList,
  empty,
  children,
}: {
  data: T | null;
  what: string;
  error?: string | null;
  loading: React.ReactNode;
  onRetry?: () => void;
  isEmpty?: (data: T) => boolean;
  empty?: React.ReactNode;
  children: (data: T) => React.ReactNode;
}): React.JSX.Element {
  if (data !== null) {
    if (empty !== undefined && isEmpty(data)) {
      return (
        <>
          {typeof empty === 'string' ? <EmptyState>{empty}</EmptyState> : empty}
        </>
      );
    }
    return <>{children(data)}</>;
  }
  if (error !== null) {
    return (
      <LoadFailed
        what={what}
        message={error}
        {...(onRetry === undefined ? {} : { onRetry })}
      />
    );
  }
  return (
    <>
      {typeof loading === 'string' ? (
        <LoadingState>{loading}</LoadingState>
      ) : (
        loading
      )}
    </>
  );
}
