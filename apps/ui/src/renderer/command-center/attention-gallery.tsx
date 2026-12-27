import { Check, ChevronLeft, ChevronRight, CircleCheck, X } from 'lucide-react';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useKeepFieldInView } from '../chats/use-keep-field-in-view';
import { CoveringNoticeHost } from '../components/action-notice';
import { CoveredAlertStrip } from '../components/alert-strip';
import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
import { LoadFailed, LoadingState } from '../components/load-state';
import {
  CARD_SCROLLER_CLASS,
  CardLayoutProvider,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { Dialog, ViewerCloseContext } from '../components/ui/dialog';
import { focusOnNothing } from '../components/ui/return-focus';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { prefersReducedMotion } from '../components/use-prefers-reduced-motion';
import { useSoftKeyboardOpen } from '../components/use-soft-keyboard-open';
import { attentionKindTint } from './attention-kinds';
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
  /** The last card was dealt with while it was open. */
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

const CARD_CLASS =
  'relative w-full bg-card shadow-[0_0_0_1px_var(--border),var(--shadow-lg)] rounded-dialog';

/** The card's scroller. Its action row stands at its foot, so the inner edge is the row's own. */
const CARD_BODY = cn(
  CARD_SCROLLER_CLASS,
  'max-h-full rounded-dialog px-[12px] pt-[10px] max-sm:px-[4px] max-sm:pt-[6px] [&_[data-slot=transcript-card-footer]]:pb-[18px] max-sm:[&_[data-slot=transcript-card-footer]]:pb-[14px]',
);

const EDGES = ['top-[-12px] inset-x-[18px]', 'top-[-24px] inset-x-[36px]'];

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

/** "1 of 7 · 1 later" over what needs the user, "Later 1 of 2" past it. */
export function galleryPosition(
  index: number,
  { needsYou, later }: Pick<AttentionCounts, 'needsYou' | 'later'>,
): string {
  return index < needsYou
    ? `${index + 1} of ${needsYou}${later === 0 ? '' : ` · ${later} later`}`
    : `Later ${index - needsYou + 1} of ${later}`;
}

function CloseButton({ className }: { className?: string }): React.JSX.Element {
  const close = useContext(ViewerCloseContext);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot="attention-gallery-close"
      aria-label="Close"
      onClick={() => close?.()}
      className={cn(
        'text-muted-foreground max-sm:size-[44px]',
        PHONE_TOUCH_REACH_CLASS,
        className,
      )}>
      <X aria-hidden="true" className="size-[17px]" />
    </Button>
  );
}

/**
 * Everything that waits on the user, one card at a time over the dimmed page,
 * the edges of the next ones above it. The cards lie on each other in one
 * horizontal scroller, each held at its right edge, so a swipe, a drag, an
 * arrow or the pager takes the top one off the next; moving never changes a
 * card. A card that arrives keeps the card in view where it is; a card whose
 * thing is done leaves, and the next takes its place. The card in view is held
 * only while the gallery is open.
 */
