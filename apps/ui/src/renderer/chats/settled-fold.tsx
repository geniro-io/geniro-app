import { useLayoutEffect, useRef } from 'react';

import {
  receiptOutcome,
  ReceiptRow,
  TranscriptCardHeader,
  useCardLayout,
} from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { formatClockTime } from './relative-time';
import {
  ThreadReceipt,
  type ThreadReceiptFold,
  type ThreadReceiptNote,
  type ThreadReceiptOutcome,
} from './thread-receipt';
import { useThreadOverride } from './thread-ui-memory';

/** What a chat's request relayed to the Manager gives the card that draws it: its fold, and the head naming the chat. */
export interface CardFold {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  /** The chat that asked. */
  askedBy: string;
  onOpenChat: (() => void) | null;
  /** What became of an answer that did not reach the chat. */
  note: ThreadReceiptNote | null;
  /** When the user answered, or the chat asked where they did not (ISO). */
  at: string | null;
  /** The head's own icons while the card is open. */
  actions: React.ReactNode;
  /** Drawn between the head and the card's body while it is open. */
  context: React.ReactNode;
}

export function startsCollapsed(
  press: boolean | null,
  verdict: boolean | null,
): boolean {
  return press ?? verdict !== null;
}

/**
 * Where a card's fold press is kept: a press made while it waited is kept
 * apart from one made after the answer, so an answered card starts folded
 * whatever the reader did before answering.
 */
export function settledFoldKey(
  key: string | undefined,
  verdict: boolean | null,
): string | undefined {
  return key === undefined || verdict === null ? key : `${key}:answered`;
}

/** The fold key of an approval card's request, apart from the question card's own. */
export function cardFoldKey(
  requestId: string | null | undefined,
): string | undefined {
  return requestId ? `card:${requestId}` : undefined;
}

export interface SettledFold {
  /** Answered, in the chat: the header folds and opens the card. */
  foldable: boolean;
  collapsed: boolean;
  toggle: () => void;
  toggleRef: FoldFocus['toggleRef'];
  /** Set for a request relayed from another chat. */
  relayed: CardFold | null;
}

interface FoldFocus {
  toggleRef: React.RefObject<HTMLButtonElement | null>;
  /** Called on the press, before the fold changes. */
  keepFocus: () => void;
}

/**
 * Keeps keyboard focus on a card's fold control: folded and open it is a
 * different button, so the press that swaps them moves focus to the new one.
 */
export function useFoldFocus(collapsed: boolean): FoldFocus {
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const held = useRef(false);
  useLayoutEffect(() => {
    if (held.current) {
      held.current = false;
      toggleRef.current?.focus({ preventScroll: true });
    }
  }, [collapsed]);
  return {
    toggleRef,
    keepFocus: () => {
      held.current =
        toggleRef.current !== null &&
        toggleRef.current === document.activeElement;
    },
  };
}

/**
 * Whether a card is folded and how to fold it: the card around it decides when
 * it owns the fold, otherwise the reader's press, remembered per thread, or
 * folded once answered.
 */
export function useCardFold(
  memoryKey: string | undefined,
  verdict: boolean | null,
  fold?: CardFold,
): [boolean, (collapsed: boolean) => void] {
  const [press, setPress] = useThreadOverride(
    fold === undefined ? settledFoldKey(memoryKey, verdict) : undefined,
  );
  return [
    fold?.collapsed ?? startsCollapsed(press, verdict),
    fold?.setCollapsed ?? setPress,
  ];
}

/**
 * An answered approval card's fold: once answered it starts folded to its
 * header, and the reader's press opens it, remembered per thread. A card in
 * the gallery or docked above the composer never folds.
 */
export function useSettledFold(
  memoryKey: string | undefined,
  verdict: boolean | null,
  fold?: CardFold,
): SettledFold {
  const layout = useCardLayout();
  const [folded, setCollapsed] = useCardFold(memoryKey, verdict, fold);
  const foldable = verdict !== null && layout === 'chat';
  const collapsed = foldable && folded;
  const { toggleRef, keepFocus } = useFoldFocus(collapsed);
  return {
    foldable,
    collapsed,
    toggle: () => {
      keepFocus();
      setCollapsed(!collapsed);
    },
    toggleRef,
    relayed: fold ?? null,
  };
}

/** The parts of a verdict's one-line summary that are known, joined. */
export function settledSummary(
  ...parts: readonly (string | null | undefined)[]
): string {
  return parts
    .filter((part): part is string => part !== null && part !== undefined)
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' · ');
}

