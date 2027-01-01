import { ChevronDown } from 'lucide-react';
import { createContext, useContext, useLayoutEffect, useRef } from 'react';

import { scrollParentOf } from '../components/scroll-parent';
import { TranscriptCardBody } from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { POPOVER_PANEL_SELECTOR } from '../components/ui/popover';
import { Row, RowText } from '../components/ui/row';
import { Spinner } from '../components/ui/spinner';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { formatExactUsd, formatTokens } from './agent-activity';
import { ClampedMarkdown } from './clamped-markdown';
import {
  RUN_STATUS_META,
  RunStatusIcon,
  type RunStatusKind,
} from './run-status';
import { useThreadOverride } from './thread-ui-memory';

/**
 * Block LIFECYCLE — how a piece of nested work ends, in the transcript fold's
 * own terms. It is a model, never a word on screen: {@link RUN_STATUS_OF}
 * translates it before anything is drawn.
 */
export type BlockStatus =
  'queued' | 'running' | 'waiting' | 'done' | 'error' | 'stopped' | 'untracked';

/**
 * How the body of an OPEN collapsible {@link BlockShell} folds its block back —
 * null outside one. The footer reads it so the way back sits at the end of the
 * work as well as at its top.
 */
const BlockCollapseContext = createContext<(() => void) | null>(null);

/**
 * The wrapper class of a block the reader can be SENT to. The jump sets
 * `data-revealed` on the wrapper for a moment, and this rings it.
 */
export const REVEALABLE_CARD_CLASS =
  'w-full rounded-card transition-shadow duration-panel data-[revealed]:ring-2 data-[revealed]:ring-ring';

export const RUN_STATUS_OF: Record<BlockStatus, RunStatusKind> = {
  queued: 'queued',
  running: 'running',
  waiting: 'monitoring',
  done: 'completed',
  error: 'failed',
  stopped: 'cancelled',
  untracked: 'untracked',
};

/**
 * The status GLYPH for anything drawn in the block vocabulary that is not a
 * work row's state mark: a tool row inside a block, a kind icon.
 */
export function BlockStatusIcon({
  status,
  className,
}: {
  status: BlockStatus;
  className?: string;
}): React.JSX.Element {
  return <RunStatusIcon status={RUN_STATUS_OF[status]} className={className} />;
}

/** A block's word where it differs from its run reading. */
const BLOCK_WORD: Partial<Record<BlockStatus, string>> = {
  stopped: 'stopped',
};

/** The block vocabulary's own word for a status. */
export function blockStatusLabel(status: BlockStatus): string {
  return BLOCK_WORD[status] ?? RUN_STATUS_META[RUN_STATUS_OF[status]].label;
}

/**
 * A work row's state, at the row's right edge on its title line: the state's
 * glyph in its tone, the word beside it, or a glyph alone where the glyph says
 * it. Working spins in sky; every glyph is the thread list's own
 * (`RunStatusIcon`); queued is the word alone; untracked a dash.
 */
export function BlockStateMark({
  status,
  time,
  title,
  className,
}: {
  status: BlockStatus;
  /** The clock beside the state, in tabular figures. */
  time?: React.ReactNode;
  title?: string;
  className?: string;
}): React.JSX.Element {
  const glyph =
    status === 'queued' || status === 'untracked' ? null : (
      <RunStatusIcon status={RUN_STATUS_OF[status]} className="size-[12px]" />
    );
  const word =
    status === 'queued' ? 'queued' : status === 'untracked' ? '—' : null;
  const tone =
    status === 'done'
      ? 'text-success'
      : status === 'error'
        ? 'text-destructive'
        : 'text-muted-foreground';
  return (
    <span
      data-slot="block-state"
      data-state={status}
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center justify-end gap-[5px] text-[12px] whitespace-nowrap tabular-nums',
        tone,
        className,
      )}>
      {glyph}
      {word}
      {time === undefined || time === null ? null : <span>{time}</span>}
      {word === null && (time === undefined || time === null) ? (
        <span className="sr-only">{blockStatusLabel(status)}</span>
      ) : null}
      {status === 'untracked' ? (
        <span className="sr-only">{blockStatusLabel(status)}</span>
      ) : null}
    </span>
  );
}