export function AttentionGallery({
  open,
  startKey = null,
  onClose,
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
  const keepFieldInView = useKeepFieldInView();
  const keyboard = useSoftKeyboardOpen();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pagerRef = useRef<HTMLDivElement | null>(null);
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

  /** Where the current card stands, for the pager under it and for the flight of one that left. */
  const last = useRef<{
    key: string;
    box: HTMLElement;
    spot: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const place = useLatestCallback((): void => {
    const box = cardOf(shownKey);
    if (box === null || shownKey === null) {
      return;
    }
    // Laid-out places, which an opening or a tilt under way does not bend.
    const stack = box.parentElement!;
    const spot = {
      left: stack.offsetLeft + box.offsetLeft,
      top: stack.offsetTop + box.offsetTop,
      width: box.offsetWidth,
      height: box.offsetHeight,
    };
    last.current = { key: shownKey, box, spot };
    if (pagerRef.current !== null) {
      pagerRef.current.style.top = phone
        ? ''
        : `${spot.top + spot.height + 16}px`;
    }
  }, []);

  /** What a scroll under way makes of the cards: the top one tilts off, the next comes up. */
  const paint = (): void => {
    const track = trackRef.current;
    if (track === null || track.clientWidth === 0) {
      return;
    }
    const still = prefersReducedMotion();
    const at = track.scrollLeft / track.clientWidth;
    const under = Math.floor(at + ON_CARD / 2);
    const part = Math.max(0, at - under);
    slides().forEach((slide, position) => {
      const stack = slide.firstElementChild as HTMLElement | null;
      if (stack === null) {
        return;
      }
      const top = position === under;
      const next = position === under + 1;
      stack.style.opacity = String(top ? 1 : next ? Math.min(1, part * 8) : 0);
      stack.style.transform = still
        ? ''
        : top && part > 0
          ? `rotate(${-part * 5}deg)`
          : next
            ? `scale(${0.94 + 0.06 * part}) translateY(${-10 * (1 - part)}px)`
            : '';
      stack.toggleAttribute('data-moving', part > ON_CARD);
    });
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
    paint();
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
    const { left, top, width, height } = gone.spot;
    const ghost = gone.box.cloneNode(true) as HTMLElement;
    ghost.inert = true;
    ghost.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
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
            { transform: 'translate(42%, -90px) rotate(9deg)', opacity: 0 },
          ],
          { duration: 260, fill: 'both' },
        ),
      )
      .then(() => ghost.remove());
  };

  const cleared = useLatestCallback((): void => {
    onClose();
    onCleared?.();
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
    if (left) {
      void play(
        cardOf(shownKey),
        [
          { transform: 'translateY(-12px) scale(.94)', opacity: 0.4 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 220 },
      );
    }
    if (drawnFor.current === null) {
      const box = cardOf(shownKey);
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

  const hadCards = useRef(false);
  useEffect(() => {
    if (!open) {
      hadCards.current = false;
      return;
    }
    if (cards.length > 0) {
      hadCards.current = true;
    } else if (hadCards.current && loaded && error === null) {
      cleared();
    }
  }, [open, cards.length, loaded, error, cleared]);

  useEffect(() => {
    if (!open || shownKey === null) {
      return undefined;
    }
    place();
    const box = cardOf(shownKey);
    const observer =
      typeof ResizeObserver === 'undefined' || box === null
        ? null
        : new ResizeObserver(() => place());
    if (box !== null) {
      observer?.observe(box);
    }
    return () => observer?.disconnect();
  }, [open, shownKey, keysKey, phone, place]);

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
    paint();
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
    if (
      target?.closest('[data-slot="transcript-card-footer"]') &&
      Date.now() - since.current < ACTION_GUARD_MS
    ) {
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
      <LoadingState>Loading your inbox…</LoadingState>
    ) : error !== null ? (
      <LoadFailed
        what="your inbox"
        message={error}
        {...(onRetry === undefined ? {} : { onRetry })}
      />
    ) : (
      <EmptyState
        data-slot="attention-gallery-empty"
        className="m-auto"
        icon={<CircleCheck />}>
        All caught up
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
        className="size-[30px] disabled:opacity-35 max-sm:size-[44px]">
        {prev ? (
          <ChevronLeft aria-hidden="true" className="size-[17px]" />
        ) : (
          <ChevronRight aria-hidden="true" className="size-[17px]" />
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
        aria-label="Cards waiting on you"
        onKeyDown={onKeyDown}
        className={cn(
          'relative isolate h-full min-h-0 overflow-hidden outline-none',
          phone && 'bg-sidebar',
        )}>
        {phone ? (
          <div className="absolute inset-x-0 top-0">
            <CoveredAlertStrip modal />
            <h2
              className={cn(
                'mt-[env(safe-area-inset-top)] flex h-[52px] items-center pl-[18px] type-phone-title text-foreground',
                keyboard && 'invisible',
              )}>
              Needs you
            </h2>
          </div>
        ) : null}
        {note === null ? (
          <div ref={keepFieldInView} className="absolute inset-0">
            <CardLayoutProvider value="gallery">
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
                onClick={(event) => {
                  if (
                    !phone &&
                    event.target instanceof Element &&
                    event.target.closest('[data-slot="attention-card-box"]') ===
                      null
                  ) {
                    onClose();
                  }
                }}
                onDragStart={onDragStart}
                className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
                {cards.map((card, at) => (
                  <div
                    key={card.key}
                    data-slot="attention-card"
                    data-kind={card.kind}
                    data-card-key={card.key}
                    aria-roledescription="slide"
                    aria-label={`${at + 1} of ${cards.length}`}
                    aria-current={at === index ? 'true' : undefined}
                    style={{ zIndex: cards.length - at }}
                    className={cn(
                      'sticky right-0 flex h-full w-full shrink-0 justify-center',
                      phone
                        ? cn(
                            'items-start px-[14px] pt-[calc(env(safe-area-inset-top)+84px)] pb-[calc(env(safe-area-inset-bottom)+78px)]',
                            keyboard && 'pt-[12px] pb-[12px]',
                          )
                        : 'items-center px-[14px] py-[64px]',
                      at !== index && 'pointer-events-none',
                    )}>
                    <div
                      data-slot="attention-card-stack"
                      inert={at !== index}
                      className={cn(
                        'group/stack relative flex max-h-full w-full max-w-[600px] origin-bottom',
                        phone && 'max-w-none',
                      )}>
                      {cards
                        .slice(at + 1, at + 3)
                        .map((behind, depth) => (
                          <span
                            key={behind.key}
                            aria-hidden="true"
                            data-slot="attention-card-edge"
                            className={cn(
                              'absolute h-[90px] rounded-dialog shadow-[0_0_0_1px_var(--border)] transition-opacity duration-fast ease-standard group-data-moving/stack:opacity-0',
                              attentionKindTint(behind.kind),
                              depth === 0
                                ? 'bg-[color-mix(in_srgb,var(--tint)_10%,var(--card))]'
                                : 'bg-[color-mix(in_srgb,var(--tint)_14%,var(--card))]',
                              EDGES[depth],
                            )}
                          />
                        ))
                        .reverse()}
                      <div
                        data-slot="attention-card-box"
                        className={cn(CARD_CLASS, 'flex max-h-full min-h-0')}>
                        <div
                          data-slot="attention-card-body"
                          className={cn(CARD_BODY, 'w-full')}>
                          {renderCard(card)}
                        </div>
                        <CloseButton className="absolute top-[17px] right-[14px] z-20 max-sm:top-[5px] max-sm:right-[4px]" />
                      </div>
                    </div>
                  </div>
                ))}
                {cards.map((card, at) => (
                  <span
                    key={`stop:${card.key}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 h-px w-full snap-start snap-always"
                    style={{ left: `${at * 100}%` }}
                  />
                ))}
              </div>
            </CardLayoutProvider>
          </div>
        ) : (
          <div
            className="absolute inset-0 flex items-center justify-center p-[14px]"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                onClose();
              }
            }}>
            <div
              className={cn(
                CARD_CLASS,
                'flex h-[220px] max-w-[600px] flex-col justify-center',
              )}>
              {note}
              <CloseButton className="absolute top-[13px] right-[14px]" />
            </div>
          </div>
        )}
        {error === null || cards.length === 0 ? null : (
          <div className="absolute inset-x-[14px] top-[14px] z-30 mx-auto max-w-[600px]">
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
        <div
          ref={flight}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
          <div
            hidden
            data-slot="attention-gallery-done"
            className="absolute inset-0 flex items-center justify-center rounded-dialog bg-[color-mix(in_srgb,var(--card)_70%,transparent)] [&[hidden]]:hidden">
            <Check className="size-[56px] text-success" strokeWidth={2.6} />
          </div>
        </div>
        {cards.length === 0 ? null : (
          <div
            ref={pagerRef}
            data-slot="attention-gallery-pager"
            title={attentionSplitText(counts)}
            className={cn(
              'absolute left-1/2 z-30 flex h-[40px] -translate-x-1/2 items-center gap-[4px] rounded-[12px] bg-card px-[5px] whitespace-nowrap shadow-[0_0_0_1px_var(--border)]',
              phone &&
                'bottom-[calc(env(safe-area-inset-bottom)+18px)] h-[48px]',
              phone && keyboard && 'hidden',
            )}>
            {step('prev', index <= 0)}
            <span
              data-slot="attention-gallery-position"
              aria-live="polite"
              className="px-[6px] text-[12.5px] text-muted-foreground tabular-nums">
              {galleryPosition(index, counts)}
            </span>
            {step('next', index >= cards.length - 1)}
          </div>
        )}
        <div
          data-slot="attention-gallery-notice"
          className={cn(
            'pointer-events-none absolute z-40',
            phone
              ? 'inset-x-0 top-[env(safe-area-inset-top)] h-[82px]'
              : 'right-[16px] bottom-[16px] left-[16px] h-[50px]',
          )}>
          <CoveringNoticeHost className="inset-y-0 items-center sm:items-end sm:justify-end" />
        </div>
      </div>
    </Dialog>
  );
}