/** A folded card draws no block of its own: its line stands in the flow. */
export const SETTLED_LINE_CARD_CLASS = 'bg-transparent';

/** An answered request of another chat: the chat and what came of it, over the card while it is open. */
export function RelayedReceipt({
  relayed,
  outcome,
  verb,
  line,
  lineTitle,
  wrote = null,
  fold,
}: {
  relayed: CardFold;
  outcome: ThreadReceiptOutcome;
  verb: string;
  line: string;
  lineTitle?: string;
  wrote?: string | null;
  fold: ThreadReceiptFold;
}): React.JSX.Element {
  return (
    <>
      <ThreadReceipt
        outcome={relayed.note?.lost === true ? 'lost' : outcome}
        verb={verb}
        name={relayed.askedBy}
        line={line}
        lineTitle={lineTitle}
        at={relayed.at}
        wrote={wrote}
        note={relayed.note}
        actions={fold.open ? relayed.actions : null}
        onOpenChat={relayed.onOpenChat}
        fold={fold}
      />
      {fold.open ? (
        <div className="min-w-0 bg-card pr-[12px] pb-[8px] pl-[36px] empty:hidden">
          {relayed.context}
        </div>
      ) : null}
    </>
  );
}

/**
 * An approval card's header. Answered, it is the card's fold control: folded,
 * the card is one line in the flow — what came of it and what it was about —
 * and a press opens the whole card, verdict at its foot.
 */
export function SettledCardHeader({
  fold,
  summary,
  summaryWhole = false,
  outcome,
  time = null,
  icon,
  title,
  meta,
  aside,
  wraps = false,
  note = null,
}: {
  fold: SettledFold;
  /** The open card's title wraps; folded, it stays one line. */
  wraps?: boolean;
  /** What came of it and what the card was about: "You approved · Dev team · Saved". */
  summary: string;
  /** A summary of a word or two: the title gives way, never it. */
  summaryWhole?: boolean;
  /** Whether it went through, null when it closed with no answer: the glyph. */
  outcome: boolean | null;
  /** The verdict's time (ISO). */
  time?: string | null;
  icon?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** Drawn at the right while the card is open, before the fold's chevron. */
  aside?: React.ReactNode;
  /** The user's own words, sent with the verdict: in sight while the card is folded. */
  note?: string | null;
}): React.JSX.Element {
  if (!fold.foldable) {
    return (
      <TranscriptCardHeader
        icon={icon}
        title={title}
        meta={meta}
        aside={aside}
        wraps={wraps}
      />
    );
  }
  const cut = summaryWhole ? -1 : summary.indexOf(' · ');
  const verb = cut === -1 ? summary : summary.slice(0, cut);
  if (fold.relayed !== null) {
    return (
      <>
        <RelayedReceipt
          relayed={fold.relayed}
          outcome={receiptOutcome(outcome)}
          verb={verb}
          line={
            cut === -1
              ? typeof title === 'string'
                ? title
                : ''
              : summary.slice(cut + 3)
          }
          wrote={note}
          fold={{
            open: !fold.collapsed,
            onToggle: fold.toggle,
            slot: 'settled-card-toggle',
            toggleRef: fold.toggleRef,
          }}
        />
        {fold.collapsed ? null : (
          <TranscriptCardHeader
            icon={icon}
            title={title}
            meta={meta}
            aside={aside}
            wraps={wraps}
          />
        )}
      </>
    );
  }
  if (fold.collapsed) {
    return (
      <ReceiptRow
        outcome={receiptOutcome(outcome)}
        verb={verb}
        whole={summaryWhole}
        detail={cut === -1 ? title : summary.slice(cut + 3)}
        time={time ? formatClockTime(time) : undefined}
        open={false}
        onToggle={fold.toggle}
        slot="settled-card-toggle"
        toggleRef={fold.toggleRef}
        note={note}
        title={typeof title === 'string' ? `${title}\n${summary}` : summary}
      />
    );
  }
  return (
    <button
      ref={fold.toggleRef}
      type="button"
      data-slot="settled-card-toggle"
      aria-expanded
      title="Fold the card"
      onClick={fold.toggle}
      className="block w-full min-w-0 cursor-pointer text-left rounded-t-card transition-colors focus-outline-inset is-hover:bg-accent is-active:opacity-72">
      <TranscriptCardHeader
        icon={icon}
        wraps={wraps}
        title={title}
        meta={meta}
        aside={
          <>
            {aside}
            <FoldChevron
              open
              slot="settled-card-chevron"
              className="size-[14px]"
            />
          </>
        }
      />
    </button>
  );
}
