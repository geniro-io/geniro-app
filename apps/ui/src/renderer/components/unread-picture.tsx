import { ImageOff, Server } from 'lucide-react';
import { useRef } from 'react';

import { useStoredOn } from './stored-on';
import { useFocusHandOff } from './ui/return-focus';
import { Spinner } from './ui/spinner';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/** What a box draws in place of a picture that could not be read: the mark, words of its own, Retry. */
export function UnreadPictureFace({
  busy = false,
  retry = true,
  stored = false,
  className,
  children,
}: {
  busy?: boolean;
  retry?: boolean;
  /** Nothing is wrong with it: its machine does not answer. */
  stored?: boolean;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'flex size-full min-w-0 flex-col rounded-[inherit] items-center justify-center gap-[2px] px-[4px] text-center text-[12px] leading-[16px] text-foreground',
        stored ? 'bg-muted' : 'bg-destructive-soft',
        className,
      )}>
      {busy ? (
        <Spinner className="size-[16px] shrink-0" />
      ) : stored ? (
        <Server
          aria-hidden="true"
          className="size-[16px] shrink-0 text-muted-foreground"
        />
      ) : (
        <ImageOff
          aria-hidden="true"
          className="size-[16px] shrink-0 text-destructive"
        />
      )}
      {children}
      {retry ? (
        <span className="font-medium underline underline-offset-2">Retry</span>
      ) : null}
    </span>
  );
}

/** A picture that could not be read, filling the picture's own box: the whole box is its Retry. */
export function UnreadPicture({
  what,
  busy,
  onRetry,
  iconOnly = false,
  quiet = false,
  className,
  children,
}: {
  /** The picture's name in the button's own, as a sentence starts. */
  what: string;
  busy: boolean;
  onRetry: () => void;
  /** For a box too small for the word. */
  iconOnly?: boolean;
  /** For a box as wide as the text, where the red fill would shout: the mark alone is red. */
  quiet?: boolean;
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement | null>(null);
  useFocusHandOff(ref);
  const storedOn = useStoredOn();
  const label =
    storedOn === null
      ? `${what} could not be read. Retry`
      : `${what}: ${storedOn}. Retry`;
  return (
    <button
      ref={ref}
      type="button"
      data-slot="unread-picture"
      aria-label={label}
      title={label}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onRetry}
      className={cn(
        'block cursor-pointer focus-outline-inset',
        iconOnly && PHONE_TOUCH_REACH_CLASS,
        className,
      )}>
      <UnreadPictureFace
        busy={busy}
        retry={!iconOnly}
        stored={storedOn !== null}
        className={
          quiet
            ? 'bg-transparent [@container(max-height:33px)]:flex-row [@container(max-height:33px)]:gap-[4px]'
            : undefined
        }>
        {storedOn === null ? (
          children
        ) : iconOnly ? null : (
          <span className="max-w-full truncate">{storedOn}</span>
        )}
      </UnreadPictureFace>
    </button>
  );
}