/** Kept for a pill that names a status in a word — the tool rows read it. */
export function StatusBadge({
  status,
  title,
}: {
  status: BlockStatus;
  title?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="block-status-badge"
      title={title}
      className="rounded-sm bg-accent px-[6px] text-[11px] leading-[18px] font-medium text-muted-foreground">
      {blockStatusLabel(status)}
    </span>
  );
}

/**
 * The fold of one piece of nested work: open or shut, remembered within the
 * open thread under `memoryKey`. Opened by default only when `defaultOpen`.
 * Collapsing from the body brings the header back into view when the fold
 * left it above the scroller's top edge; `jumpToEnd` brings the card's bottom
 * edge to the scroller's bottom edge. Both measure the nearest scroller alone,
 * never `scrollIntoView`, which would move every ancestor up.
 */
export function useWorkFold({
  memoryKey,
  collapsible,
  defaultOpen,
}: {
  memoryKey?: string;
  collapsible: boolean;
  defaultOpen: boolean;
}): {
  open: boolean;
  toggle: () => void;
  collapse: () => void;
  rootRef: React.RefObject<HTMLDivElement | null>;
  jumpToEnd: () => void;
} {
  // Derived, with the user's own press layered over it — never seeded into
  // `useState`, which reads its argument only at mount.
  const [override, setOverride] = useThreadOverride(memoryKey);
  const open = override ?? (!collapsible || defaultOpen);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const revealAfterCollapse = useRef(false);
  useLayoutEffect(() => {
    if (open || !revealAfterCollapse.current) {
      return;
    }
    revealAfterCollapse.current = false;
    const root = rootRef.current;
    const scroller = root ? scrollParentOf(root) : null;
    if (!root || !scroller) {
      return;
    }
    const above =
      root.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (above < 0) {
      scroller.scrollTop += above - 8;
    }
  }, [open]);
  const jumpToEnd = (): void => {
    const root = rootRef.current;
    const scroller = root ? scrollParentOf(root) : null;
    if (!root || !scroller) {
      return;
    }
    const below =
      root.getBoundingClientRect().bottom -
      scroller.getBoundingClientRect().bottom;
    if (below > 0) {
      scroller.scrollTop += below + 8;
    }
  };
  return {
    open,
    toggle: () => setOverride(!open),
    collapse: () => {
      revealAfterCollapse.current = true;
      setOverride(false);
    },
    rootRef,
    jumpToEnd,
  };
}

/** A work row's fold, held by the caller with {@link useWorkFold}. */
export interface WorkRowFold {
  toggleLabel: string;
  open: boolean;
  onToggle: () => void;
  onCollapse: () => void;
  /** Without it the open row draws no Jump to end. */
  onJumpToEnd?: () => void;
  rootRef: React.RefObject<HTMLDivElement | null>;
  /** Drawn beside the header, outside the disclosure. */
  headerAction?: React.ReactNode;
}

/** A row of a block the reader can be SENT to, ringed inside its own straight edges. */
export const REVEALABLE_ROW_CLASS =
  'w-full transition-shadow duration-panel only:rounded-card first:rounded-t-card data-[revealed]:ring-2 data-[revealed]:ring-ring data-[revealed]:ring-inset';

/**
 * A press on a row's header opens the row, unless it lands on a control of its
 * own (the toggle, a chip's popover, a jump): those keep their own action.
 */
function isOwnControlPress(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest(
      `button, a, input, textarea, select, ${POPOVER_PANEL_SELECTOR}`,
    ) !== null
  );
}

/**
 * A row of a work block: the leading avatars or icon, a title over one muted
 * line and chips. The state, the actions and the figures sit at the right,
 * top-aligned with the title line. With `fold` the row is a disclosure: its
 * header is the button, led by the fold chevron, and its children draw in place
 * under it while it is open. Rows are split by a hairline (`WorkRows`).
 */
