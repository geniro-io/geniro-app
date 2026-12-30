import { useContext, useState } from 'react';

import { ErrorText } from '../components/error-text';
import { Button } from '../components/ui/button';
import { RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { useSecondNow } from '../components/use-second-tick';
import { waitedFor } from './agent-standing';
import { CallMessageChannelContext } from './call-message-box';
import type { CallStall } from './transcript-groups';
import { parsedAt } from './turn-duration';

/** On a phone the two presses share a line of their own at the touch height. */
const STRIP_BUTTON_CLASS =
  'max-sm:h-touch max-sm:flex-1 max-sm:rounded-[11px] max-sm:text-[15px]';

/**
 * What a stalled call's row says under its header: how long its agent has
 * printed nothing, in which command, and the two ways on. The presses stand
 * only where the open run can be reached ({@link CallMessageChannelContext}).
 */
export function StalledCallStrip({
  callId,
  calleeMemberId,
  callee,
  stall,
  className,
}: {
  callId: string;
  calleeMemberId: string | null;
  callee: string;
  stall: CallStall;
  className?: string;
}): React.JSX.Element {
  const now = useSecondNow(true);
  const channel = useContext(CallMessageChannelContext);
  const [pressed, setPressed] = useState<'resume' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const silentFor = waitedFor(parsedAt(stall.since), now);
  const inWhat = stall.doing === null ? '' : `, while ${stall.doing}`;
  const words = `No output${silentFor === null ? '' : ` for ${silentFor}`}${inWhat}`;
  const press = (choice: 'resume' | 'stop'): void => {
    if (channel === null || calleeMemberId === null) {
      return;
    }
    setPressed(choice);
    setError(null);
    channel
      .settleStall(
        { runId: channel.runId, memberId: calleeMemberId, callId },
        choice,
      )
      .catch((reason: unknown) => {
        setPressed(null);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
  };
  return (
    <div
      data-slot="stalled-call"
      className={cn(
        'flex min-w-0 flex-col gap-[4px] px-[12px] pb-[8px] text-[12px]',
        className,
      )}>
      <div className="flex min-w-0 items-center gap-[8px] max-sm:flex-wrap">
        <RowText
          data-slot="stalled-call-words"
          title={words}
          wrapOnPhone
          className="min-w-0 flex-1 text-attention tabular-nums max-sm:line-clamp-3 max-sm:basis-full">
          {words}
        </RowText>
        {channel === null || calleeMemberId === null ? null : (
          <>
            <Button
              variant="secondary"
              title={`Close ${callee}’s silent process and go on with this call in the same conversation, checking first what is already done`}
              busy={pressed === 'resume'}
              disabled={pressed !== null}
              onClick={() => press('resume')}
              className={STRIP_BUTTON_CLASS}>
              Resume
            </Button>
            <Button
              variant="destructive"
              title={`Stop this call. ${callee} is stopped and the agent that called it is told`}
              busy={pressed === 'stop'}
              disabled={pressed !== null}
              onClick={() => press('stop')}
              className={STRIP_BUTTON_CLASS}>
              Stop call
            </Button>
          </>
        )}
      </div>
      {error === null ? null : (
        <ErrorText className="text-[12px]">{error}</ErrorText>
      )}
    </div>
  );
}
