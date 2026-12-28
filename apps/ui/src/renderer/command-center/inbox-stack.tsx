import { CircleCheck, CircleX } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { formatRelativeTime } from '../chats/relative-time';
import { CountBadge } from '../components/count-badge';
import { useLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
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
import { attentionSplitText } from './use-attention-cards';
import { useStackMotion } from './use-stack-motion';

/** How long "All clear" stands before the stack gives its place back. */
const CLEAR_MS = 3_000;

/** Whether this device last saw a card, for the placeholder of the first read. */
const LAST_SEEN_KEY = 'chats.inboxLastSeen';

export const INBOX_CARDS_HIDDEN_KEY = 'chats.inboxCardsHidden';

export function useInboxCardsHidden(): ReturnType<typeof usePersistedFlag> {
  return usePersistedFlag(INBOX_CARDS_HIDDEN_KEY, false);
}

type Shape =
  | { kind: 'cards'; stack: InboxStackView; view: InboxView }
  | { kind: 'loading' }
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
    ...(view.counts.later > 0 ? [`${view.counts.later} can wait`] : []),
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
      className="flex shrink-0 items-center gap-[8px]">
      {later === 0 ? null : (
        <span className="text-[12px] whitespace-nowrap text-hint tabular-nums max-sm:text-[13px]">
          {count === 0 ? later : `${later} can wait`}
        </span>
      )}
      {count === 0 ? null : (
        <CountBadge
          count={count}
          className="h-[18px] min-w-[18px] text-[11px]"
        />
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

const CARD_HEIGHT_CLASS = 'h-[132px] max-sm:h-[160px]';
const CARD_PLACE_CLASS = 'mx-[8px] mt-[2px] mb-[8px] max-sm:mx-[12px]';

function StackCard({
  stack,
  view,
  onOpen,
}: {
  stack: InboxStackView;
  view: InboxView;
  onOpen: (option: string | null) => void;
}): React.JSX.Element {
  const { icon: Icon } = ATTENTION_GROUP_LOOK[ATTENTION_GROUP_OF[stack.kind]];
  const waits = needsYouOf(view) !== 0;
  const about = [
    stack.who,
    stack.project,
    stack.at === null ? null : formatRelativeTime(stack.at),
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ');
  return (
    <div
      data-slot="inbox-stack-card"
      className={cn(
        attentionKindTint(stack.kind),
        CARD_PLACE_CLASS,
        CARD_HEIGHT_CLASS,
        'relative isolate overflow-hidden rounded-[12px] bg-card shadow-[0_0_0_1px_var(--border),var(--shadow-md)] transition-colors duration-fast ease-standard is-hover:bg-[color-mix(in_srgb,var(--card),var(--foreground)_2%)]',
      )}>
      <button
        type="button"
        data-slot="inbox-stack-open"
        aria-label={`Needs you, ${inboxCountWords(view)}. ${stack.who} ${stack.verb}: ${stack.line}`}
        className="absolute inset-0 cursor-pointer rounded-[12px] focus-outline-inset"
        onClick={() => onOpen(null)}
      />
      <div className="pointer-events-none relative flex h-full flex-col px-[12px] py-[10px] max-sm:px-[14px] max-sm:py-[12px]">
        <div className="flex h-[18px] min-w-0 items-center gap-[6px] text-[12.5px] font-semibold max-sm:h-[20px] max-sm:gap-[8px] max-sm:text-[14px]">
          <Icon
            aria-hidden="true"
            className="size-[14px] shrink-0 text-(--tint) max-sm:size-[16px]"
          />
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              waits ? 'text-attention' : 'text-muted-foreground',
            )}>
            {waits ? 'Needs you' : 'Can wait'}
          </span>
          <StackCount view={view} />
        </div>
        <p className="m-0 mt-[4px] line-clamp-2 text-[13px] leading-[17px] font-semibold text-foreground max-sm:text-[16px] max-sm:leading-[20px]">
          {stack.line}
        </p>
        <span className="mt-[3px] truncate text-[12px] leading-[16px] text-muted-foreground tabular-nums max-sm:text-[13px] max-sm:leading-[18px]">
          {about}
        </span>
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
            <span className="block truncate text-[12px] leading-[26px] text-muted-foreground max-sm:text-[13px] max-sm:leading-[36px]">
              {stack.title}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function heightOf(shape: Shape): string {
  switch (shape.kind) {
    case 'cards':
      return shape.view.failure === null ? 'cards' : 'failed-cards';
    case 'loading':
      return 'cards';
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
      : { kind: 'loading' };
  }
  return clear ? { kind: 'clear' } : { kind: 'none' };
}

function FailedLine({ store }: { store: InboxStore }): React.JSX.Element {
  return (
    <div
      role="alert"
      className={cn(
        CARD_PLACE_CLASS,
        'flex h-[40px] items-center gap-[8px] rounded-[12px] bg-card pr-[6px] pl-[12px] text-[12.5px] text-muted-foreground shadow-[0_0_0_1px_var(--border)] max-sm:h-[48px] max-sm:text-[14px]',
      )}>
      <CircleX
        aria-hidden="true"
        className="size-[14px] shrink-0 text-destructive"
      />
      <span className="min-w-0 flex-1 truncate">Needs you did not load</span>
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
 * What needs the user, at the head of the chat list: its first card and how
 * many wait behind it. It scrolls away with the list and never changes with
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
  const seen = view.stack === null ? 'none' : 'cards';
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
          <StackCard stack={drawn.stack} view={drawn.view} onOpen={open} />
        </div>
      ) : drawn.kind === 'loading' ? (
        <div
          role="status"
          aria-label="Loading what needs you"
          className={cn(
            CARD_PLACE_CLASS,
            CARD_HEIGHT_CLASS,
            'flex flex-col gap-[10px] rounded-[12px] bg-card p-[14px] shadow-[0_0_0_1px_var(--border)]',
          )}>
          <span className="h-[10px] w-[44%] rounded-[5px] bg-accent" />
          <span className="h-[10px] w-[92%] rounded-[5px] bg-accent" />
          <span className="h-[10px] w-[70%] rounded-[5px] bg-accent" />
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
