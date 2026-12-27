import {
  TranscriptCardHeader,
  useCardLayout,
} from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';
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

/**
 * An approval card's header. Answered, it is the card's fold control: folded,
 * it says what the card was about and what came of it on one line; a press
 * opens the whole card, verdict at its foot.
 */
export function SettledCardHeader({
  fold,
  summary,
  phoneResult,
  outcome,
  icon,
  title,
  meta,
  aside,
  wrapTitleOnPhone = false,
}: {
  fold: SettledFold;
  /** The open card's title wraps below `sm`; folded, it stays one line. */
  wrapTitleOnPhone?: boolean;
  /** What the card was about and what came of it: "You approved · Dev team · Saved". */
  summary: string;
  /** What came of it in a word or two: below `sm` it stands in for `summary`, which is cut there, and is never cut itself. */
  phoneResult?: string;
  /** Whether it went through: the summary's colour. */
  outcome: boolean;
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
  return (
    <button
      type="button"
      data-slot="settled-card-toggle"
      aria-expanded={!fold.collapsed}
      title={fold.collapsed ? 'Show the card' : 'Fold the card'}
      onClick={fold.toggle}
      className="block w-full min-w-0 cursor-pointer text-left transition-colors focus-outline is-hover:bg-accent is-active:opacity-72">
      <TranscriptCardHeader
        icon={icon}
        wrapTitleOnPhone={wrapTitleOnPhone && !fold.collapsed}
        title={
          fold.collapsed && fold.askedBy !== null ? (
            <>
              {fold.askedBy} · {title}
            </>
          ) : (
            title
          )
        }
        chips={
          fold.collapsed ? (
            <span
              data-slot="settled-card-summary"
              data-outcome={outcome ? 'yes' : 'no'}
              title={summary}
              className={cn(
                'min-w-0 truncate text-[12px]',
                outcome ? 'text-success' : 'text-destructive',
                phoneResult === undefined || 'max-sm:hidden',
              )}>
              {summary}
            </span>
          ) : undefined
        }
        meta={fold.collapsed ? undefined : meta}
        aside={
          <>
            {fold.collapsed ? null : aside}
            {fold.collapsed && phoneResult !== undefined ? (
              <span
                data-slot="settled-card-phone-result"
                className={cn(
                  'sm:hidden',
                  outcome ? 'text-success' : 'text-destructive',
                )}>
                {phoneResult}
              </span>
            ) : null}
            <FoldChevron
              open={!fold.collapsed}
              slot="settled-card-chevron"
              className="size-[14px]"
            />
          </>
        }
      />
    </button>
  );
}
