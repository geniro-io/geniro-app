import { useLayoutEffect } from 'react';

import { cssZoomOf } from '../components/ui/css-zoom';
import { footerOver } from './use-keep-field-in-view';

export const CONTEXT_REGION_SLOT = 'question-context-region';
const REGION = `[data-slot="${CONTEXT_REGION_SLOT}"]`;
const MESSAGES = '[data-slot="thread-question-context"]';
const QUESTION = '[data-slot="question-card-question"]';
const CARD_BODY = '[data-slot="transcript-card-body"]';

/** The boxes a card is answered in: each scrolls it, so each can hold its question on screen. */
const CARD_SCROLLERS = [
  'pinned-request-cards',
  'attention-card-body',
  'answer-popover',
]
  .map((slot) => `[data-slot="${slot}"]`)
  .join(', ');

/** The most of a long block the draft gives way for; the rest of it scrolls. */
const CONTEXT_KEPT_PX = 160;

/** Under a page card's height the block is put away whole, not cut to a sliver. */
const CONTEXT_LEAST_PX = 40;

/** A question up to this many lines is held whole; a longer one scrolls with its card. */
const QUESTION_LINES = 3;

function shownIn(
  scroller: HTMLElement,
  selector: string,
  wanted: (element: HTMLElement) => boolean = () => true,
): HTMLElement | null {
  return (
    [...scroller.querySelectorAll<HTMLElement>(selector)].find(
      (element) => element.closest('[hidden]') === null && wanted(element),
    ) ?? null
  );
}

const follows = (region: HTMLElement, element: HTMLElement): boolean =>
  !region.contains(element) &&
  (region.compareDocumentPosition(element) &
    Node.DOCUMENT_POSITION_FOLLOWING) !==
    0;

/**
 * The height the scroller must show, the block above left out, for the question
 * `asked` (a line of it for a card that asks no question) and that card's
 * buttons. Layout sizes, never screen pixels: a chat on the command center's
 * graph is drawn scaled.
 */
function heightTo(
  asked: HTMLElement,
  region: HTMLElement | null,
  scroller: HTMLElement,
): number {
  const zoom = cssZoomOf(scroller);
  const top =
    (asked.getBoundingClientRect().top - scroller.getBoundingClientRect().top) /
      zoom +
    scroller.scrollTop;
  const line = Number.parseFloat(getComputedStyle(asked).lineHeight) || 20;
  const question = asked.matches(QUESTION)
    ? Math.min(
        Math.max(asked.getBoundingClientRect().height / zoom, line),
        line * QUESTION_LINES,
      )
    : line;
  const buttons =
    (footerOver(asked, scroller)?.getBoundingClientRect().height ?? 0) / zoom;
  const foot = Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
  return top - (region?.offsetHeight ?? 0) + question + buttons + foot;
}

/** Caps the block above a question so the question and its buttons stay in the box that scrolls the card. */
export function capRegion(region: HTMLElement): void {
  const scroller = region.closest<HTMLElement>(CARD_SCROLLERS);
  if (scroller === null || region.closest('[hidden]') !== null) {
    return;
  }
  const messages = region.querySelector<HTMLElement>(MESSAGES);
  const read = [region.scrollTop, messages?.scrollTop ?? 0] as const;
  delete region.dataset.away;
  region.style.maxHeight = '';
  const asked =
    shownIn(scroller, QUESTION, (element) => follows(region, element)) ??
    shownIn(scroller, CARD_BODY, (element) => follows(region, element));
  if (asked !== null) {
    const room = scroller.clientHeight - heightTo(asked, region, scroller);
    if (room < CONTEXT_LEAST_PX) {
      region.dataset.away = '';
    } else {
      region.style.maxHeight = `${room}px`;
    }
  }
  region.scrollTop = read[0];
  if (messages) {
    messages.scrollTop = read[1];
  }
}

/**
 * What the card on screen needs below the dock's own header rows to show its
 * question and buttons, with a glance of what stands above the question; null
 * when it asks none. `region` is that block, to be capped once the room is given.
 */
export function dockedQuestionRoom(
  scroller: HTMLElement,
): { height: number; region: HTMLElement | null } | null {
  const question = shownIn(scroller, QUESTION);
  if (question === null) {
    return null;
  }
  const region = shownIn(scroller, REGION, (element) =>
    follows(element, question),
  );
  if (region !== null) {
    delete region.dataset.away;
  }
  const messages = region?.querySelector<HTMLElement>(MESSAGES);
  const whole =
    region === null
      ? 0
      : region.scrollHeight +
        (messages ? messages.scrollHeight - messages.clientHeight : 0);
  return {
    height:
      heightTo(question, region, scroller) + Math.min(whole, CONTEXT_KEPT_PX),
    region,
  };
}

/**
 * Keeps `region` capped as what it holds changes (`content`) and as the box
 * around it is resized or the card is brought on screen.
 */
export function useContextRoom(
  region: HTMLElement | null,
  ...content: unknown[]
): void {
  useLayoutEffect(() => {
    if (region !== null) {
      capRegion(region);
    }
  }, [region, ...content]);

  useLayoutEffect(() => {
    const scroller = region?.closest<HTMLElement>(CARD_SCROLLERS);
    if (!region || !scroller || typeof ResizeObserver === 'undefined') {
      return;
    }
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => capRegion(region));
    });
    observer.observe(scroller);
    observer.observe(region);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [region]);
}
