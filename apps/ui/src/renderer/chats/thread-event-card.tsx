import { Mail, Reply } from 'lucide-react';
import { Fragment, memo, useContext } from 'react';

import { boardAttentionOf } from '../command-center/board-attention';
import { THREAD_STATUS_TEXT } from '../command-center/card-view';
import {
  type ManagerChat,
  ManagerChatList,
} from '../command-center/manager-chat-list';
import {
  ArchivedThreadBadge,
  archiveThreadAction,
  ArchiveThreadIcon,
  unarchiveThreadAction,
  useThreadArchive,
  useThreadUnarchive,
} from '../components/thread-archive';
import {
  dismissCardAction,
  ThreadCardActions,
  type ThreadCardSecondaryAction,
} from '../components/thread-card-actions';
import {
  bareThreadIdentity,
  ThreadFoot,
  type ThreadIdentity,
} from '../components/thread-head';
import type { ThreadPullRequest } from '../components/thread-labels';
import { EventRow } from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import {
  AgentEventCard,
  AgentEventStack,
  type ThreadEventKind,
} from './agent-event-card';
import { plainPreview } from './brief-text';
import { ChatLink } from './browser/chat-link';
import { ClaimedFinishesContext, isClaimed } from './claimed-finishes';
import { ThreadPermissionRow } from './permission-rows';
import { formatClockTime, formatRelativeTime } from './relative-time';
import {
  drawsDoneCard,
  isDoneDismissed,
  isNewestDone,
  ThreadArchivedContext,
  type ThreadBoard,
  ThreadBoardContext,
  ThreadDoneDismissalsContext,
  ThreadDoneFatesContext,
  type ThreadDoneNewest,
  ThreadDoneNewestContext,
  ThreadFinishKeysContext,
  ThreadReportsContext,
} from './thread-done-context';
import { ThreadDonePages } from './thread-done-pages';
import {
  sentOutcomeWords,
  type ThreadDone,
  type ThreadMessageRow,
} from './thread-message-payload';
import { useThreadReplyParts } from './thread-reply';
import { rowFateOf, rowFateWords } from './thread-row-fate';
import {
  ThreadOpenContext,
  useGoToThread,
  useThreadIdentity,
} from './thread-title';
import { useThreadFlag } from './thread-ui-memory';

export type { ThreadEventKind } from './agent-event-card';

export interface ThreadEventCardProps {
  kind: ThreadEventKind;
  /** The other thread. */
  runId: string;
  /** Its title as the row recorded it, drawn where the view does not know the thread. */
  title: string;
  text?: string | null;
  /** The member of a team thread who sent the message. */
  member?: string | null;
  /** The message of this thread the received one answers. */
  inReplyTo?: string | null;
  /** What became of a sent message, in words. */
  outcome?: string | null;
  /** The manager's short name for the thread (`t22`). */
  handle?: string | null;
  /** Its pull request: a bare number, or the pull request itself when known, whose URL tells a merge request (`!N`) apart. */
  pullRequest?: number | ThreadPullRequest | null;
  /** When the row was written, which the foot of a Done card or an answer dates it by. */
  at?: string | null;
  /** The row's seq, by which a Done card is dismissed. */
  seq?: number | null;
  /** Where the text's Show more is remembered within the thread. */
  memoryKey?: string;
}

function identityOf(
  known: ThreadIdentity | null,
  title: string,
  pullRequest: number | ThreadPullRequest | null,
): ThreadIdentity {
  const identity = known ?? bareThreadIdentity(title);
  if (identity.pullRequest !== null || pullRequest === null) {
    return identity;
  }
  return {
    ...identity,
    pullRequest:
      typeof pullRequest === 'number'
        ? { number: pullRequest, state: null, url: null }
        : pullRequest,
  };
}

function linkPullRequest(url: string, label: React.ReactNode): React.ReactNode {
  return (
    <ChatLink
      href={url}
      data-slot="thread-event-pull-request-link"
      className="inline-flex shrink-0 rounded-sm outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring">
      {label}
    </ChatLink>
  );
}

