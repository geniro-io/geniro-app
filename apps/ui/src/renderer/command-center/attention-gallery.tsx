import { ChevronLeft, ChevronRight, CircleCheck } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useKeepFieldInView } from '../chats/use-keep-field-in-view';
import { CoveringNoticeHost } from '../components/action-notice';
import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
import { LoadFailed, LoadingState } from '../components/load-state';
import {
  CARD_SCROLLER_CLASS,
  CardLayoutProvider,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { focusOnNothing } from '../components/ui/return-focus';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { ATTENTION_GROUP_LOOK } from './attention-kinds';
import {
  type AttentionCard,
  type AttentionCounts,
  attentionSplitParts,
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

function reducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export interface AttentionGalleryProps {
  open: boolean;
  onClose: () => void;
  cards: readonly AttentionCard[];
  counts: AttentionCounts;
  /** Full screen, where Back closes it. */
  phone: boolean;
  /** False until every source of the cards has answered once; "All caught up" waits for it. */
  loaded?: boolean;
  onRetry?: () => void;
  /** Why the last answer or Dismiss did not land, or null. */
  error?: string | null;
  renderCard: (card: AttentionCard) => React.ReactNode;
}

/**
 * A card is as tall as what it holds, its actions right under it; one taller
 * than the slide scrolls inside, its actions held at the slide's bottom edge.
 */
const CARD_BODY = cn(
  CARD_SCROLLER_CLASS,
  'max-h-full rounded-card shadow-[0_0_0_1px_var(--border)]',
);

/**
 * The column holds one card and a 56px sliver of each neighbour beside its
 * 20px gap, so a neighbour peeks in by the same amount at every width; the card
 * itself is at most 720px. Nearly the whole width on a phone.
 */
const COLUMN_WIDTH = 'mx-auto w-full max-w-[872px]';
const SLIDE_WIDTH =
  '[--slide:calc(100cqw-152px)] max-sm:[--slide:calc(100cqw-40px)]';

/** Arrows at the gallery's sides, over the neighbouring cards. */
function SideArrow({
  side,
  disabled,
  onPress,
}: {
  side: 'prev' | 'next';
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const prev = side === 'prev';
  return (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      data-slot={`attention-gallery-${side}`}
      aria-label={prev ? 'Previous card' : 'Next card'}
      title={prev ? 'Previous card (←)' : 'Next card (→)'}
      disabled={disabled}
      onClick={onPress}
      className={cn(
        'absolute top-1/2 z-20 size-[36px] -translate-y-1/2 rounded-full bg-card text-foreground shadow-panel-md max-sm:hidden',
        prev ? 'left-[16px]' : 'right-[16px]',
      )}>
      {prev ? (
        <ChevronLeft aria-hidden="true" className="size-[18px]" />
      ) : (
        <ChevronRight aria-hidden="true" className="size-[18px]" />
      )}
    </Button>
  );
}

/**
 * Everything that waits on the user, one card at a time in the middle of a
 * horizontal track with its neighbours peeking in at the sides: the side
 * arrows, a press on a neighbour, the arrow keys, a mouse drag and a finger
 * swipe each move one card, and moving never changes a card. A card that arrives keeps the card in
 * view where it is; a card whose thing is done leaves, and the next takes its
 * place. Every open starts on the first card; the card in view is held only
 * while it is open.
 */
export function AttentionGallery({
  open,
  onClose,
  cards,
  counts,
  phone,
  loaded = true,
  onRetry,
  error = null,
  renderCard,
}: AttentionGalleryProps): React.JSX.Element | null {
  const regionRef = useRef<HTMLDivElement | null>(null);
  const keepFieldInView = useKeepFieldInView();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [openedAs, setOpenedAs] = useState(open);
  const seenKeys = useRef<readonly string[]>([]);
  if (openedAs !== open) {
    setOpenedAs(open);
    setCurrentKey(null);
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

  const slideOf = (key: string | null): HTMLElement | null =>
    key === null
      ? null
      : ([
          ...(trackRef.current?.querySelectorAll<HTMLElement>(
            '[data-card-key]',
          ) ?? []),
        ].find((slide) => slide.dataset.cardKey === key) ?? null);

  const bring = (key: string | null, smooth: boolean): void => {
    const track = trackRef.current;
    const slide = slideOf(key);
    if (track === null || slide === null) {
      return;
    }
    const left = slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2;
    if (typeof track.scrollTo === 'function') {
      track.scrollTo({
        left,
        behavior: smooth && !reducedMotion() ? 'smooth' : 'auto',
      });
    } else {
      track.scrollLeft = left;
    }
  };

  const recentre = useLatestCallback((): void => {
    bring(shownKey, false);
  }, []);
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    let width = window.innerWidth;
    const onResize = (): void => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        recentre();
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, recentre]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const settle = window.setTimeout(
      () => regionRef.current?.focus({ preventScroll: true }),
      0,
    );
    return () => window.clearTimeout(settle);
  }, [open]);

  const keysKey = keys.join('\n');
  useLayoutEffect(() => {
    if (open) {
      bring(shownKey, false);
    }
    // Re-centred whenever the cards or the layout change, so neither moves the card in view.
  }, [open, keysKey, shownKey, phone]);

  useEffect(() => {
    if (open && focusOnNothing(document.activeElement)) {
      regionRef.current?.focus({ preventScroll: true });
    }
  }, [open, keysKey]);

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

  const go = (step: number): void => {
    if (index < 0) {
      return;
    }
    const next = Math.max(0, Math.min(cards.length - 1, index + step));
    keepFocus(next);
    const key = keys[next] ?? null;
    setCurrentKey(key);
    bring(key, true);
  };

  const scrollEnd = useRef<number | null>(null);
  const onScroll = (): void => {
    if (scrollEnd.current !== null) {
      window.clearTimeout(scrollEnd.current);
    }
    scrollEnd.current = window.setTimeout(() => {
      scrollEnd.current = null;
      const track = trackRef.current;
      if (track === null || drag.current !== null) {
        return;
      }
      const middle = track.scrollLeft + track.clientWidth / 2;
      let nearest: string | null = null;
      let distance = Number.POSITIVE_INFINITY;
      for (const slide of track.querySelectorAll<HTMLElement>(
        '[data-card-key]',
      )) {
        const centre = slide.offsetLeft + slide.clientWidth / 2;
        if (Math.abs(centre - middle) < distance) {
          distance = Math.abs(centre - middle);
          nearest = slide.dataset.cardKey ?? null;
        }
      }
      if (nearest !== null && nearest !== currentKey) {
        setCurrentKey(nearest);
      }
    }, 120);
  };
  useEffect(
    () => () => {
      if (scrollEnd.current !== null) {
        window.clearTimeout(scrollEnd.current);
      }
    },
    [],
  );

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
    if (dragged.current) {
      dragged.current = false;
      event.preventDefault();
      event.stopPropagation();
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

  const split = attentionSplitParts(counts);
  // Side by side, seven three-digit counts do not fit a 360px phone.
  const tiled = split.length > 1;
  // The words need the room of a full-width gallery; below it a kind is its icon and number, named in its tooltip.
  const wordsClass = !tiled
    ? undefined
    : split.length > 7
      ? 'max-xl:sr-only'
      : 'max-lg:sr-only';
  const position =
    cards.length === 0 ? 'Nothing waiting' : `${index + 1} of ${cards.length}`;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen={phone}
      flush
      className={cn(
        phone
          ? 'flex h-full flex-col'
          : 'grid max-h-[min(760px,calc(100vh-4rem))] w-[min(1120px,calc(100vw-4rem))] max-w-none grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]',
      )}
      title={
        <span
          data-slot="attention-gallery-title"
          className="flex min-w-0 items-center gap-[10px]">
          <span className="shrink-0 text-[14px] font-semibold whitespace-nowrap">
            Inbox
          </span>
          {split.length === 0 ? null : (
            <span
              data-slot="attention-gallery-split"
              className="flex min-w-0 items-center gap-[6px] overflow-x-auto font-normal [scrollbar-width:none] max-sm:gap-[4px]">
              {split.map((part) => {
                const { hue, icon: Icon } = ATTENTION_GROUP_LOOK[part.group];
                return (
                  <Tag
                    key={part.group}
                    variant="kind"
                    hue={hue}
                    icon={<Icon />}
                    data-group={part.group}
                    title={part.text}
                    className={cn(
                      'font-medium',
                      tiled &&
                        'max-sm:h-[36px] max-sm:min-w-[28px] max-sm:flex-col max-sm:justify-center max-sm:gap-[2px] max-sm:px-[3px]',
                    )}>
                    {part.count}
                    <span className={wordsClass}> {part.words}</span>
                  </Tag>
                );
              })}
            </span>
          )}
        </span>
      }>
      <div
        ref={regionRef}
        tabIndex={-1}
        data-slot="attention-gallery"
        role="region"
        aria-roledescription="carousel"
        aria-label="Cards waiting on you"
        onKeyDown={onKeyDown}
        className="relative flex h-full min-h-0 flex-col gap-[10px] pb-[max(8px,env(safe-area-inset-bottom))] outline-none max-sm:gap-[4px] max-sm:pb-[max(4px,env(safe-area-inset-bottom))]">
        {error === null || cards.length === 0 ? null : (
          <ErrorBanner
            message={error}
            className="mx-5 mt-[14px] shrink-0"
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
        )}
        {cards.length === 0 && (!loaded || error !== null) ? (
          error === null ? (
            <LoadingState>Loading your inbox…</LoadingState>
          ) : (
            <LoadFailed
              what="your inbox"
              message={error}
              {...(onRetry === undefined ? {} : { onRetry })}
            />
          )
        ) : cards.length === 0 ? (
          <EmptyState
            data-slot="attention-gallery-empty"
            className="m-auto"
            icon={<CircleCheck />}>
            All caught up
          </EmptyState>
        ) : (
          <>
            <div
              ref={keepFieldInView}
              data-slot="attention-gallery-column"
              className={cn(
                '@container relative min-h-0',
                phone ? 'flex-initial' : 'flex-1',
                COLUMN_WIDTH,
                SLIDE_WIDTH,
              )}>
              <CardLayoutProvider value="gallery">
                <div
                  ref={trackRef}
                  data-slot="attention-gallery-track"
                  onScroll={onScroll}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onClickCapture={onClickCapture}
                  onDragStart={onDragStart}
                  className="relative flex h-full snap-x snap-mandatory gap-[20px] overflow-x-auto overflow-y-hidden px-[calc((100cqw-var(--slide))/2)] pt-[12px] pb-[4px] [scrollbar-width:none] max-sm:gap-[12px]">
                  {cards.map((card, at) => (
                    <div
                      key={card.key}
                      data-slot="attention-card"
                      data-kind={card.kind}
                      data-card-key={card.key}
                      aria-roledescription="slide"
                      aria-label={`${at + 1} of ${cards.length}`}
                      aria-current={at === index ? 'true' : undefined}
                      className={cn(
                        'relative flex w-[var(--slide)] min-w-0 shrink-0 snap-center snap-always flex-col transition-[opacity,scale] duration-panel ease-standard motion-reduce:transition-opacity',
                        phone ? 'justify-start' : 'justify-center',
                        at === index
                          ? 'opacity-100'
                          : 'scale-[.96] opacity-40 motion-reduce:scale-100',
                      )}>
                      <div
                        data-slot="attention-card-body"
                        inert={at !== index}
                        className={CARD_BODY}>
                        {renderCard(card)}
                      </div>
                      {at === index ? null : (
                        <button
                          type="button"
                          tabIndex={-1}
                          data-slot="attention-card-peek"
                          aria-label={`Show card ${at + 1} of ${cards.length}`}
                          className="absolute inset-0 cursor-pointer rounded-card"
                          onClick={() => go(at - index)}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </CardLayoutProvider>
              <SideArrow
                side="prev"
                disabled={index <= 0}
                onPress={() => go(-1)}
              />
              <SideArrow
                side="next"
                disabled={index >= cards.length - 1}
                onPress={() => go(1)}
              />
            </div>
            <div
              data-slot="attention-gallery-pager"
              className="flex shrink-0 items-center justify-center gap-[4px] sm:h-[50px]">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-slot="attention-gallery-step-prev"
                aria-label="Previous card"
                className="size-[44px] sm:hidden"
                disabled={index <= 0}
                onClick={() => go(-1)}>
                <ChevronLeft aria-hidden="true" />
              </Button>
              <span
                data-slot="attention-gallery-position"
                className="min-w-[64px] text-center text-[12px] text-hint tabular-nums">
                {position}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-slot="attention-gallery-step-next"
                aria-label="Next card"
                className="size-[44px] sm:hidden"
                disabled={index >= cards.length - 1}
                onClick={() => go(1)}>
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </>
        )}
        {/* A place of the notice's own, there with or without one: under the pager on a phone, right of the count on a wider screen. */}
        <div
          data-slot="attention-gallery-notice"
          className="pointer-events-none relative h-[82px] shrink-0 sm:absolute sm:right-[8px] sm:bottom-[max(8px,env(safe-area-inset-bottom))] sm:h-[50px] sm:w-[calc(50%-52px)]">
          <CoveringNoticeHost className="inset-y-0 items-center sm:justify-end" />
        </div>
      </div>
    </Dialog>
  );
}
