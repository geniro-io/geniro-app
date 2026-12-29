import {
  ArrowUpRight,
  CircleCheck,
  CircleSlash,
  CircleX,
  type LucideIcon,
  MessageCircleQuestion,
} from 'lucide-react';
import { createContext, useContext } from 'react';

import {
  type MarkState,
  STATE_GLYPH,
  StateGlyph,
} from '../components/state-mark';
import { ThreadCardActions } from '../components/thread-card-actions';
import { ThreadFace } from '../components/thread-face';
import {
  bareThreadIdentity,
  ThreadHead,
  type ThreadIdentity,
} from '../components/thread-head';
import {
  DOCKED_HEAD_CLASS,
  TITLE_BESIDE_CONTROLS_CLASS,
  TranscriptCard,
  useCardLayout,
  WRAPPED_HEAD_CLASS,
} from '../components/transcript-card';
import { Row, RowText } from '../components/ui/row';
import {
  PHONE_TOUCH_CLUSTER_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { EventLine, type EventTone } from './agent-event-card';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import {
  type QuestionAttachmentSet,
  readQuestionAttachmentSet,
} from './question-attachments-payload';
import { QuestionContextMessages } from './question-context-messages';
import {
  ThreadOpenContext,
  useGoToThread,
  useThreadIdentity,
} from './thread-title';
import { recordOf } from './tool-result-text';

/** A managed thread's open request, as the manager chat's relayed card carries it. */
export interface ThreadQuestionRelay {
  threadRunId: string;
  /** The thread's own request this relay answers; absent on a row that never named it. */
  threadRequestId?: string;
  handle: string;
  threadTitle: string;
  toolName: string;
  input: unknown;
  inputNote?: string;
  questions?: unknown;
  options?: unknown;
  attached?: QuestionAttachmentSet;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/**
 * The relayed request on a `thread_question` row's `input`, or null when its
 * thread, handle, title or tool is missing — the caller then draws the permission
 * body, which is still answerable.
 *
 * TWIN PARSER: `ThreadQuestionCardInput` in `apps/daemon/src/v1/agents/chat.types.ts`,
 * filled by `CommandCenterNotifyService`. A key renamed on either side must be
 * renamed on both.
 */
export function readThreadQuestionRelay(
  input: unknown,
): ThreadQuestionRelay | null {
  const record = recordOf(input);
  const threadRunId = readString(record?.threadRunId);
  const handle = readString(record?.handle);
  const threadTitle = readString(record?.threadTitle);
  const toolName = readString(record?.toolName);
  if (
    record === null ||
    threadRunId === null ||
    handle === null ||
    threadTitle === null ||
    toolName === null
  ) {
    return null;
  }
  const threadRequestId = readString(record.threadRequestId);
  const attached = readQuestionAttachmentSet(record);
  const inputNote = readString(record.inputNote);
  return {
    threadRunId,
    ...(threadRequestId === null ? {} : { threadRequestId }),
    handle,
    threadTitle,
    toolName,
    input: record.input,
    ...(inputNote === null ? {} : { inputNote }),
    ...(record.questions === undefined ? {} : { questions: record.questions }),
    ...(record.options === undefined ? {} : { options: record.options }),
    ...(attached === null ? {} : { attached }),
  };
}

/** The relayed request of an `approval_request` row, or null when the row is not a readable relay. */
export function threadQuestionRelayOfRow(
  payload: unknown,
): ThreadQuestionRelay | null {
  const record = recordOf(payload);
  return record?.toolName === THREAD_QUESTION_CARD
    ? readThreadQuestionRelay(record.input)
    : null;
}

/**
 * What became of an answer pressed on the card, as its verdict row's `outcome`
 * says; null once the thread's agent has it. TWIN PARSER:
 * `ThreadAnswerOutcome` in the daemon's `command-center-notify.service.ts`.
 */
function deliveryNote(
  outcome: unknown,
): { text: string; lost: boolean } | null {
  switch (outcome) {
    case 'waiting':
      return {
        text: 'Not with the chat yet — it goes when its current work ends.',
        lost: false,
      };
    case 'not-sent':
      return {
        text: 'Not sent — the chat stopped before it took this. Open the chat to send it again.',
        lost: true,
      };
    case 'unconfirmed':
      return {
        text: 'Geniro restarted and cannot confirm the chat took this. Open the chat to check.',
        lost: true,
      };
    case 'not-delivered':
      return {
        text: 'Not delivered — the chat no longer waited on this.',
        lost: true,
      };
    default:
      return null;
  }
}

type QuestionState = 'waiting' | 'answered' | 'declined' | 'closed';

const STATE_META: Record<
  QuestionState,
  { icon: LucideIcon; label: string; tone: EventTone; mark: MarkState }
> = {
  waiting: {
    icon: MessageCircleQuestion,
    label: 'Question for you',
    tone: 'warning',
    mark: 'needs-you',
  },
  answered: {
    icon: CircleCheck,
    label: 'Answered',
    tone: 'success',
    mark: 'completed',
  },
  declined: {
    icon: CircleX,
    label: 'Declined',
    tone: 'muted',
    mark: 'stopped',
  },
  closed: {
    icon: CircleSlash,
    label: 'No longer open',
    tone: 'muted',
    mark: 'stopped',
  },
};

function stateOf(verdict: boolean | null, expired: boolean): QuestionState {
  if (verdict !== null) {
    return verdict ? 'answered' : 'declined';
  }
  return expired ? 'closed' : 'waiting';
}

/** The question a closed relayed card names itself with: its header and its first line. */
export interface RelayedQuestionLine {
  heading: string | null;
  line: string;
}

/** Go to thread, for a waiting request's thread. */
export function ThreadRequestActions({
  threadRunId,
  title,
  slot = 'thread-question',
  iconOnly = false,
}: {
  threadRunId: string;
  /** The thread's title, until its identity is known. */
  title: string;
  slot?: string;
  /** The way in as an icon button, for a head with no room for its words. */
  iconOnly?: boolean;
}): React.JSX.Element | null {
  const known = useThreadIdentity(threadRunId);
  const goTo = useGoToThread(threadRunId);
  const identity = known ?? bareThreadIdentity(title);
  if (goTo === null) {
    return null;
  }
  return (
    <div
      data-slot={`${slot}-actions`}
      className={cn(
        'flex items-center',
        iconOnly
          ? cn('shrink-0 gap-[2px]', PHONE_TOUCH_CLUSTER_CLASS)
          : '-mx-1 flex-wrap gap-1',
      )}>
      <ThreadCardActions
        slot={slot}
        title={identity.title}
        onGoTo={goTo}
        iconOnly={iconOnly}
      />
    </div>
  );
}

/** The thread's head as its node shows it: faces, title and labels. */
export function ThreadRequestThread({
  threadRunId,
  title,
  slot = 'thread-question',
}: {
  threadRunId: string;
  /** The thread's title, until its identity is known. */
  title: string;
  slot?: string;
}): React.JSX.Element {
  const known = useThreadIdentity(threadRunId);
  const open = useContext(ThreadOpenContext);
  const identity = known ?? bareThreadIdentity(title);
  return (
    <ThreadHead
      identity={identity}
      slot={slot}
      onOpen={open === null ? undefined : () => open(threadRunId)}
    />
  );
}

/**
 * The way into a waiting request's thread and the thread's head, as its node
 * shows it.
 */
export function ThreadRequestHead({
  threadRunId,
  title,
  slot = 'thread-question',
}: {
  threadRunId: string;
  /** The thread's title, until its identity is known. */
  title: string;
  slot?: string;
}): React.JSX.Element {
  return (
    <>
      <ThreadRequestActions
        threadRunId={threadRunId}
        title={title}
        slot={slot}
      />
      <ThreadRequestThread
        threadRunId={threadRunId}
        title={title}
        slot={slot}
      />
    </>
  );
}

function DockStateGlyph({ state }: { state: MarkState }): React.JSX.Element {
  const word = STATE_GLYPH[state].word;
  return (
    <span
      role="img"
      aria-label={word}
      title={word}
      data-slot="thread-question-state"
      className="inline-flex">
      <StateGlyph state={state} />
    </span>
  );
}

/** The step arrows leave a word or two beside them, so the name stands whole on the first line or takes the lines under it, across the card. */
const NAME_UNDER_STEPS = {
  head: "in-data-steps:flow-root in-data-steps:text-[13px] in-data-steps:leading-[24px] in-data-steps:before:float-right in-data-steps:before:h-[24px] in-data-steps:before:w-[calc(var(--dock-controls,12px)-12px)] in-data-steps:before:content-['']",
  face: 'in-data-steps:float-left in-data-steps:mr-[8px]',
  name: 'in-data-steps:inline-block in-data-steps:max-w-full in-data-steps:align-top in-data-steps:before:content-none!',
} as const;

/**
 * The docked header on a phone: the thread's whole name, folded beside and
 * under the dock's controls rather than cut, with its state and the way in at
 * the end of its words. The name and the way in are one press.
 */
function ThreadRequestPhoneHead({
  identity,
  state,
  onOpen,
}: {
  identity: ThreadIdentity;
  state: MarkState;
  onOpen: (() => void) | null;
}): React.JSX.Element {
  const nameClass = cn(
    'min-w-0 flex-1 text-left text-[13px] leading-[24px] font-semibold break-words text-foreground max-sm:before:h-[24px]',
    TITLE_BESIDE_CONTROLS_CLASS,
    NAME_UNDER_STEPS.name,
  );
  const name = (
    <>
      {identity.title}{' '}
      <span className="ml-[3px] inline-flex h-[24px] items-center gap-[6px] align-top">
        <DockStateGlyph state={state} />
        {onOpen === null ? null : (
          <ArrowUpRight
            aria-hidden="true"
            className="size-[14px] text-muted-foreground"
          />
        )}
      </span>
    </>
  );
  return (
    <div
      data-slot="thread-question-head"
      data-compact={true}
      className={cn(
        'flex min-w-0 items-start gap-[8px] py-[6px] pl-[12px]',
        DOCKED_HEAD_CLASS,
        WRAPPED_HEAD_CLASS,
        NAME_UNDER_STEPS.head,
      )}>
      <span className={cn('flex shrink-0', NAME_UNDER_STEPS.face)}>
        <ThreadFace
          look={identity.face}
          slot="thread-question-face"
          size="sm"
        />
      </span>
      {onOpen === null ? (
        <div data-slot="thread-question-title" className={nameClass}>
          {name}
        </div>
      ) : (
        <button
          type="button"
          data-slot="thread-question-title"
          title={`Go to ${identity.title}`}
          onClick={onOpen}
          className={cn(
            nameClass,
            PHONE_TOUCH_REACH_TALL_CLASS,
            'cursor-pointer rounded-sm focus-outline',
          )}>
          {name}
        </button>
      )}
    </div>
  );
}

/**
 * A docked card's own header row: the thread's face and title, the card's
 * count of questions (left to the question tabs on a phone) and its state as a glyph after the title, and its way in as an icon
 * button at the row's right end, set as a window head sets its own. The chips
 * and the question label are left out; the state word is the glyph's name.
 */
function ThreadRequestDockHead({
  threadRunId,
  title,
  state,
  meta,
}: {
  threadRunId: string;
  /** The thread's title, until its identity is known. */
  title: string;
  state: MarkState;
  /** The card's count of questions, after the title; null for one question. */
  meta: string | null;
}): React.JSX.Element {
  const known = useThreadIdentity(threadRunId);
  const goTo = useGoToThread(threadRunId);
  const phone = useNarrowViewport();
  const identity = known ?? bareThreadIdentity(title);
  if (phone) {
    return (
      <ThreadRequestPhoneHead identity={identity} state={state} onOpen={goTo} />
    );
  }
  return (
    <div
      className={cn(
        'flex min-h-[36px] min-w-0 flex-col justify-center pr-[5px] pl-[12px]',
        DOCKED_HEAD_CLASS,
      )}>
      <ThreadHead
        identity={identity}
        slot="thread-question"
        compact
        showChips={false}
        onOpen={goTo ?? undefined}
        titleSuffix={
          <span className="flex shrink-0 items-center gap-1.5">
            {meta === null ? null : (
              <span className="text-[12px] whitespace-nowrap text-hint">
                {meta}
              </span>
            )}
            <DockStateGlyph state={state} />
          </span>
        }
        aside={
          <ThreadRequestActions
            threadRunId={threadRunId}
            title={title}
            iconOnly
          />
        }
      />
    </div>
  );
}

/** Set around a docked relayed request's card: the thread line is drawn above it, so a question draws no header row of its own. */
export const DockedRelayContext = createContext(false);

/** The messages a waiting request was asked after, with the pages it attached. */
export function ThreadRequestMessages({
  threadRunId,
  threadRequestId,
  attached,
  folded = false,
}: {
  threadRunId: string;
  threadRequestId: string | null;
  attached?: QuestionAttachmentSet;
  /** Folded until Show messages is pressed. */
  folded?: boolean;
}): React.JSX.Element {
  return (
    <QuestionContextMessages
      threadRunId={threadRunId}
      threadRequestId={threadRequestId}
      attachments={attached}
      attachmentsVariant="compact"
      folded={folded}
    />
  );
}

/**
 * A managed thread's question or approval, drawn in the command center
 * manager's chat: headed by the thread as its node on the graph shows it,
 * with the thread's own card under it — answering that answers the thread.
 * Closed with no answer, it keeps the thread's messages folded and, under them,
 * names its own question on one line and says so in place of the card. Folded, it is
 * the thread's card alone, which names the thread itself. Docked above the
 * composer, its top is one line naming the thread with its state and its ways
 * in, then the thread's pages and folded messages, then the request.
 */
export function ThreadQuestionCard({
  relay,
  verdict,
  outcome = null,
  expired = false,
  folded = false,
  question = null,
  questionCount = 0,
  closed = (note) => note,
  children,
}: {
  relay: ThreadQuestionRelay;
  /** null while pending; the user's answer once the verdict item arrived. */
  verdict: boolean | null;
  /** The verdict row's `outcome`: whether the answer reached the thread. */
  outcome?: unknown;
  /** Closed with no answer — answered in the thread, or its turn ended. */
  expired?: boolean;
  folded?: boolean;
  /** The relayed question's own line; null for a permission. */
  question?: RelayedQuestionLine | null;
  /** How many questions the relayed request asks; 0 for a permission. */
  questionCount?: number;
  /** Draws the foot of a closed card around the line saying so. */
  closed?: (note: React.ReactNode) => React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const state = stateOf(verdict, expired);
  const meta = STATE_META[state];
  const docked = useCardLayout() === 'docked';
  const dockedOpen = docked && state !== 'closed';
  const note = verdict === null ? null : deliveryNote(outcome);
  const noteLine =
    note === null ? null : (
      <p
        data-slot="thread-question-delivery"
        className={cn(
          'text-xs',
          note.lost ? 'text-destructive' : 'text-muted-foreground',
        )}>
        {note.text}
      </p>
    );
  if (folded && state !== 'closed' && !docked) {
    return (
      <article
        data-slot="thread-question-card"
        data-state={state}
        data-run={relay.threadRunId}
        data-folded={true}
        className="flex w-full min-w-0 flex-col gap-1.5">
        {children}
        {noteLine}
      </article>
    );
  }
  const status = (
    <EventLine
      icon={meta.icon}
      tone={meta.tone}
      label={meta.label}
      slot="thread-question"
      handle={relay.handle}
      waiting={state === 'waiting'}
    />
  );
  const head = (
    <ThreadRequestHead
      threadRunId={relay.threadRunId}
      title={relay.threadTitle}
    />
  );
  const dockHead = (
    <ThreadRequestDockHead
      threadRunId={relay.threadRunId}
      title={relay.threadTitle}
      state={meta.mark}
      meta={questionCount > 1 ? `· ${questionCount} questions` : null}
    />
  );
  const messages = (
    <ThreadRequestMessages
      threadRunId={relay.threadRunId}
      threadRequestId={relay.threadRequestId ?? null}
      attached={relay.attached}
      folded={state === 'closed' || dockedOpen}
    />
  );
  const askedLine =
    state === 'closed' && question !== null ? (
      <Row
        gap={1.5}
        data-slot="thread-question-asked"
        title={
          question.heading === null
            ? question.line
            : `${question.heading} · ${question.line}`
        }>
        {question.heading === null ? null : (
          <RowText className="shrink-0 max-w-[45%] text-xs font-medium text-foreground">
            {question.heading}
          </RowText>
        )}
        <RowText className="flex-1 text-xs text-muted-foreground">
          {question.line}
        </RowText>
      </Row>
    ) : null;
  return (
    <TranscriptCard
      data-slot="thread-question-card"
      data-state={state}
      data-run={relay.threadRunId}
      needsYou={state === 'waiting'}
      className={cn(
        'flex w-full min-w-0 flex-col gap-[10px]',
        (!dockedOpen || noteLine !== null) && 'pb-[12px]',
        !dockedOpen && 'px-[12px] pt-[10px]',
        // The docked footer brings its own padding, as wide as the card.
        docked &&
          !dockedOpen &&
          '[&_[data-slot=transcript-card-footer]]:-mx-[12px] [&_[data-slot=transcript-card-footer]]:-mb-[12px]',
      )}>
      {dockedOpen ? (
        <>
          <div className="flex min-w-0 flex-col">
            {dockHead}
            <div className="min-w-0 px-[12px] pb-[8px] empty:hidden has-[[data-away]]:hidden">
              {messages}
            </div>
            <div className="min-w-0 [--dock-controls:12px]">
              <DockedRelayContext.Provider value={true}>
                {children}
              </DockedRelayContext.Provider>
            </div>
          </div>
          {noteLine === null ? null : (
            <div className="px-[12px]">{noteLine}</div>
          )}
        </>
      ) : (
        <>
          {status}
          {head}
          {messages}
          {askedLine}
          {state === 'closed'
            ? closed(
                <p className="text-xs text-muted-foreground">
                  No longer open — answered in the chat, or its turn ended.
                </p>,
              )
            : children}
        </>
      )}
      {dockedOpen ? null : noteLine}
    </TranscriptCard>
  );
}
