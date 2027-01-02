import { Check, ChevronLeft, ChevronRight, CircleCheck, X } from 'lucide-react';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useKeepFieldInView } from '../chats/use-keep-field-in-view';
import { PRESS_ON_ITS_WAY_MS } from '../chats/use-unasked-card';
import { CoveringNoticeHost } from '../components/action-notice';
import { CoveredAlertStrip } from '../components/alert-strip';
import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
import { LoadFailed, LoadingState } from '../components/load-state';
import { holdsWords } from '../components/overlay-closers';
import { Button } from '../components/ui/button';
import { Dialog, ViewerCloseContext } from '../components/ui/dialog';
import { focusOnNothing } from '../components/ui/return-focus';
import { useLatestCallback } from '../components/use-latest-callback';
import { prefersReducedMotion } from '../components/use-prefers-reduced-motion';
import {
  type AttentionCard,
  type AttentionCounts,
  attentionSplitText,
} from './use-attention-cards';

/** How far a mouse drag must travel before it moves to the next card. */
export const DRAG_STEP_PX = 40;

/** How far the mouse must move while held before a press becomes a drag, so a plain click still reaches what it pressed. */
const DRAG_SLOP_PX = 4;

/**
 * Where the card that takes a gone card's place sits in `now`: the first card
 * that followed it in `before` and is still here, else the nearest one before
 * it, so a card that arrives meanwhile never takes the place.
 */
export function takingPlaceOf(
  gone: string | null,
  before: readonly string[],
  now: readonly string[],
): number {
  const at = gone === null ? -1 : before.indexOf(gone);
  if (at < 0) {
    return 0;
  }
  const here = new Map(now.map((key, index) => [key, index]));
  for (const key of [
    ...before.slice(at + 1),
    ...before.slice(0, at).reverse(),
  ]) {
    const index = here.get(key);
    if (index !== undefined) {
      return index;
    }
  }
  return Math.min(at, now.length - 1);
}

const INTERACTIVE =
  'a, button, input, textarea, select, label, summary, [contenteditable="true"], [role="button"], [role="textbox"]';

/** A picture's own button: it opens on a click, and a drag that starts on it still moves the gallery. */
const PICTURE = '[data-slot="zoomable-image"]';

function dragsFrom(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return true;
  }
  return (
    target.closest(INTERACTIVE) === null || target.closest(PICTURE) !== null
  );
}

function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

/** How long a card's own buttons take no press after it came in view, so a second tap never answers a card nobody read. */
export const ACTION_GUARD_MS = 300;

/** Where the scroll stands on a card, not between two. */
const ON_CARD = 0.02;

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

export interface AttentionGalleryProps {
  open: boolean;
  /** The card to open on; the first when it is null or gone. */
  startKey?: string | null;
  onClose: () => void;
  /** It was closed after its last card was dealt with. */
  onCleared?: () => void;
  cards: readonly AttentionCard[];
  counts: AttentionCounts;
  /** Full screen, where Back closes it. */
  phone: boolean;
  /** False until every source of the cards has answered once; "All caught up" waits for it. */
  loaded?: boolean;
  onRetry?: () => void;
  /** Why the last answer or Dismiss did not land, or null. */
  error?: string | null;
  /** The box in the page the card grows out of, or null. */
  openedFrom?: () => DOMRect | null;
  renderCard: (card: AttentionCard) => React.ReactNode;
}

/** One height for every card, so the buttons at its foot never move from one card to the next. */
const WINDOW_CLASS =
  'relative flex w-full flex-col overflow-hidden bg-card sm:h-[min(600px,100%)] sm:max-w-[600px] sm:rounded-dialog sm:shadow-[0_0_0_1px_var(--border),var(--shadow-lg)] max-sm:h-full';

const FOCUS_FIRST =
  '[role="radio"][aria-checked="true"], [role="checkbox"][aria-checked="true"], [role="radio"], [role="checkbox"]';

/** Plays `frames` and leaves the element as its styles have it. */
function play(
  element: Element | null | undefined,
  frames: Keyframe[],
  options: KeyframeAnimationOptions,
): Promise<unknown> {
  if (element === null || element === undefined) {
    return Promise.resolve();
  }
  const still = prefersReducedMotion();
  return typeof element.animate === 'function'
    ? element
        .animate(
          still
            ? frames.map(({ transform: _moves, ...frame }) => frame)
            : frames,
          { easing: EASE, ...options },
        )
        .finished.catch(() => undefined)
    : Promise.resolve();
}

