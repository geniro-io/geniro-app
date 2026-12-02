import { ChevronDown, MessageCircleQuestion } from 'lucide-react';
import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';

import {
  tabId,
  tabPanelId,
  TabStrip,
  type TabStripTab,
} from '../components/tab-strip';
import { CardLayoutProvider } from '../components/transcript-card';
import { cn } from '../components/ui/utils';
import { useThreadFlag } from './thread-ui-memory';

/** The dock's gutter: the chat column is 720px and centred, and the dock lines up with the composer under it. */
export const DOCK_COLUMN_GUTTER = 'px-[max(12px,calc((100%_-_720px)/2))]';

export const pinnedRequestsFoldedKey = (pinnedId: string): string =>
  `pinned-requests:folded:${pinnedId}`;

interface RequestQuestion {
  header?: unknown;
  question?: unknown;
}

function questionsOf(item: { payload?: unknown }): RequestQuestion[] {
  const questions = (item.payload as { questions?: unknown } | null)?.questions;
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

/** The transcript's note for a request still open: which kind it waits on, and whether its card is pinned. */
export function waitingNoteOf(
  request: { payload?: unknown },
  pinned: boolean,
): string {
  const question = isQuestionRequest(request);
  const glyph = question ? '❓' : '🛡';
  const asks = question ? 'your answer' : 'your approval';
  return pinned
    ? `${glyph} waiting on ${asks} — the card is pinned below`
    : `${glyph} waiting on ${asks} — its card opens below once it has a place`;
}

export function waitingOnYouLabel(
  questions: number,
  approvals: number,
): string {
  const count = questions + approvals;
  const noun =
    approvals === 0 ? 'question' : questions === 0 ? 'approval' : 'request';
  return `Waiting on you · ${count} ${noun}${count === 1 ? '' : 's'}`;
}

const TAB_LINE_LENGTH = 40;

function shortLine(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > TAB_LINE_LENGTH
    ? `${line.slice(0, TAB_LINE_LENGTH - 1)}…`
    : line;
}

function toolNameOf(item: { payload?: unknown }): string {
  const name = (item.payload as { toolName?: unknown } | null)?.toolName;
  return typeof name === 'string' && name !== '' ? name : 'Approval';
}

/**
 * One tab per docked request, oldest first: a question names its questions by
 * their headers, an approval its tool. Who asks leads the label only when the
 * docked requests come from more than one asker.
 */
export function dockTabsOf<T extends { id: string; payload?: unknown }>(
  requests: readonly T[],
  askerOf: (request: T) => string | null,
): TabStripTab<string>[] {
  const askers = new Set(requests.map(askerOf));
  return requests.map((request) => {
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
    return {
      id: request.id,
      label: askers.size > 1 && asker !== null ? `${asker}: ${what}` : what,
      title: [
        asker ?? 'Agent',
        questions.length === 0
          ? `asks to run ${toolNameOf(request)}`
          : `asks: ${typeof first === 'string' ? first : what}`,
      ].join(' '),
    };
  });
}

/**
 * Which docked request is on screen. The first one shown is the newest; after
 * that the choice stays where the user put it, so a request that arrives later
 * only adds a tab. When the shown one leaves (answered or expired), the one
 * that took its place in the list is shown, else the last.
 */
export function useDockSelection(
  requests: readonly { id: string }[],
): [string | undefined, (id: string) => void] {
  const [chosen, setChosen] = useState<string | null>(null);
  const lastIndex = useRef<number | null>(null);
  let index = chosen === null ? -1 : requests.findIndex((r) => r.id === chosen);
  if (index === -1) {
    index =
      lastIndex.current === null
        ? requests.length - 1
        : Math.min(lastIndex.current, requests.length - 1);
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

/**
 * Every open request lifted out of the transcript, above the composer, under
 * one header row that folds them all to a line. With several, a row of tabs
 * picks which card is on screen; the rest stay mounted and `hidden`. Open,
 * the header and the card stand on one tonal panel darker than the chat, so
 * the block reads as its own surface; folded, the line stands on the chat.
 *
 * Folding and switching hide rather than unmount, so a half-typed answer, its
 * picks and its staged attachments survive both. The header row is the dock's
 * only fold: a docked card draws no fold of its own (`CardLayout` 'docked').
 * The fold is remembered for the newest request, so one that arrives later
 * opens a folded dock, and then it is the one shown.
 */
export function PinnedRequests<T extends { id: string; payload?: unknown }>({
  requests,
  renderCard,
  askerOf,
}: {
  requests: readonly T[];
  renderCard: (request: T) => React.JSX.Element;
  /** Who raised a request (a team member, else the chat's agent), named on its tab. */
  askerOf: (request: T) => string | null;
}): React.JSX.Element {
  const questions = requests.reduce(
    (total, request) => total + questionsOf(request).length,
    0,
  );
  const approvals = requests.filter((r) => !isQuestionRequest(r)).length;
  const newestId = requests.at(-1)?.id ?? '';
  const [folded, setFolded] = useThreadFlag(
    pinnedRequestsFoldedKey(newestId),
    false,
  );
  const [shownId, show] = useDockSelection(requests);
  const wasFolded = useRef(folded);
  const seenNewest = useRef(newestId);
  useEffect(() => {
    if (seenNewest.current !== newestId) {
      seenNewest.current = newestId;
      if (wasFolded.current) {
        show(newestId);
      }
    }
    wasFolded.current = folded;
  }, [newestId, folded, show]);
  const idPrefix = useId();
  const tabbed = requests.length > 1;
  const action = folded
    ? approvals === 0
      ? 'Show the question'
      : 'Show the request'
    : 'Fold to one line';
  return (
    <div
      data-slot="pinned-request"
      // A role that can carry a name, so a screen-reader user typing into the
      // composer learns the turn has stopped on them. Not `aria-live`: the card
      // is full of controls, and announcing it on every keystroke is worse.
      role="region"
      aria-label={
        approvals === 0
          ? 'Question waiting on your answer'
          : 'Request waiting on your answer'
      }
      // Half of the chat column at most, so the conversation always keeps the
      // other half however short the column is.
      className={`flex max-h-[50%] min-h-0 shrink flex-col ${DOCK_COLUMN_GUTTER}`}>
      <div
        data-slot="pinned-request-panel"
        data-open={folded ? undefined : ''}
        className={cn(
          'flex min-h-0 flex-col rounded-card',
          !folded && 'bg-sidebar px-[6px] pt-[2px]',
        )}>
        <button
          type="button"
          data-slot="pinned-request-toggle"
          aria-expanded={!folded}
          title={action}
          onClick={() => setFolded((value) => !value)}
          className={cn(
            'flex h-[32px] w-full shrink-0 items-center gap-[6px] px-[12px] text-left text-[12.5px] font-medium text-attention is-hover:bg-accent',
            !folded && 'rounded-lg',
          )}>
          <MessageCircleQuestion
            aria-hidden="true"
            className="size-[14px] shrink-0"
          />
          <span className="min-w-0 flex-1 truncate">
            {waitingOnYouLabel(questions, approvals)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-[14px] shrink-0 text-muted-foreground transition-transform',
              !folded && 'rotate-180',
            )}
          />
        </button>
        {tabbed && !folded && shownId !== undefined ? (
          <TabStrip
            tabs={dockTabsOf(requests, askerOf)}
            value={shownId}
            onSelect={show}
            label="Waiting requests"
            idPrefix={idPrefix}
            className="mb-[6px] shrink-0 border-b-0 px-[6px] pb-0"
          />
        ) : null}
        <div
          data-slot="pinned-request-cards"
          hidden={folded}
          className="min-h-0 overflow-y-auto pb-[10px]">
          <CardLayoutProvider value="docked">
            {requests.map((request) => (
              <div
                key={request.id}
                hidden={request.id !== shownId}
                role={tabbed ? 'tabpanel' : undefined}
                id={tabbed ? tabPanelId(idPrefix, request.id) : undefined}
                aria-labelledby={
                  tabbed ? tabId(idPrefix, request.id) : undefined
                }
                className="rounded-card shadow-[0_0_0_1px_var(--border)]">
                {renderCard(request)}
              </div>
            ))}
          </CardLayoutProvider>
        </div>
      </div>
    </div>
  );
}
