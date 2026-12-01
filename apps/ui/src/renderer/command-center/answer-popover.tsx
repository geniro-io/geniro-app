import { Fragment, useMemo } from 'react';

import { questionAttachmentSetOf } from '../chats/question-attachments-payload';
import { QuestionContextMessages } from '../chats/question-context-messages';
import { ErrorText } from '../components/error-text';
import { Popover } from '../components/ui/popover';
import { type AnswerRequest, RequestCard } from './request-card';
import type { OpenRequest } from './use-open-requests';

export interface AnswerPopoverProps {
  /** The node's Answer button, which the popover hangs from. */
  anchor: HTMLElement;
  /** Names the popover for assistive tech; the node or row it hangs from shows it. */
  title: string;
  /** The cards the thread waits on the user for; the popover is drawn only while there is one. */
  requests: readonly OpenRequest[];
  error: string | null;
  onAnswer: AnswerRequest;
  onClose: () => void;
}

/**
 * A graph node's waiting question or approval, answered where the user
 * pressed Answer: the thread's own card in a popover hung from the button,
 * answered the way the Needs you gallery answers it.
 */
export function AnswerPopover({
  anchor,
  title,
  requests,
  error,
  onAnswer,
  onClose,
}: AnswerPopoverProps): React.JSX.Element | null {
  const triggerRef = useMemo(() => ({ current: anchor }), [anchor]);
  if (requests.length === 0) {
    return null;
  }
  return (
    <Popover
      open
      onClose={onClose}
      triggerRef={triggerRef}
      anchor="viewport"
      side="bottom"
      align="start"
      label={`Answer ${title}`}
      className="w-[400px] max-w-[calc(100vw-16px)]">
      <div
        data-slot="answer-popover"
        className="flex max-h-[min(560px,calc(100vh-32px))] flex-col gap-[10px] overflow-y-auto p-[12px]">
        {error === null ? null : (
          <ErrorText className="rounded-md bg-destructive-soft px-[10px] py-[6px] text-[12px]">
            {error}
          </ErrorText>
        )}
        {requests.map((request) => (
          <Fragment key={request.requestId}>
            <QuestionContextMessages
              threadRunId={request.runId}
              threadRequestId={request.requestId}
              attachments={
                questionAttachmentSetOf(request.item.payload) ?? undefined
              }
            />
            <RequestCard request={request} onAnswer={onAnswer} />
          </Fragment>
        ))}
      </div>
    </Popover>
  );
}
