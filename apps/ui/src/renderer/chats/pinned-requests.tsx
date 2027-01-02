import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  MessageCircleQuestion,
  MessageCircleX,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import {
  CardLayoutProvider,
  DOCKED_HEAD_CLASS,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { hasEscapeLayer } from '../components/ui/escape-layers';
import { FOCUSABLE_SELECTOR } from '../components/ui/focus-trap';
import { FoldChevron } from '../components/ui/fold-chevron';
import { focusOnNothing, focusTakenFrom } from '../components/ui/return-focus';
import {
  PHONE_TOUCH_REACH_UP_CLASS,
  PHONE_TOUCH_ROW_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { DOCK_COLUMN_GUTTER } from './chat-column';
import {
  GOAL_CHANGE_CARD,
  GOAL_CHECK_CARD,
  PROPOSE_SCHEDULE,
  THREAD_STARTS_CARD,
} from './geniro-tool';
import { focusChatComposer } from './row-focus';
import { scheduleAskWords } from './schedule-proposal-payload';
import { threadQuestionRelayOfRow } from './thread-question-card';
import { readThreadStartsCard, startsAskWords } from './thread-starts-payload';
import { useThreadFlag, useThreadFlags } from './thread-ui-memory';
import { TRANSCRIPT_SCROLL_CLASS } from './transcript-row';
import { useDockTyping } from './use-dock-typing';
import { useDraftRoom } from './use-draft-room';
import { useKeepFieldInView } from './use-keep-field-in-view';
import { useOwnCardFirst } from './use-own-card-first';
import { usePullToFold } from './use-pull-to-fold';
import {
  DockAnsweredContext,
  FOLDED,
  useUnaskedCard,
} from './use-unasked-card';
import { UnseenDot } from './wait-mark';

export const pinnedRequestsFoldedKey = (pinnedId: string): string =>
  `pinned-requests:folded:${pinnedId}`;

interface RequestQuestion {
  header?: unknown;
  question?: unknown;
}

/** What a request asks: a relayed one's own request in the managed thread, else its own payload. */
function askedOf(item: { payload?: unknown }): unknown {
  return threadQuestionRelayOfRow(item.payload) ?? item.payload;
}

function questionsOf(item: { payload?: unknown }): RequestQuestion[] {
  const questions = (askedOf(item) as { questions?: unknown } | null)
    ?.questions;
  return Array.isArray(questions)
    ? questions.filter(
        (entry): entry is RequestQuestion =>
          typeof entry === 'object' && entry !== null,
      )
    : [];
}

/** Whether the Manager's dock folds a card: every request another chat raised, whatever it asks. */
export function foldsInManager(item: { payload?: unknown }): boolean {
  return threadQuestionRelayOfRow(item.payload) !== null;
}

/** Whether another chat's card came back with what its agent says to the user's question. */
function bringsReply(item: { payload?: unknown }): boolean {
  return threadQuestionRelayOfRow(item.payload)?.cameBack !== undefined;
}

const replySeenKey = (cardId: string): string => `dock-reply-seen:${cardId}`;

/** The docked cards that came back with a reply and have not been on screen since. */
function useUnseenReplies(
  cards: readonly DockCard[],
  onScreen: string,
): ReadonlySet<string> {
  const seen = useThreadFlags();
  const shown = cards.some(
    (card) =>
      card.id === onScreen &&
      bringsReply(card) &&
      seen.get(replySeenKey(card.id)) !== true,
  );
  useEffect(() => {
    if (shown) {
      seen.set(replySeenKey(onScreen), true);
    }
  }, [shown, onScreen]);
  return new Set(
    cards
      .filter(
        (card) =>
          card.id !== onScreen &&
          bringsReply(card) &&
          seen.get(replySeenKey(card.id)) !== true,
      )
      .map(({ id }) => id),
  );
}

/** Whether a pinned request asks the user a question, rather than for an approval. */
export function isQuestionRequest(item: { payload?: unknown }): boolean {
  return questionsOf(item).length > 0;
}

/** What the docked requests wait on: a question when any of them asks one, an approval when all of them are approvals, nothing when none is docked. */
export function awaitingKindOf(
  requests: readonly { payload?: unknown }[],
): 'question' | 'approval' | null {
  if (requests.length === 0) {
    return null;
  }
  return requests.some(isQuestionRequest) ? 'question' : 'approval';
}

/**
 * One card in the dock: an open question or approval request, an analysis's
 * recommendations card, a reflection's lessons card, or the sign-ins the run
 * needs from the user.
 */
export interface DockCard {
  id: string;
  kind: 'request' | 'recommendations' | 'lessons' | 'sign-ins';
  /** A request's own payload: its questions, its tool. */
  payload?: unknown;
  /** A request whose question closed before the answer reached it: it holds that answer and waits on nothing. */
  notSent?: boolean;
  /** The items on a recommendations card; the lessons still undecided on a lessons card; the sign-ins on a sign-ins card. */
  count?: number;
}

/** The row of a card that waits in the dock: nothing to read, only the place a jump to it lands on. */
export function DockedRowAnchor(): React.JSX.Element {
  return <span data-slot="docked-row-anchor" className="block" />;
}

function onlyQuestions(cards: readonly DockCard[]): boolean {
  return cards.every(
    (card) => card.kind === 'request' && isQuestionRequest(card),
  );
}

function onlySignIns(cards: readonly DockCard[]): boolean {
  return cards.length > 0 && cards.every((card) => card.kind === 'sign-ins');
}

const waits = (card: { notSent?: boolean }): boolean => card.notSent !== true;

/**
 * What waits on the user, then the answers that were not sent, which wait on
 * nothing, then the cards that came back with a reply. Three counts go without
 * their lead: a phone has no room for it.
 */
export function waitingOnYouLabel(
  cards: readonly DockCard[],
  replied = 0,
): string {
  const waiting = cards.filter(waits);
  const notSent = cards.length - waiting.length;
  const counts =
    waiting.length === 0
      ? [`Not sent · ${notSent} ${notSent === 1 ? 'answer' : 'answers'}`]
      : [
          waitingLabel(waiting, notSent === 0 || replied === 0),
          ...(notSent === 0 ? [] : [`${notSent} not sent`]),
        ];
  return [...counts, ...(replied === 0 ? [] : [`${replied} replied`])].join(
    ' · ',
  );
}

/** Counts the questions when every waiting card asks some, the sign-ins when only sign-ins wait, else the cards. */
function waitingLabel(cards: readonly DockCard[], lead: boolean): string {
  if (onlySignIns(cards)) {
    const count = cards.reduce((total, card) => total + (card.count ?? 0), 0);
    return `Sign-in needed · ${count}`;
  }
  const questions = onlyQuestions(cards);
  const count = questions
    ? cards.reduce((total, card) => total + questionsOf(card).length, 0)
    : cards.length;
  const noun = questions ? 'question' : 'request';
  return `${lead ? 'Waiting on you · ' : ''}${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Whether the page has lost focus: it sits on the body or nowhere. */
function focusLost(): boolean {
  return focusOnNothing(document.activeElement);
}

/**
 * Where focus goes once the docked card that held it has gone: the dock's
 * card now shown, else the chat's composer. Only a card the user brought there
 * takes it on a control: on any other, the next Enter would answer it. On a touch screen with no
 * hardware keyboard the composer is left alone, since focusing it raises the
 * keyboard nobody asked for.
 */
function focusAfterCardLeft(
  dock: HTMLElement | null,
  around: HTMLElement | null,
  asked: boolean,
): void {
  const shownCard = dock?.querySelector<HTMLElement>(
    '[data-slot="pinned-request-cards"]:not([hidden]) [data-dock-card]:not([hidden])',
  );
  const next = asked
    ? shownCard?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    : shownCard;
  if (next !== null && next !== undefined) {
    next.focus({ preventScroll: true });
    return;
  }
  focusChatComposer(around);
}

/**
 * Keeps the keyboard's place when an answered card leaves the dock, or the
 * dock goes with its last card: focus it held would otherwise fall to the
 * page, and the next Tab would start from the window's top. The same when a
 * card that came by itself takes the control that held it.
 */
function useFocusAfterCardLeaves(
  dockRef: React.RefObject<HTMLDivElement | null>,
  cards: string,
  onScreen: string,
  asked: () => boolean,
): {
  onFocus: () => void;
  onBlur: (event: React.FocusEvent) => void;
} {
  const held = useRef(false);
  const aroundRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    aroundRef.current = dockRef.current?.parentElement ?? null;
    return () => {
      const around = aroundRef.current;
      queueMicrotask(() => {
        if (held.current && focusLost()) {
          focusAfterCardLeft(null, around, asked());
        }
      });
    };
  }, [dockRef]);
  useLayoutEffect(() => {
    if (held.current && focusLost()) {
      focusAfterCardLeft(dockRef.current, aroundRef.current, asked());
    }
  }, [cards, dockRef, asked]);
  useLayoutEffect(() => {
    if (onScreen !== FOLDED && !asked() && held.current && focusLost()) {
      focusAfterCardLeft(dockRef.current, aroundRef.current, false);
    }
  }, [onScreen, dockRef, asked]);
  return {
    onFocus: () => {
      held.current = true;
    },
    onBlur: (event) => {
      const target = event.target;
      const to = event.relatedTarget;
      if (to instanceof Node && dockRef.current?.contains(to) === true) {
        return;
      }
      queueMicrotask(() => {
        held.current = focusTakenFrom(target);
      });
    },
  };
}

const GOAL_CARD_ASKS: Readonly<Record<string, string>> = {
  [GOAL_CHECK_CARD]: 'asks to check a goal',
  [GOAL_CHANGE_CARD]: 'asks to change a goal',
};

function askedToolOf(item: { payload?: unknown }): string | null {
  const name = (askedOf(item) as { toolName?: unknown } | null)?.toolName;
  return typeof name === 'string' && name !== '' ? name : null;
}

/** What a card asking no question is after. */
function toolAsksOf(item: { payload?: unknown }): string {
  const name = askedToolOf(item);
  if (name === THREAD_STARTS_CARD) {
    const starts = readThreadStartsCard(
      (askedOf(item) as { input?: unknown }).input,
    );
    return `asks to ${startsAskWords(starts?.works ?? [])}`;
  }
  if (name === PROPOSE_SCHEDULE) {
    const { input } = askedOf(item) as { input?: unknown };
    return `asks to ${scheduleAskWords(input)}`;
  }
  return name === null
    ? 'asks for your approval'
    : (GOAL_CARD_ASKS[name] ?? `asks to run ${name}`);
}

const CARD_NAME = {
  recommendations: 'Recommendations',
  lessons: 'Lessons',
  'sign-ins': 'Sign-ins',
} as const;

/** Each docked card in words, oldest first, for the arrows that step to it and for a screen reader. */
export function dockNamesOf<T extends DockCard>(
  cards: readonly T[],
  askerOf: (request: T) => string | null,
): { id: string; title: string }[] {
  return cards.map((card) => {
    if (card.kind !== 'request') {
      return { id: card.id, title: `${CARD_NAME[card.kind]} waiting on you` };
    }
    const asker = askerOf(card) ?? 'Agent';
    const questions = questionsOf(card);
    const first = questions[0]?.question;
    const asked = typeof first === 'string' ? first : 'a question';
    if (!waits(card)) {
      return {
        id: card.id,
        title: `Your answer was not sent. ${asker} asked: ${asked}`,
      };
    }
    const asks = questions.length === 0 ? toolAsksOf(card) : `asks: ${asked}`;
    return {
      id: card.id,
      title: bringsReply(card)
        ? `${asker} replied to you and ${asks}`
        : `${asker} ${asks}`,
    };
  });
}

/**
 * Which docked request is on screen. The first one shown is the newest; after
 * that the choice stays where the user put it, so a request that arrives later
 * only adds a step. When the shown one leaves (answered or expired), the one
 * that took its place in the list is shown, else the last. Neither pick lands on
 * an answer that was not sent while a card that waits is docked.
 */
export function useDockSelection(
  requests: readonly { id: string; notSent?: boolean }[],
): [string | undefined, (id: string) => void] {
  const [chosen, setChosen] = useState<string | null>(null);
  const lastIndex = useRef<number | null>(null);
  let index = chosen === null ? -1 : requests.findIndex((r) => r.id === chosen);
  if (index === -1) {
    index =
      lastIndex.current === null
        ? requests.length - 1
        : Math.min(lastIndex.current, requests.length - 1);
    if (requests[index]?.notSent === true && requests.some(waits)) {
      index = requests.findLastIndex(waits);
    }
  }
  const shownId = requests[index]?.id;
  useEffect(() => {
    lastIndex.current = index === -1 ? null : index;
    if (shownId !== undefined && shownId !== chosen) {
      setChosen(shownId);
    }
  }, [index, shownId, chosen]);
  return [shownId, setChosen];
}

/** The rows over the dock end 6px above it, so a control of its head reaches no further up. */
const DOCK_CONTROL_REACH_CLASS = 'max-sm:after:h-[36px]';

/** Which of several cards is on screen, with a step to each side. */
function DockSteps({
  names,
  replies,
  shownId,
  onShow,
}: {
  names: readonly { id: string; title: string }[];
  /** The cards with a reply not seen yet: the arrow on their side carries the unread dot. */
  replies: ReadonlySet<string>;
  shownId: string;
  onShow: (id: string) => void;
}): React.JSX.Element {
  const at = names.findIndex(({ id }) => id === shownId);
  const step = (
    towards: readonly { id: string; title: string }[],
    to: { id: string; title: string } | undefined,
    name: string,
    glyph: 'back' | 'on',
  ): React.JSX.Element => {
    const replied = towards.some(({ id }) => replies.has(id));
    const label = replied ? `${name}, a chat replied to you` : name;
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={cn(
          'relative size-[24px] rounded-md text-muted-foreground max-sm:w-[36px]',
          glyph === 'on' && 'max-sm:mr-[4px]',
          PHONE_TOUCH_REACH_UP_CLASS,
          DOCK_CONTROL_REACH_CLASS,
          'max-sm:after:min-w-touch',
        )}
        disabled={to === undefined}
        aria-label={label}
        title={to === undefined ? label : `${label}: ${to.title}`}
        onClick={() => to !== undefined && onShow(to.id)}>
        {glyph === 'back' ? (
          <ChevronLeft aria-hidden="true" className="size-[14px]" />
        ) : (
          <ChevronRight aria-hidden="true" className="size-[14px]" />
        )}
        {replied ? (
          <UnseenDot
            title="A chat replied to you"
            className={cn(
              'absolute top-[3px]',
              glyph === 'back'
                ? 'left-[3px] max-sm:left-[9px]'
                : 'right-[3px] max-sm:right-[9px]',
            )}
          />
        ) : null}
      </Button>
    );
  };
  return (
    <>
      {step(names.slice(0, at), names[at - 1], 'Previous request', 'back')}
      <span
        data-slot="pinned-request-position"
        aria-live="polite"
        className="text-[12px] whitespace-nowrap text-muted-foreground tabular-nums max-sm:text-[13px]">
        {at + 1} of {names.length}
      </span>
      {step(names.slice(at + 1), names[at + 1], 'Next request', 'on')}
    </>
  );
}

/** One part of the dock folded to a line, pressed to open it. */
function DockLine({
  cards,
  label,
  replies,
  part,
  onOpen,
  onPointerDown,
  hidden,
  slot = 'pinned-request-line',
}: {
  cards: readonly DockCard[];
  label?: string;
  replies: ReadonlySet<string>;
  part: DockPart;
  onOpen: () => void;
  onPointerDown?: () => void;
  hidden?: boolean;
  slot?: string;
}): React.JSX.Element {
  const waiting = cards.filter(waits);
  const replied = cards.filter(({ id }) => replies.has(id)).length;
  const nothingWaits = waiting.length === 0;
  const signIns = onlySignIns(waiting);
  const Glyph = nothingWaits
    ? MessageCircleX
    : signIns
      ? KeyRound
      : MessageCircleQuestion;
  return (
    <button
      type="button"
      data-slot={slot}
      data-part={part}
      hidden={hidden}
      aria-expanded={false}
      title={
        nothingWaits
          ? 'Show the answer'
          : onlyQuestions(waiting)
            ? 'Show the question'
            : signIns
              ? 'Show the sign-ins'
              : 'Show the request'
      }
      onPointerDown={onPointerDown}
      onClick={onOpen}
      className={cn(
        'flex h-[36px] w-full shrink-0 cursor-pointer items-center gap-[8px] rounded-card px-[12px] text-left text-[13px] font-medium focus-outline is-hover:bg-accent [&[hidden]]:hidden',
        nothingWaits ? 'text-destructive' : 'text-attention',
        PHONE_TOUCH_ROW_CLASS,
      )}>
      <Glyph aria-hidden="true" className="size-[14px] shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        {label ?? waitingOnYouLabel(cards, replied)}
      </span>
      {replied === 0 ? null : (
        <UnseenDot title="A chat replied to you" className="-ml-[4px]" />
      )}
      <FoldChevron
        open={false}
        slot="pinned-request-chevron"
        className="size-[14px] text-muted-foreground"
      />
    </button>
  );
}

type DockPart = 'own' | 'others';

/** The cards of other chats, which a chat that relays them holds folded to a line of their own. */
export interface OthersInDock<T extends DockCard> {
  requests: readonly T[];
  /** The ones drawn elsewhere in the chat now: counted in the line, never drawn twice. */
  elsewhere: ReadonlySet<string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** True while a press in the chat's own rows opens one of them. */
  bringing?: React.RefObject<boolean>;
  /** The Manager's own card takes their place, which folds none of them. */
  onYield: () => void;
  shownId: string | undefined;
  onShow: (id: string) => void;
}

const NOWHERE_ELSE: ReadonlySet<string> = new Set();

/**
 * Every card that waits on the user lifted out of the transcript to the
 * composer's edge, one on screen at a time with "1 of 2" and its arrows in the
 * card's own head; the rest stay mounted and `hidden`. The message box stays
 * under them, and a card that arrives takes neither its place nor its focus.
 *
 * Folding and switching hide rather than unmount, so a half-typed answer, its
 * picks and its staged attachments survive both; the message box keeps its own
 * text the same way. The fold is remembered for the newest request, so one that
 * arrives later opens a folded dock, and then it is the one shown. On a phone a
 * pull down on a card that stands at its top folds it too.
 *
 * `others` are the requests of other chats the Manager's chat relays: one line
 * under its own card, or, open, in that card's place while its own cards are the
 * line, so one card is on screen at a time. Its own card that arrives takes the
 * place from them (`useOwnCardFirst`).
 *
 * Under a phone's keyboard what is typed in keeps the room: an answer hides
 * the message box and the rows over the card; a message folds the cards to the
 * line until the keyboard is away, and the fold itself stays as it was.
 */
export function PinnedRequests<T extends DockCard>({
  requests,
  others,
  renderCard,
  askerOf,
  reveal = null,
  onRevealed,
  onLeave,
}: {
  requests: readonly T[];
  others?: OthersInDock<T>;
  renderCard: (request: T) => React.JSX.Element;
  /** Who raised a request (a team member, else the chat's agent), named in the card's step. */
  askerOf: (request: T) => string | null;
  /** A card to bring on screen and focus, asked for from elsewhere in the chat. */
  reveal?: string | null;
  onRevealed?: () => void;
  /** Called with the dock's panel as the whole dock goes, while it still stands in its place. */
  onLeave?: (panel: HTMLElement) => void;
}): React.JSX.Element {
  const elsewhere = others?.elsewhere ?? NOWHERE_ELSE;
  const relayed = others?.requests ?? [];
  const relayedHere = relayed.filter(({ id }) => !elsewhere.has(id));
  const othersOpen = others?.open === true && relayedHere.length > 0;
  const newestId = requests.at(-1)?.id ?? '';
  const [ownFolded, setOwnFolded] = useThreadFlag(
    pinnedRequestsFoldedKey(newestId),
    false,
  );
  const [ownShownId, showOwn] = useDockSelection(requests);
  const wasFolded = useRef(ownFolded);
  const seenNewest = useRef(newestId);
  // A question or approval that arrives over a card asking nothing is shown at
  // once: the turn now waits on it, and the composer says so.
  const newest = requests.at(-1);
  const newestIsRequest =
    newest !== undefined && newest.kind === 'request' && waits(newest);
  const ownShownIsRequest = requests.some(
    (card) => card.id === ownShownId && card.kind === 'request' && waits(card),
  );
  useEffect(() => {
    if (seenNewest.current !== newestId) {
      seenNewest.current = newestId;
      if (wasFolded.current || (newestIsRequest && !ownShownIsRequest)) {
        showOwn(newestId);
      }
    }
    wasFolded.current = ownFolded;
  }, [newestId, ownFolded, showOwn, newestIsRequest, ownShownIsRequest]);

  const part: DockPart = othersOpen || requests.length === 0 ? 'others' : 'own';
  const shownCards = part === 'own' ? requests : relayedHere;
  const folded = part === 'own' ? ownFolded : !othersOpen;
  const shownId = part === 'own' ? ownShownId : others?.shownId;
  const show = (id: string): void =>
    part === 'own' ? showOwn(id) : others?.onShow(id);
  const shownIsRequest = shownCards.some(
    (card) => card.id === shownId && card.kind === 'request' && waits(card),
  );
  const openPart = (next: DockPart): void => {
    enterCard.current =
      document.activeElement?.matches(`button[data-part="${next}"]`) === true;
    if (next === 'own') {
      others?.onYield();
      setOwnFolded(false);
    } else {
      others?.onOpenChange(true);
    }
  };
  const dockRef = useRef<HTMLDivElement>(null);
  const refocus = useRef<DockPart | null>(null);
  /** The line that held the keyboard gave way to its card, which takes it. */
  const enterCard = useRef(false);
  const foldPart = (): void => {
    refocus.current = part;
    if (part === 'own') {
      setOwnFolded(true);
    } else {
      others?.onOpenChange(false);
    }
  };
  const leave = useLatestCallback((panel: HTMLElement) => onLeave?.(panel), []);
  useLayoutEffect(() => {
    const panel = dockRef.current?.querySelector<HTMLElement>(
      '[data-slot="pinned-request-panel"]',
    );
    return () => {
      if (panel !== null && panel !== undefined) {
        leave(panel);
      }
    };
  }, [leave]);
  const revealed =
    reveal !== null &&
    [...requests, ...relayed].some((card) => card.id === reveal)
      ? reveal
      : null;
  const revealPart: DockPart = requests.some((card) => card.id === revealed)
    ? 'own'
    : 'others';
  useEffect(() => {
    if (revealed === null) {
      return;
    }
    if (part !== revealPart || folded) {
      openPart(revealPart);
    } else if (shownId !== revealed) {
      show(revealed);
    } else {
      const card = [
        ...(dockRef.current?.querySelectorAll<HTMLElement>(
          '[data-dock-card]',
        ) ?? []),
      ].find((element) => element.dataset.dockCard === revealed);
      card?.focus();
      onRevealed?.();
    }
  }, [revealed, revealPart, part, folded, shownId, onRevealed]);
  const typing = useDockTyping(dockRef);
  const answering = typing === 'answer';
  const asLine = folded || typing === 'message';
  const lentRoom = useRef(false);
  const cardsRef = useRef<HTMLDivElement>(null);
  const onScreen = asLine ? FOLDED : (shownId ?? FOLDED);
  const replies = useUnseenReplies(relayed, onScreen);
  const unasked = useUnaskedCard(cardsRef, {
    onScreen,
    waiting: [...requests, ...relayed].map(({ id }) => id),
    revealed,
    bringing: others?.bringing,
  });
  useOwnCardFirst(dockRef, {
    own: ownFolded ? [] : requests.map(({ id }) => id),
    others: othersOpen ? relayedHere.map(({ id }) => id) : null,
    shownId,
    onYield: () => others?.onYield(),
  });
  const atTop = useRef(shownId);
  useLayoutEffect(() => {
    if (!asLine && atTop.current !== shownId && cardsRef.current !== null) {
      atTop.current = shownId;
      cardsRef.current.scrollTop = 0;
    }
  }, [asLine, shownId]);
  useDraftRoom(
    dockRef,
    `${asLine}:${shownId}:${requests.length}:${relayed.length}:${part}`,
    answering,
  );
  const keepFocus = useFocusAfterCardLeaves(
    dockRef,
    [...requests, ...relayedHere].map((request) => request.id).join(' '),
    onScreen,
    unasked.asked,
  );
  useLayoutEffect(() => {
    const line = refocus.current;
    const entering = enterCard.current && !asLine;
    refocus.current = null;
    enterCard.current = false;
    // The browser lets go of a field hidden under it only at the next frame.
    if (
      !focusLost() &&
      (document.activeElement?.closest('[hidden]') ?? null) === null
    ) {
      return;
    }
    const leftBehind =
      dockRef.current?.contains(document.activeElement) === true;
    const next =
      line !== null
        ? `button[data-part="${line}"]:not([hidden])`
        : entering || leftBehind
          ? '[data-dock-card]:not([hidden])'
          : null;
    if (next !== null) {
      dockRef.current
        ?.querySelector<HTMLElement>(next)
        ?.focus({ preventScroll: true });
    }
  }, [asLine, part]);
  const keepFieldInView = useKeepFieldInView(answering);
  const phone = useNarrowViewport();
  usePullToFold(dockRef, phone && !asLine && !answering, () =>
    unasked.bring(foldPart),
  );
  const named = part === 'others' && !othersOpen ? relayed : shownCards;
  const waiting = named.filter(waits);
  const names = dockNamesOf(shownCards, askerOf);
  // Two lines of the same words would not tell the Manager's card from the rest.
  const ownLabel =
    relayed.length > 0 && requests.length === 1
      ? dockNamesOf(requests, () => 'Manager')[0]?.title
      : undefined;
  const asideLine =
    typing === 'message' || answering
      ? null
      : part === 'others' && othersOpen && requests.length > 0
        ? 'own'
        : part === 'own' && relayed.length > 0
          ? 'others'
          : null;
  const aside =
    asideLine === null ? null : (
      <div
        data-slot="pinned-request-aside"
        className="shrink-0 rounded-card bg-card shadow-[0_0_0_1px_var(--border)]">
        <DockLine
          cards={asideLine === 'own' ? requests : relayed}
          label={asideLine === 'own' ? ownLabel : undefined}
          replies={replies}
          part={asideLine}
          onOpen={() => unasked.bring(() => openPart(asideLine))}
        />
      </div>
    );
  return (
    <div
      ref={dockRef}
      data-slot="pinned-request"
      // A role that can carry a name, so a screen-reader user typing into the
      // composer learns the turn has stopped on them. Not `aria-live`: the card
      // is full of controls, and announcing it on every keystroke is worse.
      role="region"
      aria-label={
        waiting.length === 0
          ? 'Answer that was not sent'
          : onlyQuestions(waiting)
            ? 'Question waiting on your answer'
            : onlySignIns(waiting)
              ? 'Sign-in waiting on you'
              : 'Request waiting on your answer'
      }
      style={DOCK_COLUMN_GUTTER}
      onFocus={keepFocus.onFocus}
      onBlur={keepFocus.onBlur}
      onPointerDownCapture={unasked.onPointerDownCapture}
      onMouseDownCapture={unasked.onMouseDownCapture}
      onClickCapture={unasked.onClickCapture}
      onKeyDownCapture={unasked.onKeyDownCapture}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          othersOpen &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          !hasEscapeLayer()
        ) {
          event.preventDefault();
          unasked.bring(foldPart);
        }
      }}
      data-request-open={!asLine && shownIsRequest ? '' : undefined}
      className="flex min-h-0 shrink flex-col gap-[8px] has-[+[data-slot=composer-dock][hidden]]:pb-3">
      {asideLine === 'own' ? aside : null}
      <div
        ref={keepFieldInView}
        data-slot="pinned-request-panel"
        data-open={asLine ? undefined : ''}
        data-answering={answering ? '' : undefined}
        className="relative flex min-h-0 flex-col rounded-card bg-card shadow-[0_0_0_1px_var(--border)]">
        <DockLine
          slot="pinned-request-toggle"
          hidden={!asLine}
          cards={
            typing === 'message'
              ? [...requests, ...relayed]
              : part === 'own'
                ? requests
                : relayed
          }
          label={part === 'own' && typing !== 'message' ? ownLabel : undefined}
          replies={replies}
          part={part}
          onPointerDown={() => {
            lentRoom.current = typing === 'message';
          }}
          onOpen={() => {
            unasked.bring(() => openPart(part));
            if (
              lentRoom.current &&
              document.activeElement instanceof HTMLElement
            ) {
              unasked.bringAfterKeyboard();
              document.activeElement.blur();
            }
            lentRoom.current = false;
          }}
        />
        {asLine || answering || shownId === undefined ? null : (
          <div
            data-slot="pinned-request-controls"
            className="absolute top-[6px] right-[6px] z-[3] flex h-[24px] items-center max-sm:right-[2px]">
            {shownCards.length > 1 ? (
              <DockSteps
                names={names}
                replies={replies}
                shownId={shownId}
                onShow={(id) => unasked.bring(() => show(id))}
              />
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-slot="pinned-request-fold"
              className={cn(
                'size-[24px] rounded-md text-muted-foreground max-sm:w-touch',
                PHONE_TOUCH_REACH_UP_CLASS,
                DOCK_CONTROL_REACH_CLASS,
              )}
              aria-label="Fold to one line"
              title="Fold to one line"
              onClick={() => unasked.bring(foldPart)}>
              <FoldChevron open className="size-[14px]" />
            </Button>
          </div>
        )}
        <div
          ref={cardsRef}
          data-slot="pinned-request-cards"
          data-steps={shownCards.length > 1 ? '' : undefined}
          hidden={asLine}
          className={cn(
            TRANSCRIPT_SCROLL_CLASS,
            'min-h-0 rounded-card [--dock-foot:0px]',
            shownCards.length > 1
              ? '[--dock-controls:128px] max-sm:[--dock-controls:170px]'
              : '[--dock-controls:42px] max-sm:[--dock-controls:52px]',
          )}>
          <div data-slot="pinned-request-content">
            <DockAnsweredContext.Provider value={unasked.answered}>
              <CardLayoutProvider value="docked">
                {[...requests, ...relayedHere].map((request) => (
                  <div
                    key={request.id}
                    data-dock-card={request.id}
                    tabIndex={-1}
                    hidden={request.id !== shownId}
                    role="group"
                    aria-label={
                      names.find(({ id }) => id === request.id)?.title
                    }
                    className="rounded-card focus-outline-inset">
                    {request.kind === 'sign-ins' ? (
                      <div
                        className={cn(
                          'flex h-[36px] items-center gap-[8px] px-[12px] text-[13px] font-medium text-attention',
                          DOCKED_HEAD_CLASS,
                        )}>
                        <KeyRound
                          aria-hidden="true"
                          className="size-[14px] shrink-0"
                        />
                        {waitingOnYouLabel([request])}
                      </div>
                    ) : null}
                    {renderCard(request)}
                  </div>
                ))}
              </CardLayoutProvider>
            </DockAnsweredContext.Provider>
          </div>
        </div>
      </div>
      {asideLine === 'others' ? aside : null}
    </div>
  );
}