export function WorkRow({
  leading,
  title,
  detail,
  chips,
  figures,
  figuresUnderState = false,
  state,
  actions,
  notice,
  fold,
  oneLine = false,
  topped = false,
  lone = false,
  children,
  className,
  ...props
}: {
  /** One line at every width: nothing wraps under the title on a phone. */
  oneLine?: boolean;
  /** The leading face and the state stand on the title's line however many lines follow it. */
  topped?: boolean;
  /** A `topped` row whose title is all it says: from the roomy width it is still a 44px row with one press over it. */
  lone?: boolean;
  leading?: React.ReactNode;
  title: React.ReactNode;
  /** One muted line under the title. */
  detail?: React.ReactNode;
  chips?: React.ReactNode;
  /**
   * The row's own readings (clock, context, spend), beside its state. Outside
   * the disclosure, so a popover among them stays valid HTML; on a phone they
   * take a line of their own under the title.
   */
  figures?: React.ReactNode;
  /**
   * On a desktop the figures and the state share a two-column grid: the
   * figures' first line stands beside the state, a `col-span-2` line under both.
   */
  figuresUnderState?: boolean;
  state?: React.ReactNode;
  /** Buttons at the row's end, beside the state. Never with `fold`. */
  actions?: React.ReactNode;
  /** A line of its own under the header, open or folded: what needs the user here. */
  notice?: React.ReactNode;
  fold?: WorkRowFold;
  /** The body the fold reveals; the row's own content when it has no fold. */
  children?: React.ReactNode;
} & Omit<React.ComponentProps<'div'>, 'title'>): React.JSX.Element {
  const open = fold?.open === true;
  const hasChips = chips !== undefined && chips !== null;
  const hasFigures = figures !== undefined && figures !== null;
  const content = (
    <>
      {fold === undefined ? null : (
        <FoldChevron
          open={open}
          className={cn(
            '-mr-[4px] size-[14px] text-hint',
            topped && 'mt-[3px] self-start max-sm:mt-[4px]',
          )}
        />
      )}
      {leading === undefined || leading === null ? null : (
        <span
          className={cn(
            'flex shrink-0 items-center gap-[4px] text-hint',
            topped && 'h-[1lh] self-start',
          )}>
          {leading}
        </span>
      )}
      <span
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-[2px]',
          !topped && 'roomy:gap-[5px]',
        )}>
        <RowText className="text-foreground">{title}</RowText>
        {detail === undefined || detail === null ? null : (
          <RowText className="text-[12px] text-muted-foreground">
            {detail}
          </RowText>
        )}
      </span>
      {hasChips ? (
        <>
          <PhoneLineBreak />
          <Row gap={1.5} className="shrink-0 compact:min-w-0 compact:shrink">
            {chips}
          </Row>
        </>
      ) : null}
    </>
  );
  const contentClass = cn(
    'flex min-w-0 flex-1 items-center gap-[12px]',
    !oneLine && 'compact:flex-wrap compact:gap-y-[4px] roomy:self-start',
  );
  const openFromHeader =
    fold === undefined
      ? undefined
      : (event: React.MouseEvent<HTMLDivElement>): void => {
          if (!isOwnControlPress(event.target)) {
            fold.onToggle();
          }
        };
  const jump =
    open && fold?.onJumpToEnd !== undefined ? (
      <button
        type="button"
        data-slot="work-row-jump-to-end"
        title="Scroll to the latest message in this row"
        onClick={fold.onJumpToEnd}
        className="flex shrink-0 items-center gap-1 rounded-md px-1 py-0.5 text-[12px] text-muted-foreground transition-colors duration-fast hover:bg-accent hover:text-foreground focus-outline">
        <ChevronDown aria-hidden="true" className="size-[14px]" />
        <span className="compact:sr-only">Jump to end</span>
      </button>
    ) : null;
  const ends =
    fold === undefined ? (
      (actions ?? null)
    ) : (
      <>
        {jump}
        {fold.headerAction}
      </>
    );
  const hasEnds =
    fold === undefined
      ? actions !== undefined && actions !== null
      : jump !== null || Boolean(fold.headerAction);
  const figuresCell = hasFigures ? (
    <span
      data-slot="work-row-figures"
      className={cn(
        'flex min-w-0 shrink-0 items-center gap-[8px] text-[12px] text-hint roomy:self-start compact:order-3 compact:ml-auto compact:shrink',
        figuresUnderState && 'roomy:contents',
      )}>
      {figures}
    </span>
  ) : null;
  const endsCell = hasEnds ? (
    <span className="flex h-[1lh] shrink-0 items-center gap-[6px] self-start compact:order-1">
      {ends}
    </span>
  ) : null;
  const stateCell =
    state === undefined || state === null ? null : (
      <span
        data-slot="work-row-state"
        className={cn(
          'flex h-[1lh] shrink-0 items-center compact:order-1',
          (topped || !oneLine) && 'self-start',
          figuresUnderState && 'roomy:col-start-2 roomy:row-start-1',
        )}>
        {state}
      </span>
    );
  return (
    <div
      ref={fold?.rootRef}
      data-slot="work-row"
      className={cn('flex min-w-0 flex-col', className)}
      {...props}>
      <div
        data-slot="work-row-header"
        onClick={openFromHeader}
        className={cn(
          'flex min-h-[36px] min-w-0 items-center gap-[12px] px-[12px] py-[8px] text-[13px]',
          // 11px holds the row's 44px presses inside a card that cuts what stands past it.
          topped && 'max-sm:pt-[11px] max-sm:text-[15px]',
          lone && 'roomy:py-[12px]',
          !oneLine && 'compact:flex-wrap compact:gap-y-[4px]',
          fold !== undefined &&
            'cursor-pointer transition-colors duration-fast hover:bg-accent max-sm:min-h-touch',
          // Its words go on under it, and the two are one press.
          topped &&
            '[@media(hover:hover)]:[&:has(+[data-slot=work-under]:hover)]:bg-accent',
        )}>
        {fold === undefined ? (
          <span className={contentClass}>{content}</span>
        ) : (
          <button
            type="button"
            data-slot="work-row-toggle"
            aria-expanded={open}
            aria-label={fold.toggleLabel}
            onClick={fold.onToggle}
            className={cn(
              contentClass,
              'rounded-md text-left text-[13px] font-normal focus-outline',
              topped &&
                cn(
                  'self-start max-sm:text-[15px]',
                  PHONE_TOUCH_REACH_TALL_CLASS,
                ),
              lone && 'roomy:-my-[12px] roomy:py-[12px]',
            )}>
            {content}
          </button>
        )}
        {figuresUnderState ? (
          <>
            {endsCell}
            <span
              data-slot="work-row-aside"
              className="grid shrink-0 grid-cols-[1fr_auto] gap-x-[12px] gap-y-[5px] self-start compact:contents">
              {figuresCell}
              {stateCell}
            </span>
          </>
        ) : (
          <>
            {figuresCell}
            {endsCell}
            {stateCell}
          </>
        )}
        {hasFigures ? <PhoneLineBreak className="compact:order-2" /> : null}
      </div>
      {notice}
      {fold !== undefined && open ? (
        <BlockCollapseContext.Provider value={fold.onCollapse}>
          <div data-slot="work-row-body" className={WORK_ROW_BODY_CLASS}>
            {children}
          </div>
        </BlockCollapseContext.Provider>
      ) : null}
    </div>
  );
}