/**
 * What a Done card reads while the board says its thread is no longer
 * finished — back at work, waiting on the user, or failed — and null while it
 * is done, idle or in review, or the board does not know it.
 */
function reopenedKindOf(known: ThreadIdentity | null): ThreadEventKind | null {
  const status = known?.status ?? null;
  switch (status?.attention) {
    case 'working':
      return 'resumed';
    case 'question':
      return 'resumed-waiting';
    case 'blocked':
      return status.text === THREAD_STATUS_TEXT.failed
        ? 'resumed-failed'
        : 'resumed-waiting';
    default:
      return null;
  }
}

/**
 * One event between this thread and another — a message sent or received, a
 * turn a message started, a thread that finished — headed by that thread the
 * way the command center's graph shows it: its face, title, pull request and
 * labels where the view knows it, its recorded title alone where it does not.
 */
export const ThreadEventCard = memo(function ThreadEventCard({
  kind,
  runId,
  title,
  text = null,
  member = null,
  inReplyTo = null,
  outcome = null,
  handle = null,
  pullRequest = null,
  at = null,
  seq = null,
  memoryKey,
}: ThreadEventCardProps): React.JSX.Element {
  const known = useThreadIdentity(runId);
  const open = useContext(ThreadOpenContext);
  const goTo = useGoToThread(runId);
  const replyParts = useThreadReplyParts({
    runId,
    title: (known ?? bareThreadIdentity(title)).title,
    slot: 'thread-event',
  });
  const archive = useThreadArchive(runId);
  const unarchive = useThreadUnarchive(runId);
  const archivedRun = useContext(ThreadArchivedContext)?.get(runId) ?? null;
  const archived = kind === 'done' && archivedRun !== null;
  const reports = useContext(ThreadReportsContext);
  const dismissals = useContext(ThreadDoneDismissalsContext);
  const finishKey = useContext(ThreadFinishKeysContext)?.get(runId) ?? null;
  const heading = identityOf(known, title, pullRequest);
  const reopened = kind === 'done' ? reopenedKindOf(known) : null;
  const resumed = reopened !== null;
  const finished = kind === 'done' && !resumed;
  const answerable = kind === 'done' || kind === 'replied';
  const identity = finished ? { ...heading, status: null } : heading;
  const reply = inReplyTo === null ? '' : plainPreview(inReplyTo);
  if (archived) {
    const name = known?.title ?? archivedRun.title ?? identity.title;
    return (
      <div data-slot="thread-event-archived" className="opacity-70">
        <AgentEventCard
          kind="done"
          slot="thread-event"
          line={
            <p className="flex min-w-0 items-center gap-1.5 text-xs leading-5">
              <span className="min-w-0 truncate font-medium text-foreground">
                {name}
              </span>
              <ArchivedThreadBadge />
            </p>
          }
          actions={
            goTo !== null || unarchive !== null ? (
              <ThreadCardActions
                slot="thread-event"
                title={name}
                onGoTo={goTo}
                secondary={
                  unarchive === null
                    ? []
                    : [unarchiveThreadAction(name, unarchive)]
                }
              />
            ) : undefined
          }
          data={{ 'data-run': runId }}
        />
      </div>
    );
  }
  const secondary: ThreadCardSecondaryAction[] = [];
  if (!resumed) {
    if (
      kind === 'done' &&
      dismissals !== null &&
      (seq !== null || finishKey !== null)
    ) {
      secondary.push(
        dismissCardAction(identity.title, () => dismissals.dismiss(runId, seq)),
      );
    }
    if (archive !== null) {
      secondary.push(archiveThreadAction(identity.title, archive));
    }
  }
  const archiveIcon =
    archive === null || answerable ? null : (
      <ArchiveThreadIcon title={identity.title} onArchive={archive} />
    );
  const footActions = (
    <ThreadCardActions
      slot="thread-event"
      title={identity.title}
      lead={replyParts.button}
      onGoTo={goTo}
      secondary={secondary}
    />
  );
  const shownText = finished ? (reports?.get(runId) ?? text) : text;
  return (
    <AgentEventCard
      kind={reopened ?? kind}
      slot="thread-event"
      identity={identity}
      handle={handle}
      member={member}
      onOpen={open === null ? undefined : () => open(runId)}
      fullHead={answerable}
      linkPullRequest={linkPullRequest}
      headAside={archiveIcon ?? undefined}
      lead={
        reply === '' ? null : (
          <p
            data-slot="thread-event-reply-to"
            title={reply}
            className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Reply aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="shrink-0">In reply to your message</span>
            <span className="min-w-0 truncate italic">{reply}</span>
          </p>
        )
      }
      text={shownText}
      memoryKey={memoryKey}
      body={
        answerable ? (
          <>
            {finished ? (
              <ThreadDonePages runId={runId} finishedAt={at} />
            ) : null}
            {replyParts.box}
          </>
        ) : undefined
      }
      foot={
        !answerable ? undefined : (
          <ThreadFoot slot="thread-event" at={at}>
            {footActions}
          </ThreadFoot>
        )
      }
      outcome={outcome === null ? null : { text: outcome }}
      data={{
        'data-run': runId,
        'data-color': identity.projectColor ?? undefined,
      }}
    />
  );
});

