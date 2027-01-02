import {
  Archive,
  Check,
  CircleCheck,
  CircleX,
  EyeOff,
  type LucideIcon,
  MessageCircleQuestion,
  MessageCircleX,
  MessageSquareText,
  Reply,
} from 'lucide-react';
import { useId } from 'react';

import { ThreadCardActions } from '../components/thread-card-actions';
import {
  noteLine,
  RECEIPT_LOOK,
  type ReceiptOutcome,
} from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { Row, RowText } from '../components/ui/row';
import { Spinner } from '../components/ui/spinner';
import { PHONE_TOUCH_CLUSTER_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { formatDateTime, formatRelativeTime } from './relative-time';
import { useMinuteNow } from './use-minute-clock';

/** What happened with a chat, for its glyph and tint. */
export type ThreadReceiptOutcome =
  | ReceiptOutcome
  | 'waiting'
  | 'asked'
  | 'replied'
  | 'lost'
  | 'finished'
  | 'failed'
  | 'reran'
  | 'hidden'
  | 'archived'
  | 'answer'
  | 'sending';

const OUTCOME_LOOK: Record<
  Exclude<ThreadReceiptOutcome, 'sending'>,
  { icon: LucideIcon; className: string }
> = {
  ...RECEIPT_LOOK,
  // Green in the feed is a chat that is done now.
  yes: { icon: Check, className: 'text-hint' },
  waiting: { icon: MessageCircleQuestion, className: 'text-attention' },
  asked: { icon: MessageCircleQuestion, className: 'text-hint' },
  replied: { icon: Reply, className: 'text-hint' },
  lost: { icon: MessageCircleX, className: 'text-destructive' },
  finished: { icon: CircleCheck, className: 'text-hint' },
  failed: { icon: CircleX, className: 'text-destructive' },
  reran: { icon: CircleX, className: 'text-hint' },
  hidden: { icon: EyeOff, className: 'text-hint' },
  archived: { icon: Archive, className: 'text-hint' },
  answer: { icon: MessageSquareText, className: 'text-info' },
};

/** The card's fold, its whole head one press. */
export interface ThreadReceiptFold {
  open: boolean;
  onToggle: () => void;
  slot: string;
  toggleRef?: React.Ref<HTMLButtonElement>;
}

/** What became of an answer that did not reach the chat. */
export interface ThreadReceiptNote {
  text: string;
  lost: boolean;
}

/** A small line under a receipt: why its answer is not with the chat. */
export const SMALL_LINE_CLASS =
  'm-0 text-[12px] leading-4 max-sm:text-[13px] max-sm:leading-[18px]';

/** The line under an answer saying it did not reach the chat. */
export function ThreadReceiptNoteLine({
  note,
}: {
  note: ThreadReceiptNote;
}): React.JSX.Element {
  return (
    <p
      data-slot="thread-question-delivery"
      className={cn(
        SMALL_LINE_CLASS,
        note.lost ? 'text-destructive' : 'text-muted-foreground',
      )}>
      {note.text}
    </p>
  );
}

/** An answer in the user's own words, on a rail. */
export const ANSWER_RAIL_CLASS =
  'min-w-0 border-l-2 border-border py-px pl-[10px] text-[13px] leading-5 wrap-anywhere whitespace-pre-wrap text-foreground';

/**
 * One event of another chat in the Manager's chat, the same for every kind: a
 * glyph, the chat's name with what happened, one line of what it was about,
 * when, and the way into the chat. What is missing leaves its place empty. A
 * long name is cut before what happened is; open, it reads in full.
 */
export function ThreadReceipt({
  outcome,
  verb,
  verbTitle,
  name,
  line = '',
  lineTitle = line,
  at = null,
  wrote = null,
  note = null,
  actions,
  onOpenChat,
  fold,
  under,
  children,
}: {
  outcome: ThreadReceiptOutcome;
  /** "You answered", "No longer open". */
  verb: string;
  /** The same at more length, for the tooltip. */
  verbTitle?: string;
  /** The chat's name. */
  name: string;
  /** What it was about, left out while the card is open. */
  line?: string;
  lineTitle?: string;
  /** When what `verb` names happened (ISO). */
  at?: string | null;
  /** What the user wrote beside the answer, left out while the card is open. */
  wrote?: string | null;
  note?: ThreadReceiptNote | null;
  /** Drawn before the time and the way into the chat. */
  actions?: React.ReactNode;
  onOpenChat: (() => void) | null;
  /** Absent for an event with nothing more to show. */
  fold?: ThreadReceiptFold;
  /** Drawn under the lines whether the card is open or not. */
  under?: React.ReactNode;
  /** Drawn while the card is open. */
  children?: React.ReactNode;
}): React.JSX.Element {
  const id = useId();
  const phone = useNarrowViewport();
  const now = useMinuteNow();
  const open = fold?.open === true;
  const said = open ? '' : line;
  const written = open ? null : noteLine(wrote);
  const hasUnder = under !== undefined && under !== null;
  const time =
    at === null ? null : (
      <time
        dateTime={at}
        data-slot="receipt-time"
        title={formatDateTime(at)}
        className="shrink-0 text-[12px] text-hint tabular-nums max-sm:text-[13px]">
        {formatRelativeTime(at, now)}
      </time>
    );
  const look = outcome === 'sending' ? null : OUTCOME_LOOK[outcome];
  const secondLine =
    !open && (said !== '' || !hasUnder || (phone && time !== null));
  return (
    <div
      data-slot="receipt"
      data-outcome={outcome}
      className="min-w-0 rounded-card bg-card">
      <div className="relative min-w-0 rounded-[inherit]">
        {fold === undefined ? null : (
          <button
            ref={fold.toggleRef}
            type="button"
            data-slot={fold.slot}
            aria-expanded={fold.open}
            aria-labelledby={[
              `${id}-head`,
              said === '' ? null : `${id}-line`,
              written === null ? null : `${id}-wrote`,
            ]
              .filter((part) => part !== null)
              .join(' ')}
            title={[
              name,
              [verbTitle ?? verb, at === null ? '' : formatDateTime(at)]
                .filter((part) => part !== '')
                .join(' · '),
              lineTitle,
            ]
              .filter((part) => part !== '')
              .join('\n')}
            onClick={fold.onToggle}
            className="absolute inset-0 cursor-pointer rounded-[inherit] transition-colors focus-outline-inset is-hover:bg-accent"
          />
        )}
        <div
          className={cn(
            'relative flex min-w-0 flex-col px-[12px] py-[8px]',
            fold !== undefined && 'pointer-events-none',
            !phone && '@container/foot',
          )}>
          <div className="flex min-w-0 items-start gap-[8px]">
            <span
              data-slot="receipt-glyph"
              className={cn(
                'flex h-[24px] shrink-0 items-center',
                look?.className,
              )}>
              {look === null ? (
                <Spinner className="size-4" />
              ) : (
                <look.icon aria-hidden="true" className="size-4" />
              )}
            </span>
            <span
              id={`${id}-head`}
              className={cn(
                'flex min-w-0 flex-1 items-baseline gap-x-[8px]',
                open && 'flex-wrap',
              )}>
              <span
                data-slot="receipt-name"
                title={name}
                className={cn(
                  'max-w-full min-w-0 text-[14px] leading-[24px] font-medium text-foreground max-sm:text-[15px]',
                  open ? 'wrap-anywhere' : 'truncate',
                )}>
                {name}
              </span>{' '}
              <span className="flex shrink-0 items-baseline gap-x-[8px]">
                <span
                  data-slot="receipt-verb"
                  className="text-[12px] leading-[24px] text-hint max-sm:text-[13px]">
                  {verb}
                </span>
                {phone && open ? time : null}
              </span>
            </span>
            <span className="flex h-[24px] shrink-0 items-center gap-[8px] max-sm:gap-[4px]">
              <span
                className={cn(
                  'flex items-center gap-[8px] empty:hidden [&_button]:pointer-events-auto',
                  PHONE_TOUCH_CLUSTER_CLASS,
                  // The press box starts at the card's edge, which cuts what is above it.
                  'max-sm:[&>button]:after:translate-y-[calc(-50%+2px)]',
                )}>
                {actions}
                {phone ? null : time}
                <ThreadCardActions
                  slot="thread-question"
                  title={name}
                  onGoTo={onOpenChat}
                  iconOnly
                />
              </span>
              {fold === undefined ? (
                <span className="size-[14px]" />
              ) : (
                <FoldChevron
                  open={fold.open}
                  className="size-[14px] text-hint"
                />
              )}
            </span>
          </div>
          {secondLine ? (
            <Row className="h-[20px] gap-[8px] pl-[24px]">
              <RowText
                id={`${id}-line`}
                data-receipt="detail"
                title={lineTitle === '' ? undefined : lineTitle}
                className="flex-1 text-[13px] leading-5 text-muted-foreground">
                {said}
              </RowText>
              {phone ? time : null}
            </Row>
          ) : null}
          {written === null ? null : (
            <Row className="pl-[24px]">
              <RowText
                id={`${id}-wrote`}
                data-slot="receipt-note"
                title={written}
                className="text-[13px] leading-5 text-muted-foreground">
                {written}
              </RowText>
            </Row>
          )}
        </div>
      </div>
      {note === null && !hasUnder ? null : (
        <div
          className={cn(
            'flex min-w-0 flex-col gap-[8px] pr-[12px] pb-[12px] pl-[36px]',
            !secondLine && 'pt-[4px]',
          )}>
          {note === null ? null : <ThreadReceiptNoteLine note={note} />}
          {under}
        </div>
      )}
      {open && children !== undefined && children !== null ? (
        <div className="flex min-w-0 flex-col gap-[10px] pt-[4px] pr-[12px] pb-[12px] pl-[36px] text-[13px] empty:hidden">
          {children}
        </div>
      ) : null}
    </div>
  );
}
