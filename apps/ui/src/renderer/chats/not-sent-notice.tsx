import { TriangleAlert } from 'lucide-react';

import { Button } from '../components/ui/button';

/**
 * The line under a user message the agent never received — its turn ended
 * before the agent took it, or its CLI refused it — with the one thing the
 * user can do.
 */
export function NotSentNotice({
  reason,
  onResend,
}: {
  /** What the CLI said refusing it; null when its turn simply ended first. */
  reason: string | null;
  /** Absent where this surface cannot send: the line still says what happened. */
  onResend: (() => void) | null;
}): React.JSX.Element {
  return (
    <div
      data-slot="not-sent-notice"
      className="mt-px flex items-center gap-[7px] text-[12px] text-muted-foreground">
      <TriangleAlert
        aria-hidden
        className="size-3.5 shrink-0 text-destructive"
      />
      <span>
        {reason === null
          ? 'Not sent — the turn was stopped first'
          : `Not sent — the agent refused it (${reason})`}
      </span>
      {onResend !== null ? (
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