/**
 * A message another thread sent, as one quiet line: the thread's name in ink,
 * what it said, the time. The whole text and what it answers ride the tooltip,
 * and a press on the name opens that thread.
 */
function ThreadMessageLine({
  runId,
  title,
  member,
  inReplyTo,
  text,
  at,
}: {
  runId: string;
  title: string;
  member: string | null;
  inReplyTo: string | null;
  text: string;
  at: string | null;
}): React.JSX.Element {
  const known = useThreadIdentity(runId);
  const open = useContext(ThreadOpenContext);
  const name = known?.title ?? title;
  const preview = plainPreview(text);
  const reply = inReplyTo === null ? '' : plainPreview(inReplyTo);
  const time = at === null ? '' : formatClockTime(at);
  const from = `From “${name}”`;
  return (
    <EventRow
      data-slot="thread-event-line"
      data-run={runId}
      icon={<Mail aria-hidden="true" />}
      title={[reply === '' ? null : `In reply to your message: ${reply}`, text]
        .filter((part) => part !== null)
        .join('\n\n')}
      time={time === '' ? null : <time>{time}</time>}>
      {open === null ? (
        <b>{from}</b>
      ) : (
        <button
          type="button"
          data-slot="thread-event-open"
          aria-label={`Open ${name}`}
          onClick={() => open(runId)}
          className="rounded-sm text-[12.5px] font-medium text-foreground transition-colors duration-fast hover:text-muted-foreground focus-outline max-sm:min-h-touch max-sm:text-[13px]">
          {from}
        </button>
      )}
      {member === null ? null : <> · {member}</>}
      {preview === '' ? null : <> — {preview}</>}
    </EventRow>
  );
}

/** A thread's name now: the board's, else the archive's, else the one the row recorded. */
function useThreadName(runId: string, recorded: string): string {
  const known = useThreadIdentity(runId);
  const archived = useContext(ThreadArchivedContext)?.get(runId) ?? null;
  return known?.title ?? archived?.title ?? recorded;
}

/**
 * A thread's earlier Done card once a newer one stands below it: one line —
 * the thread and that it finished earlier — that opens onto what it reported
 * then.
 */
