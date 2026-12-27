import { CircleAlert, TriangleAlert, X } from 'lucide-react';
import * as React from 'react';

import { readableDaemonError } from '../daemon-api';
import { CopyableDetails, DetailsToggle } from './error-details';
import { ErrorText } from './error-text';
import { Button } from './ui/button';
import {
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from './ui/touch-reach';
import { cn } from './ui/utils';

/**
 * How loudly the strip speaks.
 *
 * `warning` exists because not everything the app has to say in this shape is a
 * failure: a guard that refused to switch branch over uncommitted work is the
 * app doing its job on a tree the user is mid-edit in. Same strip, same
 * dismiss, same place; only the tone, the glyph and the close word differ.
 */
export type BannerTone = 'error' | 'warning';

const SLASH_COMMAND =
  /(^|[^\w/:.~-])(\/[A-Za-z0-9](?:[\w:.-]*[A-Za-z0-9_])?)(?![\w/-]|[:.]\w)/g;

const WHOLE_COMMAND_MAX = 32;

/** A slash command that fits a phone line moves to the next line whole instead of splitting at its hyphen; a longer one wraps as plain text. */
function withCommandsWhole(message: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const match of message.matchAll(SLASH_COMMAND)) {
    const command = match[2]!;
    if (command.length > WHOLE_COMMAND_MAX) {
      continue;
    }
    const at = match.index + match[1]!.length;
    parts.push(message.slice(from, at));
    parts.push(
      <span
        key={at}
        data-slot="banner-command"
        className="inline-block max-w-full [overflow-wrap:anywhere]">
        {command}
      </span>,
    );
    from = at + command.length;
  }
  if (from === 0) {
    return message;
  }
  parts.push(message.slice(from));
  return parts;
}

/**
 * A dismissible error strip: the message, an optional recovery action, and a
 * close button.
 *
 * {@link ErrorText} alone is the right shape for a form field, where the error
 * clears itself the moment the input changes. A strip pinned to a screen is
 * not: nothing the user can type clears "could not load the team", so
 * without a close control the failure sits on screen for the rest of the
 * session.
 *
 * `action` is for the case where the app knows a way out of the failure and can
 * offer it in place, instead of describing a dead end.
 */
export function ErrorBanner({
  message,
  tone = 'error',
  action = null,
  icon,
  detail = null,
  announce = 'alert',
  size = 'default',
  fullDismissReach = false,
  onDismiss,
  className,
  ...rest
}: {
  message: string;
  /** Defaults to `error`, so every existing caller is unchanged. */
  tone?: BannerTone;
  /** A recovery control rendered before the close button, e.g. a delete. */
  action?: React.ReactNode;
  /** A glyph ahead of the message. Left out, the tone's own glyph stands. */
  icon?: React.ReactNode;
  /** The technical text behind a plain message, shown on a Details press. */
  detail?: string | null;
  /**
   * How a screen reader hears the message. `alert` interrupts, which is right
   * for a failure that just happened; `status` waits its turn, which is right
   * for a notice whose text keeps moving (a countdown would otherwise be
   * re-announced on every tick, over whatever the user was listening to).
   */
  announce?: 'alert' | 'status';
  /**
   * `sm` is the compact strip for a notice that sits INSIDE another control
   * (the composer's cache warning) rather than across a screen.
   */
  size?: 'default' | 'sm';
  fullDismissReach?: boolean;
  /** Left out where closing the strip would lose something, so its action says what. */
  onDismiss?: () => void;
  className?: string;
} & Omit<
  React.ComponentProps<'div'>,
  'children' | 'className' | 'role'
>): React.JSX.Element {
  const warning = tone === 'warning';
  const sm = size === 'sm';
  const [detailOpen, setDetailOpen] = React.useState(false);
  const text = cn(
    'min-w-0 break-words text-foreground',
    sm ? 'text-xs leading-4' : 'text-[13px] leading-5',
  );
  const Glyph = warning ? TriangleAlert : CircleAlert;
  // Every piece is one line tall and centres on it, so a wrapped message
  // leaves the glyph and the controls on its first line.
  const slot = cn(
    'flex shrink-0 items-center justify-center',
    sm ? 'h-4' : 'h-5',
  );
  return (
    <div
      {...rest}
      data-tone={tone}
      className={cn(
        'flex items-start rounded-lg',
        sm ? 'gap-1.5 py-1.5 pl-2.5 pr-1.5' : 'gap-2.5 py-2.5 pl-3.5 pr-2.5',
        warning ? 'bg-attention-soft' : 'bg-destructive-soft',
        className,
      )}>
      <span
        aria-hidden
        className={cn(
          slot,
          sm ? '[&>svg]:size-3.5' : '[&>svg]:size-4',
          warning ? 'text-attention' : 'text-destructive',
        )}>
        {icon ?? <Glyph />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <ErrorText role={announce} className={text}>
          {withCommandsWhole(readableDaemonError(message))}
          {detail === null ? null : (
            <>
              {' '}
              <DetailsToggle
                data-slot="error-banner-details"
                open={detailOpen}
                onClick={() => setDetailOpen((open) => !open)}
              />
            </>
          )}
        </ErrorText>
        {detail !== null && detailOpen ? (
          <CopyableDetails
            text={detail}
            slot="error-banner-detail"
            textClassName={cn(text, 'text-muted-foreground')}
            copyClassName={sm ? 'size-4' : 'size-5'}
          />
        ) : null}
      </div>
      {action !== null ? <span className={slot}>{action}</span> : null}
      {onDismiss === undefined ? null : (
        <span className={slot}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={
              sm
                ? cn(
                    '-mx-[calc((24px-1.25rem)/2)] size-[24px] focus-visible:outline-offset-[-2px]',
                    fullDismissReach
                      ? PHONE_TOUCH_REACH_CLASS
                      : PHONE_TOUCH_REACH_TALL_CLASS,
                  )
                : cn('size-6', PHONE_TOUCH_REACH_CLASS)
            }
            // The accessible name follows the tone: "Dismiss error" on a strip that
            // reports no error is the kind of small lie a screen-reader user has no
            // way to check.
            aria-label={warning ? 'Dismiss warning' : 'Dismiss error'}
            title="Dismiss"
            onClick={onDismiss}>
            <X className={sm ? 'size-3' : 'size-3.5'} />
          </Button>
        </span>
      )}
    </div>
  );
}
