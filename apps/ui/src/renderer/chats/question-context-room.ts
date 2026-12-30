import { useLayoutEffect } from 'react';

import { focusBringsKeyboard } from '../components/hardware-keyboard';
import { cssZoomOf } from '../components/ui/css-zoom';
import { KEYBOARD_RISE_MS } from '../components/use-soft-keyboard-open';
import { watchPress } from '../components/watch-press';
import { CARD_SCROLLERS, footerOver } from './use-keep-field-in-view';

export const CONTEXT_REGION_SLOT = 'question-context-region';
const REGION = `[data-slot="${CONTEXT_REGION_SLOT}"]`;
const MESSAGES = '[data-slot="thread-question-context"]';
const QUESTION = '[data-slot="question-card-question"]';
const CARD_BODY = '[data-slot="transcript-card-body"]';
const PANEL = '[data-slot="question-card-panel"]';
const OPTION = '[data-slot="option-list"] > button';
const FIELD = 'input:not([type="file"]), textarea';
const PAGES = '[data-slot="question-context-pages"]';

/** The most of a long block the draft gives way for; the rest of it scrolls. */
const CONTEXT_KEPT_PX = 160;

/**
 * The most of a card's answers the block above leaves in view: two options of
 * a usual length. Longer ones scroll with their card.
 */
const ANSWERS_KEPT_PX = 200;

/** The messages' own least height, and the gap above it. */
const MESSAGES_LEAST_PX = 48 + 6;

/**
 * What of its card a question keeps in view: its answers while they are short,
 * two options, or all of them down to a field being typed in.
 */
type Kept = 'answers' | 'options' | 'field';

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
 * How far below the top of `asked` its card stays in view: the whole question
 * and its answers — every option and the field while they are short and `kept`
 * asks for them, else the first two options — or, for a card that asks no
 * question, the start of its body.
 */
function shownFrom(asked: HTMLElement, zoom: number, kept: Kept): number {
  const box = asked.getBoundingClientRect();
  if (!asked.matches(QUESTION)) {
    return Math.min(box.height / zoom, ANSWERS_KEPT_PX);
  }
  const panel = asked.closest<HTMLElement>(PANEL);
  const field = panel?.querySelector<HTMLElement>(FIELD) ?? null;
  const options = [...(panel?.querySelectorAll<HTMLElement>(OPTION) ?? [])];
  const under = (element: HTMLElement | null): number =>
    element === null
      ? 0
      : (element.getBoundingClientRect().bottom - box.bottom) / zoom;
  const all = under(field ?? options.at(-1) ?? null);
  const answers =
    kept === 'field' || (kept === 'answers' && all <= ANSWERS_KEPT_PX)
      ? all
      : Math.min(under(options[1] ?? options[0] ?? field), ANSWERS_KEPT_PX);
  return box.height / zoom + answers;
}

/**
 * The height the scroller must show, the block above left out, for what `asked`
 * keeps in view and that card's buttons. Layout sizes, never screen pixels: a
 * chat on the command center's graph is drawn scaled.
 */
function heightTo(
  asked: HTMLElement,
  region: HTMLElement | null,
  scroller: HTMLElement,
  kept: Kept,
): number {
  const zoom = cssZoomOf(scroller);
  const top =
    (asked.getBoundingClientRect().top - scroller.getBoundingClientRect().top) /
      zoom +
    scroller.scrollTop;
  const buttons =
    (footerOver(asked, scroller)?.getBoundingClientRect().height ?? 0) / zoom;
  const answered = shownFrom(asked, zoom, kept);
  // The box's bottom padding takes no room: the buttons stick over it.
  return top - (region?.offsetHeight ?? 0) + answered + buttons;
}

/** The block's height with every part at its smallest. */
function leastHeight(region: HTMLElement): number {
  region.style.maxHeight = '0px';
  return region.scrollHeight;
}

/**
 * Lays the block out in `room` pixels, or `spare` when the card gives up
 * everything but two options. It gives way in turn: its pages and toggle share
 * a row, then the answer field leaves the view, then the pages stand alone,
 * then nothing — never a cut-off sliver, never a toggle with no room to open.
 * Messages the reader opened from the card's head keep a readable height, and
 * the card scrolls.
 */
function fit(region: HTMLElement, room: number, spare: number): void {
  if (region.dataset.asked !== undefined) {
    region.style.maxHeight = `${Math.max(room, CONTEXT_KEPT_PX)}px`;
    return;
  }
  const unread =
    region.querySelector(MESSAGES) === null ? MESSAGES_LEAST_PX : 0;
  region.dataset.tight = '';
  const row = leastHeight(region);
  delete region.dataset.tight;
  const column = leastHeight(region);
  if (spare >= row + unread) {
    const height = room >= Math.min(row, column) ? room : spare;
    if (height < column) {
      region.dataset.tight = '';
    }
    region.style.maxHeight = `${height}px`;
    return;
  }
  region.dataset.pagesOnly = '';
  const pages =
    region.querySelector(PAGES) === null ? null : leastHeight(region);
  if (pages !== null && spare >= pages) {
    region.style.maxHeight = `${room >= pages ? room : spare}px`;
    return;
  }
  delete region.dataset.pagesOnly;
  region.style.maxHeight = '';
  region.dataset.away = '';
}