function EarlierFinishCard({
  runId,
  title,
  summary,
  at,
  seq,
  label = 'Finished earlier',
  detail = null,
  hint = 'finished earlier; a newer finish is below',
}: {
  runId: string;
  title: string;
  summary: string | null;
  at: string | null;
  seq: number;
  /** What became of this finish, in a few words. */
  label?: string;
  /** What follows the label, cut before the label or the title is. */
  detail?: string | null;
  /** The rest of the line's tooltip, after the thread's name. */
  hint?: string;
}): React.JSX.Element {
  const name = useThreadName(runId, title);
  const [open, setOpen] = useThreadFlag(
    `thread-done-earlier:${runId}:${seq}`,
    false,
  );
  return (
    <AgentEventCard
      kind="done"
      slot="thread-event-earlier"
      line={
        <button
          type="button"
          data-slot="thread-event-earlier-line"
          aria-expanded={open}
          title={`${name} ${hint}`}
          onClick={() => setOpen((current) => !current)}
          className="-mx-1 flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1 text-left text-xs leading-5 transition-colors duration-fast hover:bg-muted/60 focus-outline max-sm:min-h-11">
          <FoldChevron open={open} className="size-3.5 text-muted-foreground" />
          <span
            data-slot="thread-event-earlier-title"
            className="min-w-0 truncate font-medium text-foreground">
            {name}
          </span>
          <span
            data-slot="thread-event-earlier-label"
            className="shrink-0 text-muted-foreground">
            {label}
          </span>
          {detail === null ? null : (
            <span
              data-slot="thread-event-earlier-detail"
              className="min-w-0 shrink-[4] truncate text-muted-foreground">
              {detail}
            </span>
          )}
          {at === null ? null : (
            <time
              dateTime={at}
              className="ml-auto shrink-0 pl-1 text-muted-foreground tabular-nums">
              {formatRelativeTime(at)}
            </time>
          )}
        </button>
      }
      text={open ? summary : null}
      data={{ 'data-run': runId }}
    />
  );
}

/**
 * What a chat a Done or failure row names still waits on the user for, read
 * from the board's live card of it, the record its Needs you card is drawn
 * from; null once the board no longer stands behind this row.
 */
function waitingOf(
  done: ThreadDone,
  seq: number,
  board: ThreadBoard,
  newest: ThreadDoneNewest | null,
): ManagerChat | null {
  const card = board.cards.get(done.runId) ?? null;
  if (card === null || !isNewestDone(newest, done.runId, seq)) {
    return null;
  }
  const kind = boardAttentionOf(card, board.dismissals, board.dismissalsKnown);
  const stands =
    done.failed === true
      ? kind === 'failed'
      : kind !== 'failed' &&
        (done.finishKey === undefined || done.finishKey === card.finishKey);
  return kind !== null && stands ? { kind, card } : null;
}

/**
 * A chat of a Done or failure row that no longer waits: a folded line saying
 * what became of it, or its archived card.
 */
function SettledThreadEntry({
  done,
  seq,
  at,
  board,
}: {
  done: ThreadDone;
  seq: number;
  at: string | null;
  board: ThreadBoard;
}): React.JSX.Element {
  const newest = useContext(ThreadDoneNewestContext);
  const fates = useContext(ThreadDoneFatesContext);
  const archived = useContext(ThreadArchivedContext);
  const card = board.cards.get(done.runId) ?? null;
  const isNewest = isNewestDone(newest, done.runId, seq);
  if (
    isNewest &&
    card === null &&
    (archived?.get(done.runId) ?? null) !== null
  ) {
    return (
      <ThreadEventCard
        kind="done"
        runId={done.runId}
        title={done.title}
        handle={done.handle}
        at={at}
        seq={seq}
      />
    );
  }
  const words = rowFateWords(
    rowFateOf(done, seq, isNewest, fates, card, board),
    done,
    card,
  );
  return (
    <EarlierFinishCard
      runId={done.runId}
      title={done.title}
      summary={done.summary ?? card?.report ?? null}
      at={at}
      seq={seq}
      label={words.label}
      detail={words.detail ?? null}
      hint={words.hint}
    />
  );
}

