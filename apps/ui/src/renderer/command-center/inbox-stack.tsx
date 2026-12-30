import { cva } from 'class-variance-authority';
import { CircleCheck, CircleX } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { RelativeAge } from '../chats/relative-age';
import { RunStatusIcon } from '../chats/run-status';
import { AttentionBar } from '../components/attention-bar';
import { CountBadge } from '../components/count-badge';
import { useLiveValue, useLiveValueFact } from '../components/live-value';
import { ThreadFace } from '../components/thread-face';
import { Button } from '../components/ui/button';
import { PaletteDot } from '../components/ui/palette-dot';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { usePersistedFlag } from '../components/use-persisted-flag';
import {
  ATTENTION_GROUP_LOOK,
  ATTENTION_GROUP_OF,
  attentionKindTint,
} from './attention-kinds';
import { type InboxStore, type InboxView, needsYouOf } from './inbox-store';
import type { InboxStackView } from './inbox-words';
import { DECIDE_LATER } from './still-working';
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

type Shape =
  | { kind: 'cards'; stack: InboxStackView; view: InboxView }
  | { kind: 'loading'; many: boolean }
  | { kind: 'failed' }
  | { kind: 'clear' }
  | { kind: 'none' };

/** How many cards can wait; none while one of their sources was not read. */
function laterOf(view: InboxView): number {
  return view.loaded && view.failure === null ? view.counts.later : 0;
}

/** "7 need you, 1 later", in words a reader hears. */
export function inboxCountWords(view: InboxView): string {
  const count = needsYouOf(view);
  if (count === null) {
    return view.failure === null ? 'loading' : 'Needs you did not load';
  }
  const later = laterOf(view);
  const parts = [
    ...(count > 0 ? [`${count} ${count === 1 ? 'needs' : 'need'} you`] : []),
    ...(later > 0 ? [`${later} can wait`] : []),
    ...(view.failure === null ? [] : ['some cards did not load']),
  ];
  return parts.length === 0 ? 'nothing waits' : parts.join(', ');
}

function StackCount({ view }: { view: InboxView }): React.JSX.Element | null {
  const count = needsYouOf(view);
  const later = laterOf(view);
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
          {count === 0 ? `${later} can wait` : `+${later}`}
        </span>
      )}
    </span>
  );
}

const CHIP_CLASS =
  'pointer-events-auto relative flex h-[26px] shrink-0 cursor-pointer items-center rounded-control bg-accent px-[10px] text-[12.5px] font-medium whitespace-nowrap text-foreground transition-colors duration-fast ease-standard focus-outline is-hover:bg-[color-mix(in_srgb,var(--accent),var(--foreground)_9%)] max-sm:h-[36px] max-sm:px-[14px] max-sm:text-[14px] max-sm:after:absolute max-sm:after:-inset-x-[3px] max-sm:after:-inset-y-[4px]';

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
  'absolute inset-x-0 top-0 rounded-[12px] bg-card shadow-[0_0_0_1px_var(--border)]',
);

const EDGE_CLASS = [
  'inset-x-[9px]',
  'inset-x-[18px]',
  'inset-x-[27px]',
] as const;

const CARD_CLASS = 'h-[116px] max-sm:h-[140px]';

/** The room the card takes with its edges: one height for one card, one for more. */
function deckClass(many: boolean): string {
  return cn(
    'mx-[10px] mt-[3px] max-sm:mx-[14px]',
    many
      ? 'mb-[12px] h-[137px] max-sm:mb-[14px] max-sm:h-[161px]'
      : 'mb-[10px] h-[116px] max-sm:mb-[14px] max-sm:h-[140px]',
  );
}

/** The edges of the cards under the first, deepest first. */
function Edges({
  behind,
}: {
  behind: readonly AttentionKind[];
}): React.JSX.Element {
  return (
    <>
      {behind
        .map((kind, at) => (
          <span
            key={at}
            data-slot="inbox-stack-edge"
            aria-hidden="true"
            className={cn(
              cardVariants(),
              'top-auto h-[60px]',
              attentionKindTint(kind),
              at === 0
                ? 'bg-[color-mix(in_srgb,var(--tint)_9%,var(--card))]'
                : 'bg-[color-mix(in_srgb,var(--tint)_14%,var(--card))]',
              EDGE_CLASS[at],
            )}
            style={{ bottom: 14 - at * 7 }}
          />
        ))
        .reverse()}
    </>
  );
}

