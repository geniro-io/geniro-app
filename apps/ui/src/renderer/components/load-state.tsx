import * as React from 'react';

import { EmptyState } from './empty-state';
import { ErrorText } from './error-text';
import { Button } from './ui/button';
import { Spinner } from './ui/spinner';
import { cn } from './ui/utils';

/**
 * What a pane draws before its first answer: the spinner and words naming what
 * loads. It is in the DOM at once but fades in late, so an answer that comes
 * back within a frame or two never flashes it.
 */
export function LoadingState({
  className,
  children,
  ...props
}: React.ComponentProps<'div'>): React.JSX.Element {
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
      <span>{children}</span>
    </div>
  );
}

/** A first read that failed: why, and a way to ask again. */
export function LoadFailed({
  className,
  message,
  onRetry,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  message: string;
  onRetry?: () => void;
}): React.JSX.Element {
  return (
    <div
      data-slot="load-failed"
      className={cn(
        'flex h-full flex-col items-center justify-center gap-[8px] p-[24px] text-center',
        className,
      )}
      {...props}>
      <ErrorText className="max-w-[420px]">{message}</ErrorText>
      {onRetry === undefined ? null : (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          Retry
        </Button>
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
  error = null,
  loading,
  onRetry,
  isEmpty = isEmptyList,
  empty,
  children,
}: {
  data: T | null;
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