/** A transcript row about another thread, drawn as its event cards. */
export function ThreadEventRow({
  row,
  seq,
  at = null,
}: {
  row: ThreadMessageRow;
  seq?: number;
  /** When the row was written. */
  at?: string | null;
}): React.JSX.Element | null {
  const newest = useContext(ThreadDoneNewestContext);
  const dismissals = useContext(ThreadDoneDismissalsContext);
  const finishKeys = useContext(ThreadFinishKeysContext);
  const archived = useContext(ThreadArchivedContext);
  const board = useContext(ThreadBoardContext);
  const claimed = useContext(ClaimedFinishesContext);
  switch (row.kind) {
    case 'received':
      return (
        <div data-slot="thread-event-lines" className="flex flex-col">
          {row.messages.map((message) => (
            <Fragment key={message.id}>
              {message.permission === undefined ? null : (
                <ThreadPermissionRow permission={message.permission} at={at} />
              )}
              {(message.permission?.ended ?? null) !== null ? null : (
                <ThreadMessageLine
                  runId={message.fromRunId}
                  title={message.fromTitle}
                  member={message.fromMember}
                  inReplyTo={message.inReplyTo?.text ?? null}
                  text={message.text}
                  at={at}
                />
              )}
            </Fragment>
          ))}
        </div>
      );
    case 'woken':
      return (
        <ThreadEventCard
          kind="woken"
          runId={row.fromRunId}
          title={row.fromTitle}
        />
      );
    case 'sent':
      return (
        <ThreadEventCard
          kind="sent"
          runId={row.sent.toRunId}
          title={row.sent.title}
          text={row.sent.text}
          outcome={sentOutcomeWords(row.sent)}
        />
      );
    case 'done': {
      const finishes = row.done.filter(
        ({ runId }) => !isClaimed(claimed, runId, seq),
      );
      if (finishes.length === 0) {
        return null;
      }
      if (board !== null && seq !== undefined) {
        if (!board.loaded) {
          return null;
        }
        const read = finishes.map((done) => ({
          done,
          chat: waitingOf(done, seq, board, newest),
        }));
        const chats = read.flatMap(({ chat }) => (chat === null ? [] : [chat]));
        return (
          <ThreadEventStack>
            {read.map(({ done, chat }) =>
              chat !== null ? null : (
                <SettledThreadEntry
                  key={done.runId}
                  done={done}
                  seq={seq}
                  at={at}
                  board={board}
                />
              ),
            )}
            {chats.length === 0 ? null : (
              <ManagerChatList chats={chats} board={board} />
            )}
          </ThreadEventStack>
        );
      }
      const written = finishes.filter((done) => done.failed !== true);
      const shown = written.filter(
        (done) =>
          seq === undefined ||
          drawsDoneCard(newest, dismissals, finishKeys, done.runId, seq),
      );
      const earlier =
        seq === undefined
          ? []
          : written.filter(
              (done) =>
                !isNewestDone(newest, done.runId, seq) &&
                !isDoneDismissed(dismissals, done.runId, seq) &&
                (archived?.get(done.runId) ?? null) === null,
            );
      if (shown.length === 0 && earlier.length === 0) {
        return null;
      }
      return (
        <ThreadEventStack>
          {earlier.map((done) => (
            <EarlierFinishCard
              key={`earlier:${done.runId}`}
              runId={done.runId}
              title={done.title}
              summary={done.summary}
              at={at}
              seq={seq ?? 0}
            />
          ))}
          {shown.map((done) => (
            <ThreadEventCard
              key={done.runId}
              kind="done"
              runId={done.runId}
              title={done.title}
              handle={done.handle}
              text={done.summary}
              pullRequest={
                done.pullRequest !== null &&
                typeof done.pullRequestUrl === 'string'
                  ? {
                      number: done.pullRequest,
                      state: null,
                      url: done.pullRequestUrl,
                    }
                  : done.pullRequest
              }
              at={at}
              seq={seq ?? null}
            />
          ))}
        </ThreadEventStack>
      );
    }
    case 'replied':
      return (
        <ThreadEventCard
          kind="replied"
          runId={row.replied.runId}
          title={row.replied.title}
          handle={row.replied.handle}
          text={row.replied.text}
          inReplyTo={row.replied.inReplyTo?.text ?? null}
          at={at}
          memoryKey={
            seq === undefined
              ? undefined
              : `thread-replied:${row.replied.runId}:${seq}`
          }
        />
      );
    case 'waiting':
      return null;
  }
}

function ThreadEventStack({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <AgentEventStack slot="thread-event-stack">{children}</AgentEventStack>
  );
}
