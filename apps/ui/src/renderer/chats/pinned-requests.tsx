import { ChevronDown, MessageCircleQuestion } from 'lucide-react';
import type React from 'react';

import { cn } from '../components/ui/utils';
import { useThreadFlag } from './thread-ui-memory';

/** The dock's gutter: the chat column is 720px and centred, and the dock lines up with the composer under it. */
export const DOCK_COLUMN_GUTTER = 'px-[max(12px,calc((100%_-_720px)/2))]';

export const pinnedRequestsFoldedKey = (pinnedId: string): string =>
  `pinned-requests:folded:${pinnedId}`;

/** Whether a pinned request asks the user a question, rather than for an approval. */
export function isQuestionRequest(item: { payload?: unknown }): boolean {
  const questions = (item.payload as { questions?: unknown } | null)?.questions;
  return Array.isArray(questions) && questions.length > 0;
}

/** What a pinned request waits on: a question, an approval, or nothing when none is pinned. */
export function awaitingKindOf(
  request: { payload?: unknown } | null,
): 'question' | 'approval' | null {
  if (request === null) {
    return null;
  }
  return isQuestionRequest(request) ? 'question' : 'approval';
}

/** The transcript's note for a request still open: which kind it waits on, and whether its card is pinned. */
export function waitingNoteOf(
  request: { payload?: unknown },
  pinned: boolean,
): string {
  const question = isQuestionRequest(request);
  const glyph = question ? '❓' : '🛡';
  const asks = question ? 'your answer' : 'your approval';
  return pinned
    ? `${glyph} waiting on ${asks} — the card is pinned below`
    : `${glyph} waiting on ${asks} — its card opens below once the pinned one is answered`;
}

export function waitingOnYouLabel(
  questions: number,
  approvals: number,
): string {
  const count = questions + approvals;
  const noun =
    approvals === 0 ? 'question' : questions === 0 ? 'approval' : 'request';
  return `Waiting on you · ${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * Every open request lifted out of the transcript, above the composer: the
 * newest shown, the rest mounted and `hidden`, under one header row that folds
 * them all to a line. Open, the header and the card stand on one tonal panel
 * darker than the chat, so the block reads as its own surface; folded, the
 * line stands on the chat.
 *
 * Folding hides rather than unmounts, so a half-typed answer, its picks and its
 * staged attachments survive it, as they survive a newer question taking the pin.
 * The fold is remembered for the question that was pinned when it was pressed,
 * so a newer question always arrives unfolded instead of waiting behind a line.
 */
export function PinnedRequests<T extends { id: string }>({
  requests,
  pinnedId,
  renderCard,
  isQuestion,
}: {
  requests: readonly T[];
  pinnedId: string;
  renderCard: (request: T) => React.JSX.Element;
  /** Whether a request asks a question rather than for an approval. */
  isQuestion: (request: T) => boolean;
}): React.JSX.Element {
  const questions = requests.filter(isQuestion).length;
  const approvals = requests.length - questions;
  const [folded, setFolded] = useThreadFlag(
    pinnedRequestsFoldedKey(pinnedId),
    false,
  );
  const action = folded
    ? approvals === 0
      ? 'Show the question'
      : 'Show the request'
    : 'Fold to one line';
  return (
    <div
      data-slot="pinned-request"
      // A role that can carry a name, so a screen-reader user typing into the
      // composer learns the turn has stopped on them. Not `aria-live`: the card
      // is full of controls, and announcing it on every keystroke is worse.
      role="region"
      aria-label={
        approvals === 0
          ? 'Question waiting on your answer'
          : 'Request waiting on your answer'
      }
      // Half of the chat column at most, so the conversation always keeps the
      // other half however short the column is.
      className={`flex max-h-[50%] min-h-0 shrink flex-col ${DOCK_COLUMN_GUTTER}`}>
      <div
        data-slot="pinned-request-panel"
        data-open={folded ? undefined : ''}
        className={cn(
          'flex min-h-0 flex-col rounded-card',
          !folded && 'bg-sidebar px-[6px] pt-[2px]',
        )}>
        <button
          type="button"
          data-slot="pinned-request-toggle"
          aria-expanded={!folded}
          title={
            requests.length > 1
              ? `${action}. Answering this one opens the next.`
              : action
          }
          onClick={() => setFolded((value) => !value)}
          className={cn(
            'flex h-[32px] w-full shrink-0 items-center gap-[6px] px-[12px] text-left text-[12.5px] font-medium text-attention is-hover:bg-accent',
            !folded && 'rounded-lg',
          )}>
          <MessageCircleQuestion
            aria-hidden="true"
            className="size-[14px] shrink-0"
          />
          <span className="min-w-0 flex-1 truncate">
            {waitingOnYouLabel(questions, approvals)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-[14px] shrink-0 text-muted-foreground transition-transform',
              !folded && 'rotate-180',
            )}
          />
        </button>
        <div
          data-slot="pinned-request-cards"
          hidden={folded}
          className="min-h-0 overflow-y-auto pb-[10px]">
          {requests.map((request) => (
            <div
              key={request.id}
              hidden={request.id !== pinnedId}
              className="rounded-card shadow-[0_0_0_1px_var(--border)]">
              {renderCard(request)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