function reset(region: HTMLElement): void {
  delete region.dataset.away;
  delete region.dataset.tight;
  delete region.dataset.pagesOnly;
  region.style.maxHeight = '';
}

/**
 * Caps the block above a question so the question, its answers and its buttons
 * stay in the box that scrolls the card: the block gives way first.
 */
export function capRegion(region: HTMLElement): void {
  const scroller = region.closest<HTMLElement>(CARD_SCROLLERS);
  if (scroller === null || region.closest('[hidden]') !== null) {
    return;
  }
  const messages = region.querySelector<HTMLElement>(MESSAGES);
  const read = [region.scrollTop, messages?.scrollTop ?? 0] as const;
  const boxes = [scroller, transcriptOver(scroller)].flatMap((box) =>
    box === null ? [] : [{ box, scrolled: box.scrollTop }],
  );
  reset(region);
  const asked =
    shownIn(scroller, QUESTION, (element) => follows(region, element)) ??
    shownIn(scroller, CARD_BODY, (element) => follows(region, element));
  if (asked !== null) {
    const room = (kept: Kept): number =>
      scroller.clientHeight - heightTo(asked, region, scroller, kept);
    // A field being typed in is kept whole: the block gives way for it.
    const field = asked.closest(PANEL)?.querySelector(FIELD);
    const typing = field !== null && field === document.activeElement;
    fit(
      region,
      room(typing ? 'field' : 'answers'),
      room(typing ? 'field' : 'options'),
    );
  }
  region.scrollTop = read[0];
  if (messages) {
    messages.scrollTop = read[1];
  }
  // Measured at its smallest the block leaves the card, and the taller transcript over the dock, less to scroll, and the browser holds them there.
  for (const { box, scrolled } of boxes) {
    if (box.scrollTop < scrolled) {
      box.scrollTop = scrolled;
    }
  }
}

/** The transcript that takes the height a docked card gives up. */
function transcriptOver(scroller: HTMLElement): HTMLElement | null {
  return (
    scroller
      .closest('[data-slot="pinned-request"]')
      ?.parentElement?.querySelector<HTMLElement>(
        ':scope > [data-slot="transcript"]',
      ) ?? null
  );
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
    reset(region);
  }
  const messages = region?.querySelector<HTMLElement>(MESSAGES);
  const whole =
    region === null
      ? 0
      : region.scrollHeight +
        (messages ? messages.scrollHeight - messages.clientHeight : 0);
  return {
    height:
      heightTo(question, region, scroller, 'answers') +
      Math.min(whole, CONTEXT_KEPT_PX),
    region,
  };
}

/**
 * Keeps `region` capped as what it holds changes (`content`), as the box around
 * it is resized or the card is brought on screen, and as focus moves in it.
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
    const recap = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => capRegion(region));
    };
    // Focus moves as a press lands, so what it presses must not move under it.
    let owed = false;
    const press = watchPress(() => {
      if (owed) {
        owed = false;
        recap();
      }
    });
    // A keyboard on its way resizes the box, which caps the block then: capped
    // at the focus too, the question would move twice.
    let rising: ReturnType<typeof setTimeout> | undefined;
    const focusMoved = (event: FocusEvent): void => {
      clearTimeout(rising);
      if (focusBringsKeyboard(event)) {
        owed = false;
        cancelAnimationFrame(frame);
        rising = setTimeout(recap, KEYBOARD_RISE_MS);
      } else if (press.held()) {
        owed = true;
      } else {
        recap();
      }
    };
    scroller.addEventListener('focusin', focusMoved);
    scroller.addEventListener('focusout', focusMoved);
    const observer = new ResizeObserver((entries) => {
      // In the frame its box is resized, or the question moves once for the
      // box and once more for the block.
      if (entries.some((entry) => entry.target === scroller)) {
        cancelAnimationFrame(frame);
        clearTimeout(rising);
        capRegion(region);
      } else {
        recap();
      }
    });
    observer.observe(scroller);
    observer.observe(region);
    // A tab of another question changes what the block must leave room for.
    scroller
      .querySelectorAll(CARD_BODY)
      .forEach((body) => observer.observe(body));
    return () => {
      press.stop();
      clearTimeout(rising);
      scroller.removeEventListener('focusin', focusMoved);
      scroller.removeEventListener('focusout', focusMoved);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [region]);
}
