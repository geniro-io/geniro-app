import { cva } from 'class-variance-authority';
import { CircleCheck, CircleX, GalleryVerticalEnd } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { formatRelativeTime } from '../chats/relative-time';
import { AttentionBar } from '../components/attention-bar';
import { CountBadge } from '../components/count-badge';
import { useLiveValue } from '../components/live-value';
import { ThreadFace } from '../components/thread-face';
import { Button } from '../components/ui/button';
import { PaletteDot } from '../components/ui/palette-dot';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { usePersistedFlag } from '../components/use-persisted-flag';
import {
  ATTENTION_GROUP_LOOK,
  ATTENTION_GROUP_OF,
  attentionKindTint,
} from './attention-kinds';
import { type InboxStore, type InboxView, needsYouOf } from './inbox-store';
import type { InboxStackView } from './inbox-words';
import { type AttentionKind, attentionSplitText } from './use-attention-cards';
import { useStackMotion } from './use-stack-motion';

/** How long "All clear" stands before the stack gives its place back. */
const CLEAR_MS = 3_000;

/** How many cards this device last saw, for the placeholder of the first read. */
const LAST_SEEN_KEY = 'chats.inboxLastSeen';

export const INBOX_CARDS_HIDDEN_KEY = 'chats.inboxCardsHidden';

export function useInboxCardsHidden(): ReturnType<typeof usePersistedFlag> {
  return usePersistedFlag(INBOX_CARDS_HIDDEN_KEY, false);
}

/**
 * Hides the stack and brings it back, on this device alone. While hidden it
 * wears the count the stack would, over its corner, so its own width never
 * changes.
 */
export function InboxCardsToggle({
  store,
  hidden,
  onChange,
}: {
  store: InboxStore;
  hidden: boolean;
  onChange: (hidden: boolean) => void;
}): React.JSX.Element {
  const view = useLiveValue(store.view);
  const count = needsYouOf(view);
  const { later } = view.counts;
  const act = hidden ? 'Show inbox cards' : 'Hide inbox cards';
  const reading =
    view.failure !== null
      ? 'Needs you did not load'
      : hidden && count === 0 && later > 0
        ? `${later} later`
        : act;
  return (
    <span className="relative inline-flex">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="inbox-cards-toggle"
        aria-label={`${act}, ${inboxCountWords(view)}`}
        title={reading}
        className={cn(PHONE_TOUCH_TILE_CLASS, !hidden && 'text-foreground')}
        onClick={() => onChange(!hidden)}>
        <GalleryVerticalEnd className="shrink-0" />
      </Button>
      {hidden && count !== null && count > 0 ? (
        <CountBadge
          count={count}
          size="rail"
          className="pointer-events-none absolute top-[calc(50%-20px)] right-[calc(50%-20px)]"
        />
      ) : null}
    </span>
  );
}

type Shape =
  | { kind: 'cards'; stack: InboxStackView; view: InboxView }
  | { kind: 'loading'; many: boolean }
  | { kind: 'failed' }
  | { kind: 'clear' }
  | { kind: 'none' };

/** "7 need you, 1 later", in words a reader hears. */
export function inboxCountWords(view: InboxView): string {
  const count = needsYouOf(view);
  if (view.failure !== null) {
    return 'Needs you did not load';
  }
  if (count === null) {
    return 'loading';
  }
  const parts = [
    ...(count > 0 ? [`${count} ${count === 1 ? 'needs' : 'need'} you`] : []),
    ...(view.counts.later > 0 ? [`${view.counts.later} later`] : []),
  ];
  return parts.length === 0 ? 'nothing waits' : parts.join(', ');
}

function StackCount({ view }: { view: InboxView }): React.JSX.Element | null {
  const count = needsYouOf(view);
  const { later } = view.counts;
  if (count === null || (count === 0 && later === 0)) {
    return null;
  }
  return (
    <span
      data-slot="inbox-stack-count"
      title={attentionSplitText(view.counts)}
      className="flex shrink-0 items-center gap-[6px]">
      {count === 0 ? null : (
        <CountBadge
          count={count}
          className="h-[18px] min-w-[18px] text-[11px]"
        />
      )}
      {later === 0 ? null : (
        <span className="text-[11.5px] whitespace-nowrap text-hint tabular-nums">
          {count === 0 ? `${later} later` : `+${later}`}
        </span>
      )}
    </span>
  );
}

const CHIP_CLASS =
  'pointer-events-auto relative flex h-[26px] shrink-0 cursor-pointer items-center rounded-control bg-accent px-[10px] text-[12.5px] font-medium whitespace-nowrap text-foreground transition-colors duration-fast ease-standard focus-outline is-hover:bg-[color-mix(in_srgb,var(--accent),var(--foreground)_9%)] max-sm:h-[36px] max-sm:px-[14px] max-sm:text-[13.5px] max-sm:after:absolute max-sm:after:-inset-x-[3px] max-sm:after:-inset-y-[4px]';

