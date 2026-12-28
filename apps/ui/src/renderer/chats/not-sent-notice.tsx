import { TriangleAlert } from 'lucide-react';

import { Button } from '../components/ui/button';
import type { ResendState } from './not-sent-messages';

/**
 * The line under a user message the agent never received — its turn ended
 * before the agent took it, or its CLI refused it — with the one thing the
 * user can do, until the message has been sent again.
 */
export function NotSentNotice({
  reason,
  again = null,
  onResend,
}: {
  /** What the CLI said refusing it; null when its turn simply ended first. */
  reason: string | null;
  /** Null while nobody has sent it again. */
  again?: ResendState | null;
  /** Absent where this surface cannot send: the line still says what happened. */
  onResend: (() => void) | null;
}): React.JSX.Element {
  return (
    <div
      data-slot="not-sent-notice"
      className="mt-px flex max-w-full items-center gap-[7px] text-[12px] text-muted-foreground">
      {again === null ? (
        <TriangleAlert
          aria-hidden
          className="size-3.5 shrink-0 text-destructive"
        />
      ) : null}
      <span className="min-w-0 wrap-anywhere">{noticeText(reason, again)}</span>
      {onResend !== null && again === null ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-[12px] text-foreground underline decoration-hint underline-offset-[3px]"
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
        : `Not sent — the agent refused it (${reason})`;
  }
}