function CardStack({
  stack,
  view,
  onOpen,
}: {
  stack: InboxStackView;
  view: InboxView;
  onOpen: (option: string | null) => void;
}): React.JSX.Element {
  const { icon: Icon } = ATTENTION_GROUP_LOOK[ATTENTION_GROUP_OF[stack.kind]];
  return (
    <div
      data-slot="inbox-stack-deck"
      data-cards={stack.behind.length + 1}
      className={cn(
        '@container relative isolate',
        deckClass(stack.behind.length > 0),
      )}>
      <Edges behind={stack.behind} />
      <div
        data-slot="inbox-stack-card"
        className={cn(
          cardVariants(),
          attentionKindTint(stack.kind),
          CARD_CLASS,
          'overflow-hidden shadow-[0_0_0_1px_var(--border),var(--shadow-md)] transition-colors duration-fast ease-standard is-hover:bg-[color-mix(in_srgb,var(--card),var(--foreground)_2%)]',
        )}>
        <button
          type="button"
          data-slot="inbox-stack-open"
          aria-label={`Needs you, ${inboxCountWords(view)}. ${stack.who} ${stack.verb}: ${stack.line}${stack.still === null ? '' : `. ${stack.still.words}${DECIDE_LATER}`}`}
          className="absolute inset-0 cursor-pointer rounded-[12px] focus-outline-inset"
          onClick={() => onOpen(null)}
        />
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
            {stack.face === null ? null : (
              <span className="flex h-[18px] shrink-0 items-center [zoom:0.75]">
                <ThreadFace
                  look={stack.face}
                  slot="inbox-stack-face"
                  size="sm"
                  crewShown={1}
                />
              </span>
            )}
            <b className="min-w-0 truncate font-semibold text-foreground">
              {stack.who}
            </b>
            {/* Only the last wrapped line shows, so the verb gives way to the name and the age stays. */}
            <span
              data-slot="inbox-stack-did"
              className="flex h-[18px] min-w-[48px] flex-1 flex-wrap content-end gap-x-[6px] overflow-clip">
              <span className="max-w-full truncate">
                {stack.verb}
                {stack.at === null ? null : ' ·'}
              </span>
              {stack.at === null ? null : (
                <span className="whitespace-nowrap tabular-nums">
                  <RelativeAge at={stack.at} />
                </span>
              )}
            </span>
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
                {stack.still === null ? null : (
                  <span className="ml-auto flex shrink-0 items-center gap-[4px] font-medium text-foreground">
                    <RunStatusIcon
                      status={stack.still.status}
                      silent={stack.still.silent}
                      className="size-[12px]"
                    />
                    <span data-slot="inbox-stack-still">
                      {stack.still.short}
                    </span>
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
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
    return lastSeen === null || lastSeen === 'none'
      ? { kind: 'none' }
      : { kind: 'loading', many: lastSeen === 'many' };
  }
  return clear ? { kind: 'clear' } : { kind: 'none' };
}

function FailedLine({ store }: { store: InboxStore }): React.JSX.Element {
  const counted = useLiveValueFact(store.view, (view) => view.counted);
  return (
    <div
      role="alert"
      className={cn(
        'mx-[10px] mt-[3px] mb-[12px] flex h-[40px] items-center gap-[8px] rounded-[12px] bg-card pr-[6px] pl-[12px] text-[12.5px] text-muted-foreground shadow-[0_0_0_1px_var(--border)] max-sm:mx-[14px] max-sm:h-[48px] max-sm:text-[14px]',
      )}>
      <CircleX
        aria-hidden="true"
        className="size-[14px] shrink-0 text-destructive"
      />
      <span className="min-w-0 flex-1 truncate">
        {counted ? 'Some cards did not load' : 'Needs you did not load'}
      </span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={PHONE_TOUCH_REACH_CLASS}
        onClick={() => store.controls.get().retry()}>
        Retry
      </Button>
    </div>
  );
}

/**
 * What needs the user, at the head of the chat list: its first card, with the
 * edges of those under it and how many there are. It scrolls away with the list and never changes with
 * the scroll. A press only opens the card, nothing here can answer one.
 */
export function InboxStack({
  store,
  filter,
  hidden,
}: {
  store: InboxStore;
  /** The list's own filter: a change of it redraws the whole list. */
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
          <CardStack stack={drawn.stack} view={drawn.view} onOpen={open} />
        </div>
      ) : drawn.kind === 'loading' ? (
        <div
          role="status"
          aria-label="Loading what needs you"
          className={cn(deckClass(drawn.many))}>
          <div
            className={cn(
              CARD_CLASS,
              'flex flex-col gap-[10px] rounded-[12px] bg-card p-[14px] shadow-[0_0_0_1px_var(--border)]',
            )}>
            <span className="h-[10px] w-[44%] rounded-[5px] bg-accent" />
            <span className="h-[10px] w-[92%] rounded-[5px] bg-accent" />
            <span className="h-[10px] w-[70%] rounded-[5px] bg-accent" />
          </div>
        </div>
      ) : drawn.kind === 'failed' ? (
        <FailedLine store={store} />
      ) : (
        <div
          role="status"
          className="mx-[10px] mt-[2px] mb-[8px] flex h-[30px] items-center gap-[8px] px-[8px] text-[12.5px] text-muted-foreground max-sm:mx-[12px] max-sm:text-[14px]">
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
