import { Check, CircleSlash, type LucideIcon, X } from 'lucide-react';
import type * as React from 'react';
import { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';

import { AttentionBar } from './attention-bar';
import { FoldChevron } from './ui/fold-chevron';
import { Row, RowText } from './ui/row';
import { PHONE_TOUCH_ROW_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

/**
 * The one block of the transcript: a tonal ground, radius 10, no border. A card
 * that needs the user carries the straight attention bar and an attention kind
 * icon; in the dock, whose frame it fills, its title says it in the attention
 * ink instead of the bar. A card drawn inside one that already carries the bar draws neither a bar nor a
 * ground of its own, so it never covers that bar; the bar also stands above
 * the card's sticky footer.
 */
export function TranscriptCard({
  needsYou = false,
  docked = false,
  className,
  children,
  ...props
}: {
  needsYou?: boolean;
  docked?: boolean;
} & React.ComponentProps<'div'>): React.JSX.Element {
  const caption = useContext(CardCaptionContext);
  const layout = useCardLayout();
  const barAbove = useContext(AttentionBarAboveContext);
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);
  return (
    <div
      data-slot="transcript-card"
      data-needs-you={needsYou ? '' : undefined}
      className={cn(
        'group/card relative min-w-0 rounded-card bg-card text-[13px] text-foreground',
        // Clipped without becoming a scroller, so its footer can stick to the dock's foot.
        layout === 'docked' ? 'overflow-clip' : 'overflow-hidden',
        (barAbove || layout === 'row') && 'bg-transparent',
        docked && 'shadow-[0_0_0_1px_var(--border)]',
        className,
      )}
      {...props}>
      {needsYou && !barAbove && layout === 'chat' ? (
        <AttentionBar inset="card" className="z-[2]" />
      ) : null}
      <AttentionBarAboveContext.Provider value={barAbove || needsYou}>
        <CardCaptionContext.Provider value={null}>
          <HeaderCaptionContext.Provider value={caption}>
            <CardFooterSlotContext.Provider
              value={layout === 'docked' ? footerSlot : null}>
              {children}
            </CardFooterSlotContext.Provider>
          </HeaderCaptionContext.Provider>
        </CardCaptionContext.Provider>
      </AttentionBarAboveContext.Provider>
      {layout === 'docked' ? (
        <div
          ref={setFooterSlot}
          data-slot="transcript-card-footer-slot"
          className="contents"
        />
      ) : null}
    </div>
  );
}

const AttentionBarAboveContext = createContext(false);
const CardCaptionContext = createContext<React.ReactNode>(null);
const HeaderCaptionContext = createContext<React.ReactNode>(null);
const CardFooterSlotContext = createContext<HTMLDivElement | null>(null);
const CardFootContext = createContext<HTMLDivElement | null>(null);

/** Where the footers of the cards below are drawn, out of what scrolls: the foot of the Needs you window. */
export const CardFootProvider = CardFootContext.Provider;

/**
 * A muted line the card's own header draws under its title — where a card
 * came from, said by whoever draws the card around it. Only the outermost card
 * below it takes the line, never one nested inside that card.
 */
export const CardCaptionProvider = CardCaptionContext.Provider;

/** The caption a card with a header of its own draws under it. */
export function useCardCaption(): React.ReactNode {
  return useContext(HeaderCaptionContext);
}

/** The room a docked card's first line leaves the dock's own controls at its end. */
export const DOCK_CONTROLS_ROOM_CLASS =
  'in-data-[slot=pinned-request-cards]:pr-(--dock-controls)';

/**
 * A card's head while it is docked above the composer: it stays in sight as the
 * card scrolls under it, and leaves the dock's own controls their room at its
 * end. Typed in under a phone's keyboard it scrolls away, so the answer has it.
 */
export const DOCKED_HEAD_CLASS =
  'in-data-[slot=pinned-request-cards]:sticky in-data-[slot=pinned-request-cards]:top-0 in-data-[slot=pinned-request-cards]:z-[2] in-data-[slot=pinned-request-cards]:bg-card in-data-answering:static ' +
  DOCK_CONTROLS_ROOM_CLASS;

const DockedHeadAboveContext = createContext(false);

/** Says that the cards below stand under a docked head of their own card: one head holds the top, and theirs scroll away under it. */
export const DockedHeadAboveProvider = DockedHeadAboveContext.Provider;

/** `DOCKED_HEAD_CLASS` for a head another docked head may stand over. */
export function useDockedHeadClass(): string {
  return useContext(DockedHeadAboveContext)
    ? DOCK_CONTROLS_ROOM_CLASS
    : DOCKED_HEAD_CLASS;
}

/** On a phone a docked head with a wrapping title runs to the card's edge; `TITLE_BESIDE_CONTROLS_CLASS` keeps its first line off the dock's controls. */
export const WRAPPED_HEAD_CLASS =
  'max-sm:in-data-[slot=pinned-request-cards]:pr-[12px]';

/** The title of such a head: an empty float as tall as its first line holds the controls' room, and the lines under it take the card's width. The caller gives the float its height. */
export const TITLE_BESIDE_CONTROLS_CLASS =
  "max-sm:before:float-right max-sm:before:w-[calc(var(--dock-controls,12px)-12px)] max-sm:before:content-['']";

/**
 * A card's header row, 36px: kind icon, title, a muted meta, and whatever the
 * card puts at the right (a count, a state, Open and a menu).
 */
export function TranscriptCardHeader({
  icon,
  title,
  chips,
  meta,
  aside,
  wraps = false,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  /** For a title the user must read whole before answering: it wraps, and a meta it leaves no room for goes under it. */
  wraps?: boolean;
  /**
   * Labels drawn after the title on the same line (a thread's pull request,
   * board card and project). In the gallery the title keeps its width up to
   * half the row and the labels give way, so the thread stays readable.
   */
  chips?: React.ReactNode;
  meta?: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  const layout = useCardLayout();
  const dockedHead = useDockedHeadClass();
  const gallery = layout === 'gallery';
  const caption = useContext(HeaderCaptionContext);
  const titleAlone = [chips, meta, aside].every(
    (part) => part === undefined || part === null,
  );
  const wrapsUnderControls = wraps && titleAlone && layout === 'docked';
  const words = (
    <RowText
      className={cn(
        'font-medium',
        wraps && 'leading-[22px] whitespace-normal wrap-anywhere',
        wrapsUnderControls && [
          'max-sm:flex-1 max-sm:before:h-[22px]',
          TITLE_BESIDE_CONTROLS_CLASS,
        ],
        layout === 'docked' &&
          'group-data-[needs-you]/card:text-attention max-sm:text-[15px]',
        gallery && !wraps && 'max-sm:flex-1 max-sm:basis-0',
        gallery && !wraps && !titleAlone && 'sm:max-w-1/2 sm:shrink-0',
      )}>
      {title}
    </RowText>
  );
  const detail =
    meta === undefined || meta === null ? null : (
      <span
        className={cn(
          'min-w-0 text-[12px] text-hint',
          wraps
            ? 'flex min-h-[22px] max-w-full items-center wrap-anywhere'
            : 'max-w-1/2 shrink-0 truncate',
        )}>
        {meta}
      </span>
    );
  const row = (
    <Row
      gap={2}
      data-slot="transcript-card-header"
      className={cn(
        'min-h-[36px] pr-[10px] pl-[12px] text-[13px]',
        gallery && !wraps && 'max-sm:flex-wrap max-sm:gap-y-1',
        wraps && 'items-start py-[7px] pr-[12px]',
        'group-data-[needs-you]/card:[&>[data-slot=card-kind-icon]]:text-attention',
        dockedHead,
        wrapsUnderControls && WRAPPED_HEAD_CLASS,
        className,
      )}>
      {icon === undefined ? null : (
        <span
          data-slot="card-kind-icon"
          className={cn(
            'flex shrink-0 items-center text-muted-foreground [&_svg]:size-[14px]',
            wraps && 'h-[22px]',
          )}>
          {icon}
        </span>
      )}
      {wraps && detail !== null ? (
        <div className="flex min-w-0 flex-1 flex-wrap gap-x-[8px]">
          {words}
          {detail}
        </div>
      ) : (
        words
      )}
      {chips === undefined || chips === null ? null : (
        <span
          data-slot="transcript-card-chips"
          className={cn(
            'flex min-w-0 shrink items-center gap-1.5 has-[[data-whole]]:shrink-0',
            gallery && 'max-sm:basis-full',
          )}>
          {chips}
        </span>
      )}
      {wraps ? null : detail}
      {aside === undefined || aside === null ? null : (
        <Row
          gap={2}
          className={cn(
            'ml-auto shrink-0 pl-[8px] text-[12px] whitespace-nowrap text-hint',
            wraps && 'h-[22px]',
          )}>
          {aside}
        </Row>
      )}
    </Row>
  );
  if (caption === null || caption === undefined) {
    return row;
  }
  return (
    <div className="min-w-0">
      {row}
      <Row
        data-slot="transcript-card-caption"
        className={cn(
          '-mt-[6px] pr-[10px] pb-[6px] text-[12px] text-muted-foreground',
          icon === undefined ? 'pl-[12px]' : 'pl-[34px]',
        )}>
        {caption}
      </Row>
    </div>
  );
}

/** A card's body: 12px at the sides and the bottom; as the card's first block, 10px above too, so its first line sits where a header's would. */
export function TranscriptCardBody({
  className,
  ...props
}: React.ComponentProps<'div'>): React.JSX.Element {
  return (
    <div
      data-slot="transcript-card-body"
      className={cn('px-[12px] pb-[12px] first:pt-[10px]', className)}
      {...props}
    />
  );
}

export type CardLayout = 'chat' | 'gallery' | 'docked' | 'row';

const CardLayoutContext = createContext<CardLayout>('chat');

/** The layout the cards below it take: the Needs you gallery draws its own title row and a footer bar with the age; the manager chat keeps its look; a card docked above the composer leaves its fold to the dock's header row; one in the row of the chat that asked draws only what is asked and how to answer, on the row's own ground. */
export const CardLayoutProvider = CardLayoutContext.Provider;

export function useCardLayout(): CardLayout {
  return useContext(CardLayoutContext);
}

/** A plain action button in a gallery card's row: the sheet's button on a desk, 44px tall on a phone. */
export const GALLERY_ACTION_CLASS = 'max-sm:h-[44px]';

/**
 * A card's action row: buttons 8px apart, the primary first and a refusal
 * pushed to the right. In the gallery it stands on the window's own foot
 * (`CardFootProvider`) and each button takes the phone's
 * touch height (`GALLERY_ACTION_CLASS`). Docked above the composer it sticks
 * to the dock's foot while the card scrolls behind it, so the way to answer
 * stays in sight.
 */
export function TranscriptCardFooter({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactNode {
  const layout = useCardLayout();
  const slot = useContext(CardFooterSlotContext);
  const foot = useContext(CardFootContext);
  const portalled = layout === 'docked' && slot !== null;
  const onFoot = layout === 'gallery' && foot !== null;
  const footer = (
    <div
      data-slot="transcript-card-footer"
      data-layout={layout}
      className={cn(
        'flex flex-wrap items-center gap-[8px]',
        !onFoot && 'px-[12px] pb-[12px]',
        layout === 'gallery' &&
          !onFoot &&
          'mt-[4px] border-t border-border/60 pt-[12px] max-sm:gap-y-[10px]',
        layout === 'docked' &&
          '-mt-[4px] sticky -bottom-(--dock-foot,0px) z-[1] border-t border-border/60 bg-card pt-[10px]',
        className,
        portalled && 'px-[12px] pb-[12px]',
      )}
      {...props}
    />
  );
  return portalled
    ? createPortal(footer, slot)
    : onFoot
      ? createPortal(footer, foot)
      : footer;
}

/** The age of a gallery card, the last item of its footer bar; nothing in the chat. */
export function CardAge({
  children,
}: {
  children?: React.ReactNode;
}): React.JSX.Element | null {
  const layout = useCardLayout();
  if (
    layout !== 'gallery' ||
    children === null ||
    children === undefined ||
    children === false ||
    children === ''
  ) {
    return null;
  }
  return (
    <span
      data-slot="transcript-card-age"
      className="text-[12px] whitespace-nowrap text-hint tabular-nums">
      {children}
    </span>
  );
}

/**
 * An event in the transcript — a milestone, a memory write, a team note, a
 * goal: one quiet line, icon, what happened, the time. Never a card.
 * `wrapOnPhone` lets the line wrap below `sm` instead of being cut, for an
 * event whose words a phone must be able to read (a refusal's reason).
 * `peek` is for a row whose words are one `EVENT_ROW_PEEK_TRIGGER_CLASS`
 * press: its backdrop reaches 4px past the words, so the row's clip is drawn
 * 4px wider on each side, by padding the negative margin takes back.
 * `result` stands after the words and is never cut: the words give way first.
 * Where the words wrap (`wrapOnPhone` below `sm`, `wraps` on every width,
 * for words a reader must see whole, as a refusal's reason) the result moves
 * under them once they need the whole width, rather than squeezing them.
 */
export function EventRow({
  icon,
  children,
  time,
  result,
  wrapOnPhone = false,
  wraps = false,
  peek = false,
  className,
  ...props
}: {
  icon: React.ReactNode;
  time?: React.ReactNode;
  result?: React.ReactNode;
  wrapOnPhone?: boolean;
  wraps?: boolean;
  peek?: boolean;
} & Omit<React.ComponentProps<'div'>, 'children'> & {
    children: React.ReactNode;
  }): React.JSX.Element {
  const alone = result === undefined || result === null;
  const firstLine = 'py-[calc((24px-1lh)/2)]';
  const words = (
    <RowText
      wrapOnPhone={wrapOnPhone}
      className={cn(
        peek && '-mx-1 px-1',
        wraps && 'whitespace-normal break-words',
        wraps && alone && firstLine,
      )}>
      {children}
    </RowText>
  );
  return (
    <Row
      gap={2}
      data-slot="event-row"
      className={cn(
        'min-h-[24px] text-[12.5px] text-muted-foreground max-sm:text-[13px] [&_b]:font-medium [&_b]:text-foreground',
        wraps && 'items-start',
        className,
      )}
      {...props}>
      <span
        className={cn(
          'flex shrink-0 items-center text-hint [&_svg]:size-[14px]',
          wraps && 'h-[24px]',
        )}>
        {icon}
      </span>
      {alone ? (
        words
      ) : (
        <span
          data-slot="event-row-words"
          className={cn(
            'flex min-w-0 items-center',
            wraps
              ? cn('flex-wrap', firstLine)
              : wrapOnPhone && 'max-sm:flex-wrap',
          )}>
          {words}
          <span
            data-slot="event-row-result"
            className={cn(
              '-ml-[4.5px] shrink-0 whitespace-nowrap',
              wraps
                ? 'ml-0 min-w-0 shrink whitespace-normal'
                : wrapOnPhone &&
                    'max-sm:ml-0 max-sm:min-w-0 max-sm:shrink max-sm:whitespace-normal',
            )}>
            {result}
          </span>
        </span>
      )}
      {time === undefined || time === null ? null : (
        <span
          className={cn(
            'ml-auto shrink-0 pl-[8px] text-[12px] text-hint tabular-nums',
            wraps && 'flex h-[24px] items-center',
          )}>
          {time}
        </span>
      )}
    </Row>
  );
}

/**
 * The press inside an {@link EventRow}'s words that opens a panel of entries
 * (memory, knowledge). Its box reaches 4px past the text on each side and is
 * capped 8px over the text's own width, so the words fit; the row takes
 * `peek` to hold that 4px inside its own clip, and `RowText` stops clipping
 * while it holds the keyboard's focus, so its ring is drawn whole.
 */
export const EVENT_ROW_PEEK_TRIGGER_CLASS =
  '-mx-1 w-max max-w-[calc(100%+8px)] min-w-0 rounded-md px-1 text-left text-[12.5px] font-normal hover:bg-accent/50 hover:text-foreground max-sm:min-h-touch max-sm:text-[13px]';

/** The panel such a press opens: 28rem, capped at the width the popover leaves it (on a phone, the window between its margins less its own border and padding). */
export const EVENT_ROW_PEEK_PANEL_CLASS =
  'flex max-h-[min(24rem,60vh)] w-[28rem] max-w-full flex-col divide-y divide-border/60 overflow-y-auto';

/** The words inside that press: cut to the row with an ellipsis, wrapping on a phone when `wraps`. */
export function eventRowPeekWordsClass(wraps: boolean): string {
  return cn(
    'min-w-0 truncate',
    wraps && 'max-sm:break-words max-sm:whitespace-normal',
  );
}

/** What came of a card, for its glyph: let through, refused, or closed with no answer. */
export type ReceiptOutcome = 'yes' | 'no' | 'closed';

export const RECEIPT_LOOK: Record<
  ReceiptOutcome,
  { icon: LucideIcon; className: string }
> = {
  yes: { icon: Check, className: 'text-success' },
  no: { icon: X, className: 'text-destructive' },
  closed: { icon: CircleSlash, className: 'text-hint' },
};

/** The outcome of a verdict; null where the card closed with no answer. */
export function receiptOutcome(verdict: boolean | null): ReceiptOutcome {
  return verdict === null ? 'closed' : verdict ? 'yes' : 'no';
}

/** The user's note as an answered card's one line quotes it; null when there is none. */
export function noteLine(note: string | null | undefined): string | null {
  const words = note?.replace(/\s+/g, ' ').trim() ?? '';
  return words === '' ? null : `You wrote: “${words}”`;
}

/**
 * One line saying what the user answered — "You approved · pnpm db:migrate ·
 * 15:31" — with a glyph in the outcome's colour: the verdict at an answered
 * card's foot, or, given `onToggle`, a receipt that opens onto the card. A
 * receipt that opens is a row of its own on a phone: 44px tall, its time left
 * out, and only what it was about cut.
 */
export function ReceiptRow({
  outcome,
  verb,
  detail,
  time,
  open,
  onToggle,
  children,
  className,
  whole = false,
  slot,
  title,
  toggleRef,
  note = null,
}: {
  outcome: ReceiptOutcome;
  /** "You approved", "You answered", "You declined". */
  verb: string;
  detail?: React.ReactNode;
  time?: React.ReactNode;
  open?: boolean;
  onToggle?: () => void;
  /** The answered card, drawn under the line while open. */
  children?: React.ReactNode;
  className?: string;
  /** `verb` is never cut: the detail gives way, and it wraps once that is gone. */
  whole?: boolean;
  /** The `data-slot` of the press, given `onToggle`. */
  slot?: string;
  title?: string;
  toggleRef?: React.Ref<HTMLButtonElement>;
  /** What the user wrote beside the answer: a line of its own, part of the press. */
  note?: string | null;
}): React.JSX.Element {
  const pressed = onToggle !== undefined;
  const wrote = noteLine(note);
  const { icon: Glyph, className: tint } = RECEIPT_LOOK[outcome];
  const line = (
    <>
      <span
        data-slot="receipt-glyph"
        className={cn('flex shrink-0 items-center [&_svg]:size-[14px]', tint)}>
        <Glyph aria-hidden="true" />
      </span>
      <span
        data-slot="receipt-verb"
        data-whole={whole || undefined}
        className={cn(
          'font-medium text-foreground',
          whole ? 'min-w-0 break-words' : 'shrink-0',
        )}>
        {verb}
      </span>
      {detail === undefined || detail === null ? null : (
        <RowText data-receipt="detail" className={cn(whole && 'shrink-[999]')}>
          {detail}
        </RowText>
      )}
      {time === undefined || time === null ? null : (
        <span
          data-slot="receipt-time"
          className={cn(
            'ml-auto shrink-0 pl-[8px] text-[12px] text-hint tabular-nums',
            pressed && 'max-sm:hidden',
          )}>
          {time}
        </span>
      )}
      {!pressed ? null : (
        <FoldChevron
          open={open === true}
          className={cn(
            'size-[14px] text-hint',
            time === undefined || time === null ? 'ml-auto' : 'max-sm:ml-auto',
          )}
        />
      )}
    </>
  );
  return (
    <div data-slot="receipt" className={cn('min-w-0', className)}>
      {onToggle === undefined ? (
        <Row
          gap={2}
          className="min-h-[24px] text-[12.5px] text-muted-foreground">
          {line}
        </Row>
      ) : (
        <button
          ref={toggleRef}
          type="button"
          data-slot={slot}
          title={title}
          aria-expanded={open === true}
          onClick={onToggle}
          className={cn(
            'flex min-h-[24px] w-full min-w-0 cursor-pointer items-center gap-[8px] rounded-md text-left text-[12.5px] text-muted-foreground transition-colors is-hover:text-foreground focus-outline-inset max-sm:text-[13px]',
            wrote !== null &&
              'flex-col items-stretch justify-center gap-0 max-sm:py-[4px]',
            PHONE_TOUCH_ROW_CLASS,
          )}>
          {wrote === null ? (
            line
          ) : (
            <>
              <span className="flex min-h-[24px] min-w-0 items-center gap-[8px]">
                {line}
              </span>
              <span
                data-slot="receipt-note"
                title={wrote}
                className="truncate pl-[22px] text-[12px] leading-[16px] max-sm:text-[13px] max-sm:leading-[18px]">
                {wrote}
              </span>
            </>
          )}
        </button>
      )}
      {open === true && children !== undefined ? (
        <div className="mt-[6px]">{children}</div>
      ) : null}
    </div>
  );
}
