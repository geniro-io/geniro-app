import {
  ReceiptRow,
  TranscriptCardHeader,
  useCardLayout,
} from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { formatClockTime } from './relative-time';
import { useThreadOverride } from './thread-ui-memory';

/** A card's fold when the card around it owns it: a relayed request folds with its thread's frame. */
export interface CardFold {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  /** Named in the folded header in place of the agent. */
  askedBy: string;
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
  askedBy: string | null;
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
  return {
    foldable,
    collapsed,
    toggle: () => setCollapsed(!collapsed),
    askedBy: fold?.askedBy ?? null,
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
  wrapTitleOnPhone = false,
}: {
  fold: SettledFold;
  /** The open card's title wraps below `sm`; folded, it stays one line. */
  wrapTitleOnPhone?: boolean;
  /** What came of it and what the card was about: "You approved · Dev team · Saved". */
  summary: string;
  /** A summary of a word or two: the title gives way, never it. */
  summaryWhole?: boolean;
  /** Whether it went through: the glyph's colour. */
  outcome: boolean;
  /** The verdict's time (ISO). */
  time?: string | null;
  icon?: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** Drawn at the right while the card is open, before the fold's chevron. */
  aside?: React.ReactNode;
}): React.JSX.Element {
  if (!fold.foldable) {
    return (
      <TranscriptCardHeader
        icon={icon}
        title={title}
        meta={meta}
        aside={aside}
        wrapTitleOnPhone={wrapTitleOnPhone}
      />
    );
  }
  if (fold.collapsed) {
    const cut = summaryWhole ? -1 : summary.indexOf(' · ');
    const about = cut === -1 ? title : summary.slice(cut + 3);
    return (
      <ReceiptRow
        outcome={outcome ? 'yes' : 'no'}
        verb={cut === -1 ? summary : summary.slice(0, cut)}
        whole={summaryWhole}
        detail={
          fold.askedBy === null ? (
            about
          ) : (
            <>
              {fold.askedBy} · {about}
            </>
          )
        }
        time={time ? formatClockTime(time) : undefined}
        open={false}
        onToggle={fold.toggle}
        slot="settled-card-toggle"
        title={typeof title === 'string' ? `${title}\n${summary}` : summary}
      />
    );
  }
  return (
    <button
      type="button"
      data-slot="settled-card-toggle"
      aria-expanded
      title="Fold the card"
      onClick={fold.toggle}
      className="block w-full min-w-0 cursor-pointer text-left transition-colors focus-outline is-hover:bg-accent is-active:opacity-72">
      <TranscriptCardHeader
        icon={icon}
        wrapTitleOnPhone={wrapTitleOnPhone}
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
