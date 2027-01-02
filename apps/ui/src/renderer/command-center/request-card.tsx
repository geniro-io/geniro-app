import { useContext } from 'react';

import { ApprovalCard } from '../chats/approval-card';
import { askedBackOf } from '../chats/asked-back-payload';
import { sendDtoOf } from '../chats/closed-answer';
import { ThreadFolderHost } from '../chats/thread-folder-host';
import { ThreadNamesAround } from '../chats/thread-names-around';
import { ThreadContextReaderContext } from '../chats/thread-question-context';
import { ThreadReplyContext } from '../chats/thread-reply';
import { ThreadRunBindings } from '../chats/thread-run-bindings';
import { payloadString } from '../chats/transcript-payload';
import { AnswerRefusalContext } from '../chats/use-question-answers';
import type { OpenRequest, OpenRequestsState } from './use-open-requests';

export type AnswerRequest = OpenRequestsState['answer'];

/**
 * One waiting card, the very one its thread pins above its composer, answered
 * the way the thread answers it; its pictures are read from the thread's run,
 * as they are in the thread. The pages the question attached are drawn by the
 * surface around it, above the thread's messages.
 */
export function RequestCard({
  request,
  onAnswer,
  headline,
  requester = null,
}: {
  request: OpenRequest;
  onAnswer: AnswerRequest;
  /** The gallery's title row: a question takes it in place of its own header, any other card above it. */
  headline?: React.ReactNode;
  /** Who asks, as the card names it; absent, "Agent". */
  requester?: string | null;
}): React.JSX.Element {
  const reader = useContext(ThreadContextReaderContext);
  const thread = useContext(ThreadReplyContext);
  const payload = request.item.payload as {
    input?: unknown;
    questions?: unknown;
    options?: unknown;
  } | null;
  const card = (
    <ApprovalCard
      headline={headline}
      requester={requester}
      toolName={payloadString(request.item.payload, 'toolName') ?? 'tool'}
      input={payload?.input ?? null}
      inputNote={payloadString(request.item.payload, 'inputNote')}
      questions={payload?.questions}
      options={payload?.options}
      requestId={request.requestId}
      cameBack={askedBackOf(payload)}
      threadTitle={payloadString(request.item.payload, 'threadTitle')}
      threadText={payloadString(request.item.payload, 'threadText')}
      scriptPurpose={payloadString(request.item.payload, 'scriptPurpose')}
      verdict={null}
      expired={request.refusal?.closed ?? false}
      runId={request.runId}
      onRespond={(...verdict) => onAnswer(request, ...verdict)}
      onSendAsMessage={
        thread === null
          ? undefined
          : (message) => thread.send(request.runId, sendDtoOf(message))
      }
    />
  );
  return (
    <ThreadFolderHost runId={request.runId}>
      <AnswerRefusalContext.Provider value={request.refusal ?? null}>
        <ThreadNamesAround runId={request.runId}>
          {reader === null ? (
            card
          ) : (
            <ThreadRunBindings reader={reader} threadRunId={request.runId}>
              {card}
            </ThreadRunBindings>
          )}
        </ThreadNamesAround>
      </AnswerRefusalContext.Provider>
    </ThreadFolderHost>
  );
}