/**
 * An open row's body spans the card, inset only by the row's own 12px: depth
 * is told by each nested box's own ground, never by an indent that grows.
 */
export const WORK_ROW_BODY_CLASS = 'px-[12px] pt-[2px] pb-[12px]';

/**
 * In a wrapping header, ends the first line below `sm`: what follows it (the
 * chips, the figures, the state) takes a line of its own on a phone and stays
 * inline on a wider screen.
 */
function PhoneLineBreak({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="phone-line-break"
      className={cn(
        'hidden compact:block compact:h-0 compact:basis-full',
        className,
      )}
    />
  );
}

/** The chip of a work row: a count, a CLI, a state word, a warning. */
export function WorkChip({
  children,
  tone = 'neutral',
  className,
  ...props
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'warning';
  className?: string;
} & Omit<React.ComponentProps<'span'>, 'children'>): React.JSX.Element {
  return (
    <span
      data-slot="work-chip"
      className={cn(
        'inline-flex h-[20px] shrink-0 items-center gap-[5px] rounded-[5px] bg-accent px-[7px] text-[11.5px] whitespace-nowrap',
        tone === 'warning' ? 'text-warning' : 'text-muted-foreground',
        className,
      )}
      {...props}>
      {children}
    </span>
  );
}

/** Rows of one work block, split by hairlines. */
export function WorkRows({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="work-rows"
      className={cn(
        'flex flex-col [&>*+*]:border-t [&>*+*]:border-border',
        className,
      )}>
      {children}
    </div>
  );
}

