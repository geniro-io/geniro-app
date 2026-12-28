import { TriangleAlert } from 'lucide-react';

import { Button } from '../components/ui/button';
import type { ResendState } from './not-sent-messages';

/**
 * The line under a user message the agent never received — its turn ended
 * before the agent took it, or could not start — with the one thing the
 * user can do, until the message has been sent again.
 */
export function NotSentNotice({
  reason,
  again = null,
  onResend,
}: {
  /** Why it could not be delivered; null when its turn simply ended first. */
  reason: string | null;
  /** Null while nobody has sent it again. */
  again?: ResendState | null;
  /** Absent where this surface cannot send: the line still says what happened. */
  onResend: (() => void) | null;
}): React.JSX.Element {
  return (
    <div
      data-slot="not-sent-notice"
      className="mt-px flex max-w-full items-start gap-[7px] text-[12px] text-muted-foreground">
      {again === null ? (
        <span aria-hidden className="flex h-[1lh] shrink-0 items-center">
          <TriangleAlert className="size-3.5 text-destructive" />
        </span>
      ) : null}
      <span className="min-w-0 wrap-anywhere">{noticeText(reason, again)}</span>
      {onResend !== null && again === null ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-[1lh] shrink-0 p-0 text-[12px] leading-[inherit] text-foreground underline decoration-hint underline-offset-[3px]"
          onClick={onResend}>
          Resend
        </Button>
      ) : null}
    </div>
  );
}

function noticeText(reason: string | null, again: ResendState | null): string {
  switch (again) {
    case 'sent':
      return 'Not sent at first — sent again below';
    case 'queued':
      return 'Not sent at first — waiting in the queue';
    case null:
      return reason === null
        ? 'Not sent — the turn was stopped first'
        : `Not sent — it could not be delivered (${reason})`;
  }
}