/** "1 of 7" over what needs the user, "Can wait · 1 of 2" past it. */
export function galleryPosition(
  index: number,
  { needsYou, later }: Pick<AttentionCounts, 'needsYou' | 'later'>,
): string {
  return index < needsYou
    ? `${index + 1} of ${needsYou}`
    : `Can wait · ${index - needsYou + 1} of ${later}`;
}

const HEAD_BUTTON_CLASS = 'size-[32px] max-sm:size-touch [&_svg]:size-[18px]';

function CloseButton(): React.JSX.Element {
  const close = useContext(ViewerCloseContext);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot="attention-gallery-close"
      aria-label="Close"
      title="Close"
      onClick={() => close?.()}
      className={HEAD_BUTTON_CLASS}>
      <X aria-hidden="true" />
    </Button>
  );
}

/**
 * Everything that waits on the user, one card at a time: a window over the
 * dimmed page, the whole page on a phone. Its head holds the name, the place
 * among the cards, the arrows and the close; every card has the same box under
 * it, its buttons at the foot. The cards stand side by side in one horizontal
 * scroller, so a swipe, a drag, an arrow key or the head's arrows go from one
 * to the next; moving never changes a card. A card that arrives keeps the card
 * in view where it is; a card whose thing is done leaves, and the next takes
 * its place, and after the last one the window says so until it is closed. The
 * card in view is held only while the window is open.
 */