/**
 * Geniro web's SectionLabel — the transcript's section caption.
 *
 * The `[&_button]` half is load-bearing: `styles/global.css` gives every
 * `<button>` its own base type, so a button inside the caption would otherwise
 * keep its own size and ignore this one.
 */
export function SectionLabel({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <p className="m-0 mb-1 text-[10px] tracking-wide text-muted-foreground uppercase [&_button]:text-[10px] [&_button]:font-normal">
      {children}
    </p>
  );
}

/** Geniro web's InlineText: a tinted text panel clamped to a few lines. */
export function InlineClampText({
  text,
  accentClass,
  lines = 3,
  memoryKey,
}: {
  text: string;
  accentClass: string;
  lines?: number;
  /** Where Show more is remembered within the thread. */
  memoryKey?: string;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'rounded-lg px-3 py-2.5 text-[11px] leading-relaxed',
        accentClass,
      )}>
      <ClampedMarkdown
        text={text}
        lines={lines}
        slot="inline-clamp-text"
        className="text-[11px]"
        toggleClassName="text-[10px]"
        memoryKey={memoryKey}
      />
    </div>
  );
}

/** The block's REQUEST panel — what the nested work was asked to do. */
export function BlockRequest({
  label,
  text,
  memoryKey,
}: {
  label: React.ReactNode;
  text: string;
  memoryKey?: string;
}): React.JSX.Element {
  return (
    <div data-slot="block-request">
      <SectionLabel>{label}</SectionLabel>
      <InlineClampText
        text={text}
        memoryKey={memoryKey}
        accentClass="bg-secondary/20 border border-secondary/50 text-foreground"
      />
    </div>
  );
}

/** Success is claimed only by work that succeeded: anything else is framed without it. */
export function resultAccent(status: BlockStatus): string {
  switch (status) {
    case 'done':
      return 'bg-success/5 border border-success/40';
    case 'error':
      return 'bg-destructive/5 border border-destructive/40';
    default:
      return 'bg-muted/40 border border-border';
  }
}

/** The block's RESULT panel — what the nested work came back with. */
export function BlockResult({
  label,
  text,
  status,
  memoryKey,
}: {
  label: React.ReactNode;
  text: string;
  /** How the work that produced it ended. */
  status: BlockStatus;
  memoryKey?: string;
}): React.JSX.Element {
  return (
    <div data-slot="block-result">
      <SectionLabel>{label}</SectionLabel>
      <InlineClampText
        text={text}
        memoryKey={memoryKey}
        accentClass={cn(resultAccent(status), 'text-foreground')}
      />
    </div>
  );
}

/**
 * The block's figures: tools, tokens, context, cost — each drawn only when
 * something answers it. Set in 11.5px under the work they describe.
 */
