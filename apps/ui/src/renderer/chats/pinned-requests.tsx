import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  MessageCircleQuestion,
  MessageCircleX,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { focusRaisesKeyboard } from '../components/hardware-keyboard';
import {
  CardLayoutProvider,
  DOCKED_HEAD_CLASS,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { FOCUSABLE_SELECTOR } from '../components/ui/focus-trap';
import { FoldChevron } from '../components/ui/fold-chevron';
import { focusOnNothing } from '../components/ui/return-focus';
import {
  PHONE_TOUCH_REACH_TALL_CLASS,
  PHONE_TOUCH_ROW_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { DOCK_COLUMN_GUTTER } from './chat-column';
import { DockMessageContext } from './dock-message';
import {
  GOAL_CHANGE_CARD,
  GOAL_CHECK_CARD,
  PROPOSE_SCHEDULE,
} from './geniro-tool';
import { scheduleAskWords } from './schedule-proposal-payload';
import { threadQuestionRelayOfRow } from './thread-question-card';
import { useThreadFlag } from './thread-ui-memory';
import { TRANSCRIPT_SCROLL_CLASS } from './transcript-row';
import { useDockTyping } from './use-dock-typing';
import { useDraftRoom } from './use-draft-room';
import { useKeepFieldInView } from './use-keep-field-in-view';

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

/** What waits on the user, then the answers that were not sent, which wait on nothing. */
export function waitingOnYouLabel(cards: readonly DockCard[]): string {
  const waiting = cards.filter(waits);
  const notSent = cards.length - waiting.length;
  if (waiting.length === 0) {
    return `Not sent · ${notSent} ${notSent === 1 ? 'answer' : 'answers'}`;
  }
  const label = waitingLabel(waiting);
  return notSent === 0 ? label : `${label} · ${notSent} not sent`;
}

/** Counts the questions when every waiting card asks some, the sign-ins when only sign-ins wait, else the cards. */
function waitingLabel(cards: readonly DockCard[]): string {
  if (onlySignIns(cards)) {
    const count = cards.reduce((total, card) => total + (card.count ?? 0), 0);
    return `Sign-in needed · ${count}`;
  }
  const questions = onlyQuestions(cards);
  const count = questions
    ? cards.reduce((total, card) => total + questionsOf(card).length, 0)
    : cards.length;
  const noun = questions ? 'question' : 'request';
  return `Waiting on you · ${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Whether the page has lost focus: it sits on the body or nowhere. */
function focusLost(): boolean {
  return focusOnNothing(document.activeElement);
}

/**
 * Where focus goes once the docked card that held it has gone: the dock's
 * card now shown, else the chat's composer. On a touch screen with no
 * hardware keyboard the composer is left alone, since focusing it raises the
 * keyboard nobody asked for.
 */
function focusAfterCardLeft(
  dock: HTMLElement | null,
  around: HTMLElement | null,
): void {
  const shownCard = dock?.querySelector<HTMLElement>(
    '[data-dock-card]:not([hidden])',
  );
  const next = shownCard?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  if (next !== null && next !== undefined) {
    next.focus({ preventScroll: true });
    return;
  }
  for (let node = around; node !== null; node = node.parentElement) {
    const field = node.querySelector<HTMLElement>(
      '[data-slot="composer-field"]',
    );
    if (field !== null) {
      if (!focusRaisesKeyboard(field)) {
        field.focus({ preventScroll: true });
      }
      return;
    }
  }
}

/**
 * Keeps the keyboard's place when an answered card leaves the dock, or the
 * dock goes with its last card: focus it held would otherwise fall to the
 * page, and the next Tab would start from the window's top.
 */
function useFocusAfterCardLeaves(
  dockRef: React.RefObject<HTMLDivElement | null>,
  cards: string,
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
          focusAfterCardLeft(null, around);
        }
      });
    };
  }, [dockRef]);
  useLayoutEffect(() => {
    if (held.current && focusLost()) {
      focusAfterCardLeft(dockRef.current, aroundRef.current);
    }
  }, [cards, dockRef]);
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
        held.current = !target.isConnected;
      });
    },
  };
}

const TAB_LINE_LENGTH = 40;

function shortLine(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > TAB_LINE_LENGTH
    ? `${line.slice(0, TAB_LINE_LENGTH - 1)}…`
    : line;
}

const GOAL_CARD_WORDS: Readonly<Record<string, { tab: string; asks: string }>> =
  {
    [GOAL_CHECK_CARD]: { tab: 'Goal check', asks: 'asks to check a goal' },
    [GOAL_CHANGE_CARD]: { tab: 'Goal change', asks: 'asks to change a goal' },
  };

function askedToolOf(item: { payload?: unknown }): string | null {
  const name = (askedOf(item) as { toolName?: unknown } | null)?.toolName;
  return typeof name === 'string' && name !== '' ? name : null;
}

function toolNameOf(item: { payload?: unknown }): string {
  const name = askedToolOf(item);
  if (name === PROPOSE_SCHEDULE) {
    return 'Schedule';
  }
  return name === null ? 'Approval' : (GOAL_CARD_WORDS[name]?.tab ?? name);
}

/** What a card asking no question is after. */
function toolAsksOf(item: { payload?: unknown }): string {
  const name = askedToolOf(item);
  if (name === PROPOSE_SCHEDULE) {
    const { input } = askedOf(item) as { input?: unknown };
    return `asks to ${scheduleAskWords(input)}`;
  }
  return (
    (name === null ? undefined : GOAL_CARD_WORDS[name]?.asks) ??
    `asks to run ${toolNameOf(item)}`
  );
}

const CARD_TAB_NAME = {
  recommendations: 'Recommendations',
  lessons: 'Lessons',
  'sign-ins': 'Sign-ins',
} as const;

/**
 * Each docked card in words, oldest first, for the arrows that step to it: a
 * question names its questions by their headers, an approval its tool, a
 * recommendations or lessons card what it holds and how many wait. Who asks
 * leads a request's label only when the requests come from more than one asker.
 */
export function dockNamesOf<T extends DockCard>(
  cards: readonly T[],
  askerOf: (request: T) => string | null,
): { id: string; label: string; title: string }[] {
  const askers = new Set(
    cards.filter((card) => card.kind === 'request').map(askerOf),
  );
  return cards.map((request) => {
    if (request.kind !== 'request') {
      const name = CARD_TAB_NAME[request.kind];
      return {
        id: request.id,
        label: `${name} · ${request.count ?? 0}`,
        title: `${name} waiting on you`,
      };
    }
    const questions = questionsOf(request);
    const asker = askerOf(request);
    const what =
      questions.length === 0
        ? toolNameOf(request)
        : questions
            .map((entry, index) =>
              typeof entry.header === 'string' && entry.header.trim() !== ''
                ? entry.header.trim()
                : typeof entry.question === 'string'
                  ? shortLine(entry.question)
                  : `Question ${index + 1}`,
            )
            .join(' · ');
    const first = questions[0]?.question;
    const asked = typeof first === 'string' ? first : what;
    const label =
      askers.size > 1 && asker !== null ? `${asker}: ${what}` : what;
    if (!waits(request)) {
      return {
        id: request.id,
        label: `Not sent · ${label}`,
        title: `Your answer was not sent. ${asker ?? 'Agent'} asked: ${asked}`,
      };
    }
    return {
      id: request.id,
      label,
      title: [
        asker ?? 'Agent',
        questions.length === 0 ? toolAsksOf(request) : `asks: ${asked}`,
      ].join(' '),
    };
  });
}

/**
 * Which docked request is on screen. The first one shown is the newest; after
 * that the choice stays where the user put it, so a request that arrives later
 * only adds a tab. When the shown one leaves (answered or expired), the one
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
    lastIndex.current = index;
    if (shownId !== undefined && shownId !== chosen) {
      setChosen(shownId);
    }
  }, [index, shownId, chosen]);
  return [shownId, setChosen];
}

/** Where the dock's column keeps the message box. */
function composerFieldOf(dock: HTMLElement | null): HTMLTextAreaElement | null {
  return (
    dock?.parentElement?.querySelector<HTMLTextAreaElement>(
      '[data-slot="composer-field"]',
    ) ?? null
  );
}

/** Which of several cards is on screen, with a step to each side. */
function DockSteps({
  names,
  shownId,
  onShow,
}: {
  names: readonly { id: string; title: string }[];
  shownId: string;
  onShow: (id: string) => void;
}): React.JSX.Element {
  const at = names.findIndex(({ id }) => id === shownId);
  const step = (
    to: { id: string; title: string } | undefined,
    label: string,
    glyph: 'back' | 'on',
  ): React.JSX.Element => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        'size-[24px] rounded-md text-muted-foreground max-sm:w-[36px]',
        PHONE_TOUCH_REACH_TALL_CLASS,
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
    </Button>
  );
  return (
    <>
      {step(names[at - 1], 'Previous request', 'back')}
      <span
        data-slot="pinned-request-position"
        aria-live="polite"
        className="text-[12px] whitespace-nowrap text-muted-foreground tabular-nums max-sm:text-[13px]">
        {at + 1} of {names.length}
      </span>
      {step(names[at + 1], 'Next request', 'on')}
    </>
  );
}

/**
 * Every card that waits on the user lifted out of the transcript to the
 * composer's edge, one on screen at a time with "1 of 2" and its arrows in the
 * card's own head; the rest stay mounted and `hidden`. A request that waits
 * takes the message box's place: the box comes back through "Write a message
 * instead", which folds the cards to a line that opens them again.
 *
 * Folding and switching hide rather than unmount, so a half-typed answer, its
 * picks and its staged attachments survive both; the message box keeps its own
 * text the same way. The fold is remembered for the newest request, so one that
 * arrives later opens a folded dock, and then it is the one shown — unless the
 * user is writing a message, which it never takes from under them.
 *
 * Under a phone's keyboard what is typed in keeps the room: an answer hides
 * the message box and the rows over the card; a message folds the cards to the
 * line until the keyboard is away, and the fold itself stays as it was.
 */
export function PinnedRequests<T extends DockCard>({
  requests,
  renderCard,
  askerOf,
  reveal = null,
  onRevealed,
}: {
  requests: readonly T[];
  renderCard: (request: T) => React.JSX.Element;
  /** Who raised a request (a team member, else the chat's agent), named in the card's step. */
  askerOf: (request: T) => string | null;
  /** A card to bring on screen and focus, asked for from elsewhere in the chat. */
  reveal?: string | null;
  onRevealed?: () => void;
}): React.JSX.Element {
  const waiting = requests.filter(waits);
  const nothingWaits = waiting.length === 0;
  const questions = onlyQuestions(waiting);
  const signIns = onlySignIns(waiting);
  const newestId = requests.at(-1)?.id ?? '';
  const [folded, setFolded] = useThreadFlag(
    pinnedRequestsFoldedKey(newestId),
    false,
  );
  const [shownId, show] = useDockSelection(requests);
  const wasFolded = useRef(folded);
  const seenNewest = useRef(newestId);
  // A question or approval that arrives over a card asking nothing is shown at
  // once: the turn now waits on it, and the composer says so.
  const newest = requests.at(-1);
  const newestIsRequest =
    newest !== undefined && newest.kind === 'request' && waits(newest);
  const shownIsRequest = requests.some(
    (card) => card.id === shownId && card.kind === 'request' && waits(card),
  );
  useEffect(() => {
    if (seenNewest.current !== newestId) {
      seenNewest.current = newestId;
      if (wasFolded.current || (newestIsRequest && !shownIsRequest)) {
        show(newestId);
      }
    }
    wasFolded.current = folded;
  }, [newestId, folded, show, newestIsRequest, shownIsRequest]);
  const dockRef = useRef<HTMLDivElement>(null);
  const revealed =
    reveal !== null && requests.some((card) => card.id === reveal)
      ? reveal
      : null;
  useEffect(() => {
    if (revealed === null) {
      return;
    }
    if (folded) {
      setFolded(false);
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
  }, [revealed, folded, shownId, show, setFolded, onRevealed]);
  const typing = useDockTyping(dockRef);
  const answering = typing === 'answer';
  const asLine = folded || typing === 'message';
  const lentRoom = useRef(false);
  useDraftRoom(dockRef, `${asLine}:${shownId}:${requests.length}`, answering);
  const keepFocus = useFocusAfterCardLeaves(
    dockRef,
    requests.map((request) => request.id).join(' '),
  );
  const keepFieldInView = useKeepFieldInView(answering);
  const takesField = !asLine && shownIsRequest;
  const arrived = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (arrived.current === newestId) {
      return;
    }
    arrived.current = newestId;
    const field = composerFieldOf(dockRef.current);
    if (
      !newestIsRequest ||
      field === null ||
      document.activeElement !== field
    ) {
      return;
    }
    if (field.value.trim() !== '') {
      setFolded(true);
    } else {
      dockRef.current
        ?.querySelector<HTMLElement>('[data-dock-card]:not([hidden])')
        ?.focus({ preventScroll: true });
    }
  }, [newestId, newestIsRequest, setFolded]);
  const toField = useRef(false);
  useLayoutEffect(() => {
    if (folded && toField.current) {
      toField.current = false;
      composerFieldOf(dockRef.current)?.focus({ preventScroll: true });
    }
  }, [folded]);
  const writeMessage = useLatestCallback((): void => {
    toField.current = true;
    setFolded(true);
  }, [setFolded]);
  const action = nothingWaits
    ? 'Show the answer'
    : questions
      ? 'Show the question'
      : signIns
        ? 'Show the sign-ins'
        : 'Show the request';
  const names = dockNamesOf(requests, askerOf);
  const Glyph = nothingWaits
    ? MessageCircleX
    : signIns
      ? KeyRound
      : MessageCircleQuestion;
  return (
    <div
      ref={dockRef}
      data-slot="pinned-request"
      // A role that can carry a name, so a screen-reader user typing into the
      // composer learns the turn has stopped on them. Not `aria-live`: the card
      // is full of controls, and announcing it on every keystroke is worse.
      role="region"
      aria-label={
        nothingWaits
          ? 'Answer that was not sent'
          : questions
            ? 'Question waiting on your answer'
            : signIns
              ? 'Sign-in waiting on you'
              : 'Request waiting on your answer'
      }
      style={DOCK_COLUMN_GUTTER}
      onFocus={keepFocus.onFocus}
      onBlur={keepFocus.onBlur}
      data-takes-field={takesField ? '' : undefined}
      className={cn(
        'flex min-h-0 shrink flex-col has-[+[data-slot=composer-dock][hidden]]:pb-3',
        takesField && 'pb-3',
      )}>
      <div
        ref={keepFieldInView}
        data-slot="pinned-request-panel"
        data-open={asLine ? undefined : ''}
        data-answering={answering ? '' : undefined}
        className="relative flex min-h-0 flex-col rounded-card bg-card shadow-[0_0_0_1px_var(--border)]">
        <button
          type="button"
          data-slot="pinned-request-toggle"
          hidden={!asLine}
          aria-expanded={false}
          title={action}
          onPointerDown={() => {
            lentRoom.current = typing === 'message';
          }}
          onClick={() => {
            setFolded(false);
            if (
              lentRoom.current &&
              document.activeElement instanceof HTMLElement
            ) {
              document.activeElement.blur();
            }
            lentRoom.current = false;
          }}
          className={cn(
            'flex h-[36px] w-full shrink-0 cursor-pointer items-center gap-[8px] rounded-card px-[12px] text-left text-[13px] font-medium focus-outline is-hover:bg-accent [&[hidden]]:hidden',
            nothingWaits ? 'text-destructive' : 'text-attention',
            PHONE_TOUCH_ROW_CLASS,
          )}>
          <Glyph aria-hidden="true" className="size-[14px] shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {waitingOnYouLabel(requests)}
          </span>
          <FoldChevron
            open={false}
            slot="pinned-request-chevron"
            className="size-[14px] text-muted-foreground"
          />
        </button>
        {asLine || answering || shownId === undefined ? null : (
          <div
            data-slot="pinned-request-controls"
            className="absolute top-0 right-[6px] z-[3] flex h-[36px] items-center">
            {requests.length > 1 ? (
              <DockSteps names={names} shownId={shownId} onShow={show} />
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-slot="pinned-request-fold"
              className={cn(
                'size-[24px] rounded-md text-muted-foreground max-sm:w-[36px]',
                PHONE_TOUCH_REACH_TALL_CLASS,
              )}
              aria-label="Fold to one line"
              title="Fold to one line"
              onClick={() => setFolded(true)}>
              <FoldChevron open className="size-[14px]" />
            </Button>
          </div>
        )}
        <div
          data-slot="pinned-request-cards"
          hidden={asLine}
          className={cn(
            TRANSCRIPT_SCROLL_CLASS,
            'min-h-0 rounded-card [--dock-foot:0px]',
            requests.length > 1
              ? '[--dock-controls:128px] max-sm:[--dock-controls:166px]'
              : '[--dock-controls:42px] max-sm:[--dock-controls:52px]',
          )}>
          <div data-slot="pinned-request-content">
            <CardLayoutProvider value="docked">
              <DockMessageContext.Provider
                value={shownIsRequest ? writeMessage : null}>
                {requests.map((request) => (
                  <div
                    key={request.id}
                    data-dock-card={request.id}
                    tabIndex={-1}
                    hidden={request.id !== shownId}
                    role="group"
                    aria-label={
                      names.find(({ id }) => id === request.id)?.title
                    }
                    className="rounded-card focus-outline">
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
              </DockMessageContext.Provider>
            </CardLayoutProvider>
          </div>
        </div>
      </div>
    </div>
  );
}