export function AttentionGallery({
  open,
  startKey = null,
  onClose: closeWindow,
  onCleared,
  cards,
  counts,
  phone,
  loaded = true,
  onRetry,
  error = null,
  openedFrom,
  renderCard,
}: AttentionGalleryProps): React.JSX.Element | null {
  const regionRef = useRef<HTMLDivElement | null>(null);
  const windowRef = useRef<HTMLDivElement | null>(null);
  const keepFieldInView = useKeepFieldInView();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [openedAs, setOpenedAs] = useState(false);
  const seenKeys = useRef<readonly string[]>([]);
  if (openedAs !== open) {
    setOpenedAs(open);
    setCurrentKey(open ? startKey : null);
    seenKeys.current = [];
  }
  const keys = cards.map((card) => card.key);
  const found = currentKey === null ? -1 : keys.indexOf(currentKey);
  const index =
    cards.length === 0
      ? -1
      : found >= 0
        ? found
        : takingPlaceOf(currentKey, seenKeys.current, keys);
  const shownKey = index < 0 ? null : (keys[index] ?? null);
  if (found >= 0) {
    seenKeys.current = keys;
  }

  useEffect(() => {
    if (open && shownKey !== currentKey) {
      setCurrentKey(shownKey);
    }
  }, [open, shownKey, currentKey]);

  const slides = (): HTMLElement[] => [
    ...(trackRef.current?.querySelectorAll<HTMLElement>('[data-card-key]') ??
      []),
  ];
  const cardOf = (key: string | null): HTMLElement | null =>
    slides()
      .find((slide) => slide.dataset.cardKey === key)
      ?.querySelector<HTMLElement>('[data-slot="attention-card-box"]') ?? null;

  /** The current card, for the mark left on one that is dealt with. */
  const last = useRef<{ key: string; box: HTMLElement } | null>(null);
  const place = (): void => {
    const box = cardOf(shownKey);
    if (box !== null && shownKey !== null) {
      last.current = { key: shownKey, box };
    }
  };

  /** The card a scroll of our own is on its way to; its passing over others picks none of them. */
  const heading = useRef<number | null>(null);
  const bring = (position: number, smooth: boolean): void => {
    const track = trackRef.current;
    if (track === null) {
      return;
    }
    const left = position * track.clientWidth;
    if (smooth && !prefersReducedMotion() && track.scrollTo !== undefined) {
      heading.current = position;
      track.scrollTo({ left, behavior: 'smooth' });
      return;
    }
    heading.current = null;
    track.style.scrollSnapType = 'none';
    track.scrollLeft = left;
    track.style.scrollSnapType = '';
  };

  const since = useRef(0);
  const focusCard = useLatestCallback((): void => {
    const target =
      cardOf(shownKey)?.querySelector<HTMLElement>(FOCUS_FIRST) ??
      regionRef.current;
    target?.focus({ preventScroll: true });
  }, []);

  const settle = useLatestCallback((): void => {
    bring(index, false);
    place();
  }, []);
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => settle());
    if (regionRef.current !== null) {
      observer?.observe(regionRef.current);
    }
    return () => observer?.disconnect();
  }, [open, settle]);

  const keysKey = keys.join('\n');
  const flight = useRef<HTMLDivElement | null>(null);
  /** The card the user last pressed something on; one that leaves by itself gets no mark. */
  const pressed = useRef<string | null>(null);
  const flyOff = (): void => {
    const gone = last.current;
    const layer = flight.current;
    if (gone === null || layer === null || pressed.current !== gone.key) {
      return;
    }
    pressed.current = null;
    const ghost = gone.box.cloneNode(true) as HTMLElement;
    ghost.inert = true;
    ghost.classList.add('absolute', 'inset-0', 'bg-card');
    const mark = layer.querySelector('[data-slot="attention-gallery-done"]');
    const done = mark?.cloneNode(true) as HTMLElement | undefined;
    if (done !== undefined) {
      done.hidden = false;
      ghost.append(done);
    }
    layer.append(ghost);
    void play(
      done?.firstElementChild,
      [
        { transform: 'scale(.3)' },
        { transform: 'scale(1.2)', offset: 0.6 },
        { transform: 'none' },
      ],
      { duration: 320, fill: 'both' },
    )
      .then(() =>
        play(
          ghost,
          [
            { transform: 'none', opacity: 1 },
            { transform: 'translateX(-32px)', opacity: 0 },
          ],
          { duration: 200, fill: 'both' },
        ),
      )
      .then(() => ghost.remove());
  };

  const hadCards = useRef(false);
  const onClose = useLatestCallback((): void => {
    closeWindow();
    if (hadCards.current && cards.length === 0) {
      onCleared?.();
    }
  }, []);
  const drawnFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      last.current = null;
      drawnFor.current = null;
      return undefined;
    }
    const before = last.current?.key ?? null;
    const left = before !== null && !keys.includes(before);
    if (left) {
      flyOff();
    }
    if (cards.length === 0) {
      return undefined;
    }
    bring(index, false);
    place();
    since.current = Date.now();
    if (drawnFor.current === null) {
      const box = windowRef.current;
      const from = openedFrom?.() ?? null;
      const to = box?.getBoundingClientRect();
      if (from !== null && to !== undefined && to.width > 0 && !phone) {
        void play(
          box,
          [
            {
              transformOrigin: '0 0',
              transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
              opacity: 0.6,
            },
            { transformOrigin: '0 0', transform: 'none', opacity: 1 },
          ],
          { duration: 300 },
        );
      }
    }
    drawnFor.current = keysKey;
    return undefined;
  }, [open, keysKey, phone]);

  useEffect(() => {
    hadCards.current = open && (hadCards.current || cards.length > 0);
  }, [open, cards.length]);

  useEffect(() => {
    if (open) {
      place();
    }
  });

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const timer = window.setTimeout(focusCard, 0);
    return () => window.clearTimeout(timer);
  }, [open, focusCard]);
  useEffect(() => {
    if (open && focusOnNothing(document.activeElement)) {
      focusCard();
    }
  }, [open, keysKey, focusCard]);

  const keepFocus = (next: number): void => {
    const region = regionRef.current;
    const active = document.activeElement;
    if (
      region === null ||
      !(active instanceof HTMLElement) ||
      active === region ||
      !region.contains(active)
    ) {
      return;
    }
    const slot = active.dataset.slot;
    const lost =
      (next !== index && active.closest('[data-card-key]') !== null) ||
      (slot === 'attention-gallery-prev' && next <= 0) ||
      (slot === 'attention-gallery-next' && next >= cards.length - 1);
    if (lost) {
      region.focus({ preventScroll: true });
    }
  };

  const show = (position: number): void => {
    if (position === index) {
      return;
    }
    keepFocus(position);
    since.current = Date.now();
    setCurrentKey(keys[position] ?? null);
  };
  const go = (step: number): void => {
    if (index < 0) {
      return;
    }
    const next = Math.max(0, Math.min(cards.length - 1, index + step));
    show(next);
    bring(next, true);
  };

  const onScroll = (): void => {
    const track = trackRef.current;
    if (track === null || track.clientWidth === 0) {
      return;
    }
    const at = track.scrollLeft / track.clientWidth;
    const nearest = Math.round(at);
    if (Math.abs(at - nearest) > ON_CARD || drag.current?.moving === true) {
      return;
    }
    if (heading.current !== null && heading.current !== nearest) {
      return;
    }
    heading.current = null;
    show(Math.max(0, Math.min(cards.length - 1, nearest)));
  };
  const takeOver = (): void => {
    heading.current = null;
  };

  const drag = useRef<{
    x: number;
    left: number;
    id: number;
    moving: boolean;
  } | null>(null);
  const dragged = useRef(false);
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    const track = trackRef.current;
    if (
      event.pointerType !== 'mouse' ||
      event.button !== 0 ||
      track === null ||
      !dragsFrom(event.target)
    ) {
      return;
    }
    drag.current = {
      x: event.clientX,
      left: track.scrollLeft,
      id: event.pointerId,
      moving: false,
    };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const held = drag.current;
    const track = trackRef.current;
    if (held === null || track === null || held.id !== event.pointerId) {
      return;
    }
    const moved = event.clientX - held.x;
    if (!held.moving) {
      if (Math.abs(moved) < DRAG_SLOP_PX) {
        return;
      }
      held.moving = true;
      takeOver();
      track.style.scrollSnapType = 'none';
      track.setPointerCapture?.(event.pointerId);
    }
    track.scrollLeft = held.left - moved;
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const held = drag.current;
    const track = trackRef.current;
    if (held === null || held.id !== event.pointerId) {
      return;
    }
    drag.current = null;
    if (!held.moving) {
      return;
    }
    if (track !== null) {
      track.style.scrollSnapType = '';
      track.releasePointerCapture?.(event.pointerId);
    }
    dragged.current = true;
    window.setTimeout(() => {
      dragged.current = false;
    }, 0);
    const moved = event.clientX - held.x;
    go(Math.abs(moved) < DRAG_STEP_PX ? 0 : moved < 0 ? 1 : -1);
  };
  const onClickCapture = (event: React.MouseEvent): void => {
    const stop = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (dragged.current) {
      dragged.current = false;
      stop();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const guarded =
      target === null
        ? 0
        : target.closest('[data-slot="epic-thread-ask"]') !== null
          ? PRESS_ON_ITS_WAY_MS
          : target.closest('[data-slot="attention-card-foot"]') !== null
            ? ACTION_GUARD_MS
            : 0;
    if (Date.now() - since.current < guarded) {
      stop();
      return;
    }
    if (target?.closest('[data-card-key] button')) {
      pressed.current = shownKey;
    }
  };
  const onDragStart = (event: React.DragEvent): void => {
    if (event.target instanceof HTMLImageElement) {
      event.preventDefault();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (
      (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      typingIn(event.target)
    ) {
      return;
    }
    event.preventDefault();
    go(event.key === 'ArrowRight' ? 1 : -1);
  };

  const note =
    cards.length > 0 ? null : !loaded && error === null ? (
      <LoadingState>Loading what needs you…</LoadingState>
    ) : error !== null ? (
      <LoadFailed
        what="what needs you"
        message={error}
        {...(onRetry === undefined ? {} : { onRetry })}
      />
    ) : (
      <EmptyState
        data-slot="attention-gallery-empty"
        role="status"
        className="m-auto"
        icon={<CircleCheck className="size-[28px]! text-success" />}
        heading="All done">
        Nothing waits for you. Questions and finished work come here.
      </EmptyState>
    );
  const step = (
    side: 'prev' | 'next',
    disabled: boolean,
  ): React.JSX.Element => {
    const prev = side === 'prev';
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot={`attention-gallery-${side}`}
        aria-label={prev ? 'Previous card' : 'Next card'}
        title={prev ? 'Previous card (←)' : 'Next card (→)'}
        disabled={disabled}
        onClick={() => go(prev ? -1 : 1)}
        className={HEAD_BUTTON_CLASS}>
        {prev ? (
          <ChevronLeft aria-hidden="true" />
        ) : (
          <ChevronRight aria-hidden="true" />
        )}
      </Button>
    );
  };
  return (
    <Dialog open={open} onClose={onClose} label="Needs you" fullScreen bare>
      <div
        ref={regionRef}
        tabIndex={-1}
        data-slot="attention-gallery"
        role="region"
        aria-roledescription="carousel"
        aria-label="What needs you"
        onKeyDown={onKeyDown}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
        className="relative isolate flex h-full min-h-0 items-center justify-center outline-none sm:px-[16px] sm:py-[64px]">
        <div
          ref={windowRef}
          data-slot="attention-gallery-window"
          className={WINDOW_CLASS}>
          {phone ? <CoveredAlertStrip modal /> : null}
          <header
            data-slot="attention-gallery-head"
            className="flex h-[52px] shrink-0 items-center gap-[4px] border-b border-border pr-[12px] pl-[24px] max-sm:mt-[env(safe-area-inset-top)] max-sm:h-[56px] max-sm:pr-[4px] max-sm:pl-[16px]">
            <h2 className="shrink-0 type-page-header text-foreground">
              Needs you
            </h2>
            {cards.length === 0 ? null : (
              <span
                data-slot="attention-gallery-position"
                aria-live="polite"
                title={attentionSplitText(counts)}
                className="min-w-0 truncate pl-[6px] text-[13px] text-muted-foreground tabular-nums">
                {galleryPosition(index, counts)}
              </span>
            )}
            <span className="ml-auto flex shrink-0 items-center gap-[4px] max-sm:gap-0">
              {cards.length < 2 ? null : (
                <>
                  {step('prev', index <= 0)}
                  {step('next', index >= cards.length - 1)}
                </>
              )}
              <CloseButton />
            </span>
          </header>
          {error === null || cards.length === 0 ? null : (
            <div className="shrink-0 px-[24px] pt-[12px] max-sm:px-[16px]">
              <ErrorBanner
                message={error}
                action={
                  onRetry === undefined ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={onRetry}>
                      Retry
                    </Button>
                  )
                }
              />
            </div>
          )}
          <div ref={keepFieldInView} className="relative min-h-0 flex-1">
            {note === null ? (
              <div
                ref={trackRef}
                data-slot="attention-gallery-track"
                onScroll={onScroll}
                onTouchStart={takeOver}
                onWheel={takeOver}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onClickCapture={onClickCapture}
                onDragStart={onDragStart}
                className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
                {cards.map((card, at) => (
                  <div
                    key={card.key}
                    data-slot="attention-card"
                    {...holdsWords(true)}
                    data-kind={card.kind}
                    data-card-key={card.key}
                    role="group"
                    aria-roledescription="slide"
                    aria-label={`${at + 1} of ${cards.length}`}
                    aria-current={at === index ? 'true' : undefined}
                    inert={at !== index}
                    className="h-full w-full shrink-0 snap-start snap-always">
                    {renderCard(card)}
                  </div>
                ))}
              </div>
            ) : (
              <div className="absolute inset-0 flex flex-col justify-center p-[24px]">
                {note}
              </div>
            )}
            <div
              ref={flight}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
              <div
                hidden
                data-slot="attention-gallery-done"
                className="absolute inset-0 flex items-center justify-center bg-[color-mix(in_srgb,var(--card)_70%,transparent)] [&[hidden]]:hidden">
                <Check className="size-[56px] text-success" strokeWidth={2.6} />
              </div>
            </div>
          </div>
        </div>
        <div
          data-slot="attention-gallery-notice"
          className="pointer-events-none absolute z-40 h-[50px] max-sm:inset-x-0 max-sm:bottom-[76px] sm:right-[16px] sm:bottom-[16px] sm:left-[16px]">
          <CoveringNoticeHost className="inset-y-0 items-end sm:justify-end" />
        </div>
      </div>
    </Dialog>
  );
}