export function BlockToolFooter({
  count,
  countTitle,
  tokens = null,
  costUsd = null,
  contextTokens = null,
  contextWindowTokens = null,
  note,
  action,
  className,
}: {
  count: number;
  /** What the count is OVER, where that is not the block on screen. */
  countTitle?: string;
  /** Input + output the work inside reported; null when unmeasured. */
  tokens?: number | null;
  /** What it cost; null when the CLI reported none. */
  costUsd?: number | null;
  /**
   * How full this agent's own context window is — drawn only when {@link tokens}
   * is absent. A different quantity from a turn's spend, so it is labelled
   * `ctx` and never shares the tokens slot.
   */
  contextTokens?: number | null;
  /** The window that reading is scaled against; null when unknown. */
  contextWindowTokens?: number | null;
  note?: React.ReactNode;
  /** A control drawn at the row's start, beside Collapse. */
  action?: React.ReactNode;
  className?: string;
}): React.JSX.Element | null {
  const showContext = tokens === null && contextTokens !== null;
  const collapse = useContext(BlockCollapseContext);
  if (
    count === 0 &&
    tokens === null &&
    costUsd === null &&
    !showContext &&
    !note &&
    !action &&
    collapse === null
  ) {
    return null;
  }
  return (
    <div
      data-slot="block-footer"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-hint',
        className,
      )}>
      {collapse === null ? null : (
        <button
          type="button"
          data-slot="block-footer-collapse"
          onClick={collapse}
          className="-ml-1 flex shrink-0 items-center gap-1 rounded-md px-1 py-0.5 text-[12px] text-muted-foreground transition-colors duration-fast hover:bg-accent hover:text-foreground focus-outline">
          <FoldChevron open className="size-[14px]" />
          Collapse
        </button>
      )}
      {action ? <span className="shrink-0">{action}</span> : null}
      {count === 0 ? null : (
        <span
          data-slot="block-footer-count"
          className="whitespace-nowrap tabular-nums"
          {...(countTitle === undefined ? {} : { title: countTitle })}>
          {count} tool{count === 1 ? '' : 's'}
        </span>
      )}
      {tokens === null ? null : (
        <span
          data-slot="block-footer-tokens"
          className="whitespace-nowrap tabular-nums">
          {formatTokens(tokens)} tokens
        </span>
      )}
      {showContext && contextTokens !== null ? (
        <span
          data-slot="block-footer-context"
          title={
            contextWindowTokens === null
              ? 'How full this agent’s context window is. This CLI reports no token usage per reply, so this is the only token figure it gives.'
              : `Context window ${formatTokens(contextTokens)} of ${formatTokens(contextWindowTokens)}. This CLI reports no token usage per reply, so this is the only token figure it gives.`
          }
          className="whitespace-nowrap tabular-nums">
          {formatTokens(contextTokens)} ctx
        </span>
      ) : null}
      {costUsd === null ? null : (
        <span
          data-slot="block-footer-cost"
          className="whitespace-nowrap tabular-nums">
          {formatExactUsd(costUsd)}
        </span>
      )}
      {note}
    </div>
  );
}

/** The block header's name line — the one identity both card kinds show. */
export function BlockTitle({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
      {children}
    </span>
  );
}

/**
 * The block's live line — what it is doing, while it is still doing it — led
 * by the same {@link Spinner} every other live row in the app carries.
 */
export function BlockPendingLine({
  children,
  pulse = true,
  clamp = 'none',
}: {
  children: React.ReactNode;
  /** Whether the line carries the live spinner; the text itself never animates. */
  pulse?: boolean;
  /** Whether a long line is cut to one. */
  clamp?: 'none' | 'one';
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'flex min-w-0 items-center gap-1',
        clamp === 'one' && 'flex-1',
      )}>
      {pulse ? <Spinner /> : null}
      <span
        data-slot="block-pending"
        className={cn(
          'text-[12px] text-muted-foreground',
          clamp === 'one' && 'block min-w-0 flex-1 truncate',
        )}>
        {children}
      </span>
    </span>
  );
}

/**
 * The block every nested work card is drawn on: one TranscriptCard-shaped
 * block whose header is the kind icon, the title and the counts, and whose
 * body is its rows, split by hairlines.
 *
 * `collapsible` makes the header a disclosure, shut unless `defaultOpen`. A
 * shut block shows its `summary` line; an open one its rows. `headerAction`
 * sits beside the disclosure, never inside it.
 */
