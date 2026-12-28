import type React from 'react';

import { redactSecrets } from '../redact-secrets';
import { CopyButton } from './copy-button';
import {
  PHONE_TEXT_REACH_CLASS,
  PHONE_TOUCH_REACH_CLASS,
} from './ui/touch-reach';
import { cn } from './ui/utils';

/**
 * "Details" beside a plain sentence: it opens the technical text behind it. On
 * a phone its press box is padded to a finger, so the ring is drawn round the
 * words alone.
 */
export function DetailsToggle({
  open,
  className,
  ...props
}: React.ComponentProps<'button'> & { open: boolean }): React.JSX.Element {
  return (
    <button
      type="button"
      aria-expanded={open}
      // The app gives every button its own 15px type; this one sits in a
      // sentence, so it takes the sentence's and keeps its line height.
      className={cn(
        'cursor-pointer text-muted-foreground underline underline-offset-2 [font:inherit] is-hover:text-foreground sm:focus-outline max-sm:focus-outline-label',
        PHONE_TEXT_REACH_CLASS,
        className,
      )}
      {...props}>
      <span className="max-sm:-mx-[2px] max-sm:px-[2px]">
        {open ? 'Hide details' : 'Details'}
      </span>
    </button>
  );
}

/** The technical text behind a sentence, selectable, with a press that copies it, what looks like a key taken out of the copy. */
export function CopyableDetails({
  text,
  slot,
  textClassName,
  copyClassName,
}: {
  text: string;
  slot?: string;
  textClassName?: string;
  copyClassName?: string;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-start gap-1">
      <p
        data-slot={slot}
        className={cn(
          'type-mono min-w-0 flex-1 break-words whitespace-pre-wrap text-muted-foreground',
          textClassName,
        )}>
        {text}
      </p>
      <CopyButton
        text={redactSecrets(text)}
        label="Copy details"
        className={cn(
          'size-5 shrink-0',
          PHONE_TOUCH_REACH_CLASS,
          copyClassName,
        )}
      />
    </div>
  );
}

/**
 * A failure's own words in a mono box that wraps inside it: the reason a start
 * failed, the message and stack of a crashed screen. Neutral rather than
 * tinted: the heading above it carries the failure, and the words stay as
 * readable as the rest of the page. A long text scrolls inside the box.
 */
export function ErrorDetails({
  text,
  className,
}: {
  text: string;
  className?: string;
}): React.JSX.Element {
  return (
    <pre
      data-slot="error-details"
      className={cn(
        'max-h-48 min-w-0 overflow-auto rounded-lg bg-card px-[12px] py-[10px] text-left font-mono text-[12px] leading-[1.5] text-muted-foreground break-words whitespace-pre-wrap',
        className,
      )}>
      {text}
    </pre>
  );
}