/** How many options fit whole on one line, given each chip's width and the width of the "+N" that would stand for the rest. */
export function optionsThatFit(
  widths: readonly number[],
  room: number,
  moreWidth: number,
  gap: number,
): number {
  let used = 0;
  let fits = 0;
  for (const [at, width] of widths.entries()) {
    const rest = at < widths.length - 1 ? moreWidth + gap : 0;
    if (used + width + rest > room) {
      break;
    }
    used += width + gap;
    fits += 1;
  }
  return fits;
}

const CHIP_GAP = 6;

function OptionChips({
  options,
  onOpen,
}: {
  options: readonly string[];
  onOpen: (option: string | null) => void;
}): React.JSX.Element {
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(0);
  useLayoutEffect(() => {
    const measure = (): void => {
      if (row.current === null || ruler.current === null) {
        return;
      }
      const widths = [...ruler.current.children].map(
        (chip) => chip.getBoundingClientRect().width,
      );
      const more = widths.pop() ?? 0;
      setFits(optionsThatFit(widths, row.current.clientWidth, more, CHIP_GAP));
    };
    measure();
    if (row.current === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [options]);
  const left = options.length - fits;
  return (
    <div ref={row} className="relative flex min-w-0 gap-[6px]">
      <div
        ref={ruler}
        aria-hidden="true"
        inert
        className="invisible absolute flex">
        {[...options, `+${options.length}`].map((option, at) => (
          <span key={at} className={CHIP_CLASS}>
            {option}
          </span>
        ))}
      </div>
      {options.slice(0, fits).map((option, at) => (
        <button
          key={at}
          type="button"
          data-slot="inbox-stack-option"
          title="Open with this choice marked"
          className={CHIP_CLASS}
          onClick={() => onOpen(option)}>
          {option}
        </button>
      ))}
      {left === 0 ? null : (
        <button
          type="button"
          data-slot="inbox-stack-more"
          aria-label={fits === 0 ? 'Answer' : `All ${options.length} options`}
          className={cn(CHIP_CLASS, fits > 0 && 'text-muted-foreground')}
          onClick={() => onOpen(null)}>
          {fits === 0 ? 'Answer' : `+${left}`}
        </button>
      )}
    </div>
  );
}

const cardVariants = cva(
  'absolute rounded-[12px] bg-card shadow-[0_0_0_1px_var(--border)]',
);

const EDGE_CLASS = [
  'inset-x-[9px]',
  'inset-x-[18px]',
  'inset-x-[27px]',
] as const;

/** The edges of the cards under the first, deepest first. */
function Edges({
  behind,
  line,
}: {
  behind: readonly AttentionKind[];
  line: boolean;
}): React.JSX.Element {
  const shown = line ? behind.slice(0, 1) : behind;
  return (
    <>
      {shown
        .map((kind, at) => (
          <span
            key={at}
            aria-hidden="true"
            className={cn(
              cardVariants(),
              'h-[60px]',
              line && 'h-[26px]',
              attentionKindTint(kind),
              at === 0
                ? 'bg-[color-mix(in_srgb,var(--tint)_9%,var(--card))]'
                : 'bg-[color-mix(in_srgb,var(--tint)_14%,var(--card))]',
              EDGE_CLASS[at],
            )}
            style={{ bottom: line ? 0 : 14 - at * 7 }}
          />
        ))
        .reverse()}
    </>
  );
}

function CardStack({
  stack,
  view,
  line,
  onOpen,
}: {
  stack: InboxStackView;
  view: InboxView;
  line: boolean;
  onOpen: (option: string | null) => void;
}): React.JSX.Element {
  const { icon: Icon } = ATTENTION_GROUP_LOOK[ATTENTION_GROUP_OF[stack.kind]];
  const face =
    stack.face === null ? null : (
      <span className="flex h-[18px] shrink-0 items-center [zoom:0.75]">
        <ThreadFace
          look={stack.face}
          slot="inbox-stack-face"
          size="sm"
          crewShown={1}
        />
      </span>
    );
  const words = inboxCountWords(view);
  const open = (
    <button
      type="button"
      data-slot="inbox-stack-open"
      aria-label={`Needs you, ${words}. ${stack.who} ${stack.verb}: ${stack.line}`}
      className="absolute inset-0 cursor-pointer rounded-[12px] focus-outline-inset"
      onClick={() => onOpen(null)}
    />
  );
  return (
    <div
      data-slot="inbox-stack-deck"
      data-line={line || undefined}
      data-cards={stack.behind.length + 1}
      className={cn(
        '@container relative isolate mx-[10px] mt-[3px] mb-[12px] max-sm:mx-[14px] max-sm:mb-[14px]',
        line
          ? 'h-[44px] max-sm:h-[54px]'
          : stack.behind.length === 0
            ? 'h-[116px] mb-[10px] max-sm:h-[140px]'
            : 'h-[137px] max-sm:h-[161px]',
      )}>
      <Edges behind={stack.behind} line={line} />
      {line ? (
        <div
          data-slot="inbox-stack-card"
          className={cn(
            cardVariants(),
            'inset-x-0 top-0 flex h-[34px] items-center gap-[6px] px-[12px] shadow-[0_0_0_1px_var(--border),var(--shadow-md)] transition-colors duration-fast ease-standard is-hover:bg-[color-mix(in_srgb,var(--card),var(--foreground)_2%)] max-sm:h-[44px] max-sm:px-[14px]',
          )}>
          {open}
          <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-[6px]">
            {face}
            <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-foreground max-sm:text-[13px]">
              {stack.line}
            </span>
          </span>
          <StackCount view={view} />
        </div>
      ) : (
        <div
          data-slot="inbox-stack-card"
          className={cn(
            cardVariants(),
            attentionKindTint(stack.kind),
            'inset-x-0 top-0 h-[116px] overflow-hidden shadow-[0_0_0_1px_var(--border),var(--shadow-md)] transition-colors duration-fast ease-standard is-hover:bg-[color-mix(in_srgb,var(--card),var(--foreground)_2%)] max-sm:h-[140px]',
          )}>
          {open}
          {stack.urgent ? (
            <AttentionBar
              tone={stack.kind === 'failed' ? 'destructive' : 'attention'}
              className="top-[14px] bottom-auto h-[26px]"
            />
          ) : null}
          <Icon
            aria-hidden="true"
            strokeWidth={1.6}
            className="pointer-events-none absolute right-[-14px] bottom-[-20px] size-[92px] -rotate-12 text-(--tint) opacity-9"
          />
          <div className="pointer-events-none relative flex h-full flex-col px-[14px] py-[10px]">
            <div className="flex min-w-0 items-center gap-[6px] text-[12px] leading-[18px] text-muted-foreground">
              {face}
              <b className="min-w-0 truncate font-semibold text-foreground">
                {stack.who}
              </b>
              <span className="shrink-0 whitespace-nowrap @max-[244px]:hidden">
                {stack.verb}
                {stack.at === null ? null : ' ·'}
              </span>
              {stack.at === null ? null : (
                <span className="shrink-0 whitespace-nowrap tabular-nums">
                  {formatRelativeTime(stack.at)}
                </span>
              )}
              <span className="flex-1" />
              <StackCount view={view} />
            </div>
            <p className="m-0 mt-[6px] line-clamp-2 text-[13px] leading-[17px] font-semibold text-foreground max-sm:text-[14px] max-sm:leading-[19px]">
              {stack.line}
            </p>
            <div className="mt-auto min-w-0">
              {stack.options.length > 0 ? (
                <OptionChips options={stack.options} onOpen={onOpen} />
              ) : stack.kind === 'question' ? (
                <button
                  type="button"
                  data-slot="inbox-stack-more"
                  className={CHIP_CLASS}
                  onClick={() => onOpen(null)}>
                  Answer
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-[6px] text-[12px] leading-[26px] text-muted-foreground">
                  {stack.projectColor === null ? null : (
                    <PaletteDot color={stack.projectColor} size="sm" />
                  )}
                  <span className="truncate">{stack.title}</span>
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function heightOf(shape: Shape): string {
  switch (shape.kind) {
    case 'cards': {
      const height = shape.stack.behind.length === 0 ? 'one' : 'many';
      return shape.view.failure === null ? height : `failed-${height}`;
    }
    case 'loading':
      return shape.many ? 'many' : 'one';
    default:
      return shape.kind;
  }
}

function wantedShape(
  view: InboxView,
  clear: boolean,
  lastSeen: string | null,
): Shape {
  if (view.stack !== null && (view.loaded || view.failure !== null)) {
    return { kind: 'cards', stack: view.stack, view };
  }
  if (view.failure !== null) {
    return { kind: 'failed' };
  }
  if (!view.loaded) {
    return lastSeen === 'one' || lastSeen === 'many'
      ? { kind: 'loading', many: lastSeen === 'many' }
      : { kind: 'none' };
  }
  return clear ? { kind: 'clear' } : { kind: 'none' };
}

function FailedLine({ store }: { store: InboxStore }): React.JSX.Element {
  return (
    <div
      role="alert"
      className="mx-[10px] mt-[3px] mb-[12px] flex h-[40px] items-center gap-[8px] rounded-[12px] bg-card pr-[6px] pl-[12px] text-[12.5px] text-muted-foreground shadow-[0_0_0_1px_var(--border)] max-sm:mx-[14px] max-sm:h-[48px]">
      <CircleX
        aria-hidden="true"
        className="size-[14px] shrink-0 text-destructive"
      />
      <span className="min-w-0 flex-1 truncate">Needs you did not load</span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => store.controls.get().retry()}>
        Retry
      </Button>
    </div>
  );
}

/**
 * The Inbox at the head of the chat list: its first card, with the edges of
 * those under it. It scrolls away with the list and never changes with the
 * scroll. A press only opens the card — nothing here can answer one.
 */
export function InboxStack({
  store,
  filter,
  hidden,
}: {
  store: InboxStore;
  /** The list's own filter; under any but `all` the stack is one line. */
  filter: string;
  hidden: boolean;
}): React.JSX.Element {
  const view = useLiveValue(store.view);
  const root = useRef<HTMLLIElement>(null);
  const [lastSeen] = useState(() => localStorage.getItem(LAST_SEEN_KEY));
  const settled = view.loaded && view.failure === null;
  const empty = settled && view.stack === null;
  const seen =
    view.stack === null
      ? 'none'
      : view.stack.behind.length > 0
        ? 'many'
        : 'one';
  useEffect(() => {
    if (settled) {
      localStorage.setItem(LAST_SEEN_KEY, seen);
    }
  }, [settled, seen]);

  const [track, setTrack] = useState({ hadCards: false, hidden, clear: false });
  const hasCards = view.stack !== null;
  if (hasCards && !track.hadCards) {
    setTrack({ hadCards: true, hidden, clear: false });
  } else if (empty && track.hadCards) {
    setTrack({ hadCards: false, hidden, clear: !hidden });
  } else if (track.hidden !== hidden) {
    setTrack({ ...track, hidden, clear: !hidden && empty });
  }
  const { clear } = track;
  useEffect(() => {
    if (!clear) {
      return;
    }
    const timer = setTimeout(
      () => setTrack((held) => ({ ...held, clear: false })),
      CLEAR_MS,
    );
    return () => clearTimeout(timer);
  }, [clear]);

  const wanted = useMemo(
    () => wantedShape(view, clear, lastSeen),
    [view, clear, lastSeen],
  );
  const line = filter !== 'all';
  const { drawn, shown } = useStackMotion({
    wanted,
    heightOf,
    filter,
    hidden,
    root,
  });
  const open = (option: string | null): void =>
    store.opening.set({
      key: drawn.kind === 'cards' ? drawn.stack.key : null,
      option,
    });
  return (
    <li ref={root} data-slot="inbox-stack" className="relative list-none">
      {!shown || drawn.kind === 'none' ? null : drawn.kind === 'cards' ? (
        <div>
          {drawn.view.failure === null ? null : <FailedLine store={store} />}
          <CardStack
            stack={drawn.stack}
            view={drawn.view}
            line={line}
            onOpen={open}
          />
        </div>
      ) : drawn.kind === 'loading' ? (
        <div
          role="status"
          aria-label="Loading your inbox"
          className={cn(
            'mx-[10px] mt-[3px] mb-[12px] max-sm:mx-[14px] max-sm:mb-[14px]',
            line
              ? 'h-[44px] max-sm:h-[54px]'
              : drawn.many
                ? 'h-[137px] max-sm:h-[161px]'
                : 'mb-[10px] h-[116px] max-sm:h-[140px]',
          )}>
          <div
            className={cn(
              'flex flex-col gap-[10px] overflow-hidden rounded-[12px] bg-card p-[14px] shadow-[0_0_0_1px_var(--border)]',
              line
                ? 'h-[34px] py-[12px] max-sm:h-[44px] max-sm:py-[17px]'
                : 'h-[116px] max-sm:h-[140px]',
            )}>
            <span className="h-[10px] w-[44%] rounded-[5px] bg-accent" />
            {line ? null : (
              <>
                <span className="h-[10px] w-[92%] rounded-[5px] bg-accent" />
                <span className="h-[10px] w-[70%] rounded-[5px] bg-accent" />
              </>
            )}
          </div>
        </div>
      ) : drawn.kind === 'failed' ? (
        <FailedLine store={store} />
      ) : (
        <div
          role="status"
          className="mx-[10px] mt-[2px] mb-[8px] flex h-[30px] items-center gap-[8px] px-[8px] text-[12.5px] text-muted-foreground max-sm:mx-[14px]">
          <CircleCheck
            aria-hidden="true"
            className="size-[14px] shrink-0 text-success"
          />
          All clear
        </div>
      )}
    </li>
  );
}
