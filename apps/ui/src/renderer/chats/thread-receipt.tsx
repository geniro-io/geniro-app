import { type LucideIcon, MessageCircleQuestion } from 'lucide-react';
import { useId } from 'react';

import { ThreadCardActions } from '../components/thread-card-actions';
import {
  noteLine,
  RECEIPT_LOOK,
  type ReceiptOutcome,
} from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { Row, RowText } from '../components/ui/row';
import { PHONE_TOUCH_CLUSTER_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/** What came of a chat's request, for its glyph. */
export type ThreadReceiptOutcome = ReceiptOutcome | 'waiting';

const OUTCOME_LOOK: Record<
  ThreadReceiptOutcome,
  { icon: LucideIcon; className: string }
> = {
  ...RECEIPT_LOOK,
  waiting: { icon: MessageCircleQuestion, className: 'text-attention' },
};

/** The card's fold, its whole head one press. */
export interface ThreadReceiptFold {
  open: boolean;
  onToggle: () => void;
  slot: string;
  toggleRef?: React.Ref<HTMLButtonElement>;
}

/**
 * A chat's request in the Manager's chat, two lines: the chat's name with what
 * came of the request, and under it the question or the answer. A long name is
 * cut before what came of the request is; open, it reads in full and the card
 * stands under it.
 */
export function ThreadReceipt({
  outcome,
  verb,
  name,
  line,
  lineTitle = line,
  wrote = null,
  note,
  actions,
  onOpenChat,
  fold,
}: {
  outcome: ThreadReceiptOutcome;
  /** "You answered", "No longer open". */
  verb: string;
  /** The chat's name. */
  name: string;
  /** The question or the answer, left out while the card is open. */
  line?: string;
  lineTitle?: string;
  /** What the user wrote beside the answer, left out while the card is open. */
  wrote?: string | null;
  /** What became of an answer that did not reach the chat. */
  note?: React.ReactNode;
  /** Drawn before the way into the chat. */
  actions?: React.ReactNode;
  onOpenChat: (() => void) | null;
  /** Absent for a request that waits, which is never folded. */
  fold?: ThreadReceiptFold;
}): React.JSX.Element {
  const id = useId();
  const { icon: Icon, className: tint } = OUTCOME_LOOK[outcome];
  const open = fold?.open === true;
  const said = line === undefined || line === '' ? null : line;
  const written = noteLine(wrote);
  return (
    <div data-slot="receipt" className="relative min-w-0 rounded-card bg-card">
      {fold === undefined ? null : (
        <button
          ref={fold.toggleRef}
          type="button"
          data-slot={fold.slot}
          aria-expanded={fold.open}
          aria-labelledby={`${id}-head ${id}-line${written === null ? '' : ` ${id}-wrote`}`}
          onClick={fold.onToggle}
          className="absolute inset-0 cursor-pointer rounded-[inherit] transition-colors focus-outline-inset is-hover:bg-accent"
        />
      )}
      <div className="pointer-events-none relative flex min-w-0 flex-col gap-[2px] px-[12px] py-[8px]">
        <div className="flex min-w-0 items-start gap-[8px]">
          <span
            data-slot="receipt-glyph"
            className={cn('flex h-[24px] shrink-0 items-center', tint)}>
            <Icon aria-hidden="true" className="size-[14px]" />
          </span>
          <span
            id={`${id}-head`}
            className={cn(
              'flex min-w-0 flex-1 gap-x-[8px]',
              open && 'flex-wrap',
            )}>
            <span
              data-slot="receipt-name"
              title={name}
              className={cn(
                'max-w-full min-w-0 text-[13px] leading-[24px] font-semibold text-foreground',
                open ? 'wrap-anywhere' : 'truncate',
              )}>
              {name}
            </span>{' '}
            <span
              data-slot="receipt-verb"
              className="shrink-0 text-[12px] leading-[24px] text-hint">
              {verb}
            </span>
          </span>
          <Row
            gap={1}
            className={cn(
              'pointer-events-auto h-[24px] shrink-0 empty:hidden',
              PHONE_TOUCH_CLUSTER_CLASS,
            )}>
            {actions}
            <ThreadCardActions
              slot="thread-question"
              title={name}
              onGoTo={onOpenChat}
              iconOnly
            />
          </Row>
          {fold === undefined ? null : (
            <span className="flex h-[24px] shrink-0 items-center">
              <FoldChevron open={fold.open} className="size-[14px] text-hint" />
            </span>
          )}
        </div>
        {said === null ? null : (
          <Row className="pl-[22px]">
            <RowText
              id={`${id}-line`}
              data-receipt="detail"
              title={lineTitle}
              className="text-[12.5px] leading-5 text-muted-foreground">
              {said}
            </RowText>
          </Row>
        )}
        {written === null ? null : (
          <Row className="pl-[22px]">
            <RowText
              id={`${id}-wrote`}
              data-slot="receipt-note"
              title={written}
              className="text-[12.5px] leading-5 text-muted-foreground">
              {written}
            </RowText>
          </Row>
        )}
        {note === undefined || note === null ? null : (
          <div className="pl-[22px]">{note}</div>
        )}
      </div>
    </div>
  );
}
