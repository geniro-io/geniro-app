import { useContext } from 'react';

import { QuestionPagesHeadLink } from '../chats/question-attachments';
import { questionAttachmentSetOf } from '../chats/question-attachments-payload';
import { SettingsNoticeCard } from '../chats/settings-attention-cards';
import { ThreadRequestContext } from '../chats/thread-question-card';
import { useThreadCardOpeners, useThreadIdentity } from '../chats/thread-title';
import { WaitingReviewCard } from '../chats/waiting-items-card';
import { WaitingItemsContext } from '../chats/waiting-items-context';
import { ThreadPopOutButton } from '../components/thread-card-actions';
import { bareThreadIdentity } from '../components/thread-head';
import { InboxCardTop } from './inbox-card-parts';
import { InboxThreadCard } from './inbox-thread-card';
import { type AnswerRequest, RequestCard } from './request-card';
import type { AttentionCard } from './use-attention-cards';
import type { OpenRequest } from './use-open-requests';

function RequestBody({
  request,
  kind,
  onAnswer,
}: {
  request: OpenRequest;
  kind: 'question' | 'approval';
  onAnswer: AnswerRequest;
}): React.JSX.Element {
  const known = useThreadIdentity(request.runId);
  const identity = known ?? bareThreadIdentity(request.title);
  const openers = useThreadCardOpeners(request.runId);
  const headline = (
    <div
      data-slot="attention-request-context"
      data-kind={kind}
      className="flex min-w-0 flex-col gap-[10px] px-[12px] pt-[10px]">
      <ThreadRequestContext
        threadRunId={request.runId}
        threadRequestId={request.requestId}
        title={request.title}
        slot="attention-request"
        head={
          <InboxCardTop
            kind={kind}
            identity={identity}
            at={request.item.createdAt}
            pages={
              <QuestionPagesHeadLink
                threadRunId={request.runId}
                set={questionAttachmentSetOf(request.item.payload)}
              />
            }
            action={
              openers.onPopOut === null ? undefined : (
                <ThreadPopOutButton
                  slot="attention-request"
                  title={identity.title}
                  onPopOut={openers.onPopOut}
                />
              )
            }
          />
        }
      />
    </div>
  );
  return (
    <RequestCard request={request} onAnswer={onAnswer} headline={headline} />
  );
}

function ReviewBody({
  card,
}: {
  card: Extract<AttentionCard, { kind: 'review' }>;
}): React.JSX.Element | null {
  const store = useContext(WaitingItemsContext);
  return store === null ? null : (
    <WaitingReviewCard store={store} kind={card.review} id={card.id} />
  );
}

/**
 * One gallery card: a question or approval answered the way its thread
 * answers it, under the Inbox's status line; a finished, needs-decision or
 * failed thread as the Inbox's own thread card; a review item with its
 * Settings row; a Settings notice.
 */
export function AttentionCardBody({
  card,
  onAnswer,
  onRetry,
}: {
  card: AttentionCard;
  onAnswer: AnswerRequest;
  /** Run a failed thread's last turn again; absent where nothing can. */
  onRetry?: (runId: string) => Promise<void>;
}): React.JSX.Element | null {
  switch (card.kind) {
    case 'question':
    case 'approval':
      return (
        <RequestBody
          request={card.request}
          kind={card.kind}
          onAnswer={onAnswer}
        />
      );
    case 'decision':
    case 'finished':
    case 'failed':
      return (
        <InboxThreadCard
          cardKey={card.key}
          kind={card.kind}
          card={card.card}
          onRetry={onRetry}
        />
      );
    case 'review':
      return <ReviewBody card={card} />;
    case 'notice':
      return (
        <SettingsNoticeCard
          row={{
            noticeId: card.notice.id,
            kind: card.notice.kind,
            key: card.notice.key,
          }}
        />
      );
  }
}