export function BlockShell({
  eyebrow,
  eyebrowIcon,
  title,
  meta,
  status,
  statusTitle,
  statusTime,
  needsYou = false,
  collapsible = false,
  defaultOpen = false,
  toggleLabel,
  headerAction,
  figures,
  figuresInline = false,
  figuresAtStart = false,
  summary,
  attached,
  memoryKey,
  flushBody = false,
  fitsColumn = false,
  children,
}: {
  /** The kind of block, for a screen reader; sighted readers get {@link eyebrowIcon}. */
  eyebrow: string;
  /** The glyph that stands for {@link eyebrow} on the header. */
  eyebrowIcon: React.ReactNode;
  /** The block's title: "Team activity", a sub-agent's title, a workflow name. */
  title: React.ReactNode;
  /** Counts beside the title, in the hint tone: "7 calls · 2 running". */
  meta?: React.ReactNode;
  /** The block's own state, drawn at the header's right when it has one. */
  status?: BlockStatus;
  statusTitle?: string;
  /** The clock beside the block's state. */
  statusTime?: React.ReactNode;
  /** Draws the attention bar and the attention kind icon. */
  needsYou?: boolean;
  /** A control beside the header, outside the disclosure. */
  headerAction?: React.ReactNode;
  /**
   * The block's figures beside its state. On a phone they move to a second
   * line with the state, so the title keeps the first line to itself.
   */
  figures?: React.ReactNode;
  /**
   * Keeps the header one line on a phone: the figures stay beside the title,
   * the kind glyph is left off, and only the title gives way when the line is
   * short, never a count or a figure.
   */
  figuresInline?: boolean;
  /** Keeps a phone's figures line at the left when no state stands beside it. */
  figuresAtStart?: boolean;
  /** One line of where this block has got to, shown only while it is SHUT. */
  summary?: React.ReactNode;
  /** Drawn under the body, or under the summary while the block is shut: what a header control shows on its own press. */
  attached?: React.ReactNode;
  /** Where the fold is remembered within the open thread. */
  memoryKey?: string;
  /** The body's rows carry the card's inset themselves, so it adds none. */
  flushBody?: boolean;
  /**
   * Draws the phone's layout (`compact:`) while the block is narrower than
   * 480px, whatever the window is: a thread column squeezed by a side panel is
   * as narrow as a phone's (`global.css`).
   */
  fitsColumn?: boolean;
  children: React.ReactNode;
} & (
  | {
      collapsible: true;
      /** Accessible name for the disclosure button. */
      toggleLabel: string;
      /** Open even though it can be folded; re-read on every render. */
      defaultOpen?: boolean;
    }
  | { collapsible?: false; toggleLabel?: never; defaultOpen?: never }
)): React.JSX.Element {
  const fold = useWorkFold({ memoryKey, collapsible, defaultOpen });
  const { open, rootRef, jumpToEnd } = fold;
  const kindIcon = (
    <span
      className={cn(
        'flex shrink-0 items-center text-muted-foreground [&_svg]:size-[14px]',
        figuresInline && 'compact:[&_svg]:hidden',
      )}>
      {eyebrowIcon}
      <span className="sr-only">{eyebrow}</span>
    </span>
  );
  const identity = (
    <>
      {collapsible ? (
        <FoldChevron open={open} className="size-[14px] text-hint" />
      ) : null}
      {kindIcon}
      <RowText className="font-medium text-foreground">{title}</RowText>
      {meta === undefined || meta === null ? null : (
        <span
          data-slot="block-meta"
          className="shrink-0 text-[12px] whitespace-nowrap text-hint">
          {meta}
        </span>
      )}
    </>
  );
  const hasFigures = figures !== undefined && figures !== null;
  const stateMark =
    status === undefined ? null : (
      <BlockStateMark status={status} time={statusTime} title={statusTitle} />
    );
  const aside =
    (collapsible && open) || headerAction || hasFigures || stateMark ? (
      <span
        data-slot="block-aside"
        className="ml-auto flex shrink-0 items-center gap-[8px] pl-[8px] text-[12px] whitespace-nowrap text-hint compact:contents">
        {collapsible && open ? (
          <button
            type="button"
            data-slot="block-jump-to-end"
            title="Scroll to the latest message in this block"
            onClick={jumpToEnd}
            className="flex shrink-0 items-center gap-1 rounded-md px-1 py-0.5 text-[12px] text-muted-foreground transition-colors duration-fast hover:bg-accent hover:text-foreground focus-outline compact:order-1">
            <ChevronDown aria-hidden="true" className="size-[14px]" />
            <span className="compact:sr-only">Jump to end</span>
          </button>
        ) : null}
        {hasFigures ? (
          <span
            data-slot="block-figures"
            className={cn(
              'flex min-w-0 items-center',
              figuresInline ? 'shrink-0 tight:min-h-[28px]' : 'compact:order-4',
              stateMark === null && !figuresAtStart && 'compact:ml-auto',
            )}>
            {figures}
          </span>
        ) : null}
        {headerAction ? (
          <span className="flex shrink-0 items-center compact:order-1">
            {headerAction}
          </span>
        ) : null}
        {stateMark === null ? null : (
          <span
            className={cn(
              'flex shrink-0 items-center',
              hasFigures && 'compact:order-5 compact:ml-auto',
            )}>
            {stateMark}
          </span>
        )}
      </span>
    ) : null;
  const headerRow =
    'flex min-h-[36px] min-w-0 items-center gap-[8px] pr-[10px] pl-[12px] text-[13px]';
  return (
    <div
      ref={rootRef}
      data-role="block-shell"
      data-needs-you={needsYou ? '' : undefined}
      data-fits-column={fitsColumn ? '' : undefined}
      className={cn(
        'group/card relative w-full min-w-0 overflow-hidden rounded-card bg-card text-[13px] text-foreground',
        fitsColumn && '@container/work-block',
      )}>
      {needsYou ? (
        <span
          aria-hidden="true"
          className="absolute top-[11px] bottom-[11px] left-[11px] w-[3px] bg-attention"
        />
      ) : null}
      <div
        data-slot="block-header"
        className={cn(
          headerRow,
          collapsible && 'transition-colors duration-fast hover:bg-accent',
          open && 'border-b border-border',
          hasFigures &&
            !figuresInline &&
            'compact:flex-wrap compact:gap-y-[2px] compact:pb-[6px]',
          figuresInline && 'compact:gap-[6px] tight:flex-wrap tight:gap-y-0',
        )}>
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={toggleLabel}
            onClick={fold.toggle}
            className={cn(
              'flex min-h-[36px] min-w-0 flex-1 items-center gap-[8px] rounded-md text-left text-[13px] font-normal focus-outline',
              figuresInline && 'compact:gap-[6px] tight:flex-auto',
            )}>
            {identity}
          </button>
        ) : (
          <div
            className={cn(
              'flex min-w-0 flex-1 items-center gap-[8px]',
              figuresInline &&
                'compact:gap-[6px] tight:min-h-[36px] tight:flex-auto',
            )}>
            {identity}
          </div>
        )}
        {aside}
        {hasFigures && !figuresInline ? (
          <PhoneLineBreak className="compact:order-3" />
        ) : null}
      </div>
      {open ? (
        <BlockCollapseContext.Provider
          value={collapsible ? fold.collapse : null}>
          {flushBody ? (
            <div data-slot="block-body">{children}</div>
          ) : (
            <TranscriptCardBody
              data-slot="block-body"
              className="flex flex-col gap-[8px] pt-[10px]">
              {children}
            </TranscriptCardBody>
          )}
        </BlockCollapseContext.Provider>
      ) : summary ? (
        <div
          data-slot="block-summary"
          className="flex items-center gap-[8px] px-[12px] pt-[6px] pb-[9px] text-[12px] text-muted-foreground">
          {summary}
        </div>
      ) : null}
      {attached}
    </div>
  );
}
