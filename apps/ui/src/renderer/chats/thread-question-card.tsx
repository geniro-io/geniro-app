import { ArrowUpRight } from 'lucide-react';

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
  DockedHeadAboveProvider,
  TITLE_BESIDE_CONTROLS_CLASS,
  TranscriptCard,
  useCardLayout,
  WRAPPED_HEAD_CLASS,
} from '../components/transcript-card';
import { Tag } from '../components/ui/tag';
import {
  PHONE_TOUCH_CLUSTER_CLASS,
  PHONE_TOUCH_REACH_UP_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { type AskedBack, askedBackOf } from './asked-back-payload';
import { THREAD_QUESTION_CARD } from './geniro-tool';
import {
  type QuestionAttachmentSet,
  readQuestionAttachmentSet,
} from './question-attachments-payload';
import { QuestionContextMessages } from './question-context-messages';
import type { CardFold } from './settled-fold';
import { ThreadReceipt } from './thread-receipt';
import { useGoToThread, useThreadIdentity } from './thread-title';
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
  cameBack?: AskedBack;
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
  const cameBack = askedBackOf(record);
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
    ...(cameBack === null ? {} : { cameBack }),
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
        text: 'Not delivered — the chat did not take this. If it still waits, it asks again.',
        lost: true,
      };
    default:
      return null;
  }
}

/** The line under an answered request saying its answer did not reach the chat; null once the chat's agent has it. */
export function relayedAnswerNote(
  verdict: boolean | null,
  outcome: unknown,
): React.JSX.Element | null {
  const note = verdict === null ? null : deliveryNote(outcome);
  return note === null ? null : (
    <p
      data-slot="thread-question-delivery"
      className={cn(
        'm-0 text-xs',
        note.lost ? 'text-destructive' : 'text-muted-foreground',
      )}>
      {note.text}
    </p>
  );
}

type QuestionState = 'waiting' | 'answered' | 'declined' | 'closed';

const DOCK_MARK: Record<QuestionState, MarkState> = {
  waiting: 'needs-you',
  answered: 'completed',
  declined: 'stopped',
  closed: 'stopped',
};

function stateOf(verdict: boolean | null, expired: boolean): QuestionState {
  if (verdict !== null) {
    return verdict ? 'answered' : 'declined';
  }
  return expired ? 'closed' : 'waiting';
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

function RepliedTag(): React.JSX.Element {
  return (
    <Tag variant="type" hue="caramel" data-slot="thread-question-replied">
      Replied
    </Tag>
  );
}

/** The messages' icon stands beside the dock's controls on a phone, so the name keeps off both. */
const HEAD_CONTROLS = '[--head-controls:calc(var(--dock-controls,12px)+44px)]';

/** The step arrows leave a word or two beside them, so the name stands whole on the first line or takes the lines under it, across the card. */
const NAME_UNDER_STEPS = {
  head: "in-data-steps:flow-root in-data-steps:text-[13px] in-data-steps:leading-[24px] in-data-steps:before:float-right in-data-steps:before:h-[24px] in-data-steps:before:w-[calc(var(--head-controls)-12px)] in-data-steps:before:content-['']",
  face: 'in-data-steps:float-left in-data-steps:mr-[8px]',
  name: 'in-data-steps:inline-block in-data-steps:max-w-full in-data-steps:align-top in-data-steps:before:content-none!',
} as const;

/** What of a name its glyphs stay beside: its last word, or the end of one too long to keep whole. */
const NAME_END = /\S{1,12}\s*$/u;

/**
 * The docked header on a phone: the thread's whole name, folded beside and
 * under the dock's controls rather than cut, with its state and the way in at
 * the end of its words. The name and the way in are one press.
 */
function ThreadRequestPhoneHead({
  identity,
  state,
  replied,
  onOpen,
  actions,
}: {
  identity: ThreadIdentity;
  state: MarkState;
  replied: boolean;
  onOpen: (() => void) | null;
  actions: React.ReactNode;
}): React.JSX.Element {
  const nameClass = cn(
    'min-w-0 flex-1 text-left text-[13px] leading-[24px] font-semibold break-words text-foreground max-sm:before:h-[24px]',
    '[--dock-controls:var(--head-controls)]',
    TITLE_BESIDE_CONTROLS_CLASS,
    NAME_UNDER_STEPS.name,
  );
  const nameEnd = NAME_END.exec(identity.title)?.[0] ?? '';
  const name = (
    <>
      {identity.title.slice(0, identity.title.length - nameEnd.length)}
      <span className="whitespace-nowrap">
        {nameEnd}{' '}
        <span className="ml-[3px] inline-flex h-[24px] items-center gap-[6px] align-top">
          <DockStateGlyph state={state} />
          {replied ? <RepliedTag /> : null}
          {onOpen === null ? null : (
            <ArrowUpRight
              aria-hidden="true"
              className="size-[14px] text-muted-foreground"
            />
          )}
        </span>
      </span>
    </>
  );
  return (
    <div
      data-slot="thread-question-head"
      data-compact={true}
      className={cn(
        'relative flex min-w-0 items-start gap-[8px] py-[6px] pl-[12px]',
        HEAD_CONTROLS,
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
            PHONE_TOUCH_REACH_UP_CLASS,
            'cursor-pointer rounded-sm focus-outline',
          )}>
          {name}
        </button>
      )}
      <span
        className={cn(
          // As tall as the title's first line, which its later lines run under.
          'absolute top-[6px] right-[calc(var(--dock-controls,12px)+6px)] flex empty:hidden [&>button]:size-[24px] max-sm:[&>button]:after:top-auto max-sm:[&>button]:after:bottom-0 max-sm:[&>button]:after:translate-y-0',
          PHONE_TOUCH_CLUSTER_CLASS,
        )}>
        {actions}
      </span>
    </div>
  );
}

/**
 * A docked card's own header row: the thread's face and title, the card's
 * count of questions (left to the question tabs on a phone) and its state as a glyph after the title, and its icon
 * buttons at the row's right end — its messages, then the way in. The chips
 * and the question label are left out; the state word is the glyph's name.
 */
function ThreadRequestDockHead({
  threadRunId,
  title,
  state,
  replied,
  meta,
  actions,
}: {
  threadRunId: string;
  /** The thread's title, until its identity is known. */
  title: string;
  state: MarkState;
  /** The card came back with what the chat says to the user's question. */
  replied: boolean;
  /** The card's count of questions, after the title; null for one question. */
  meta: string | null;
  /** Drawn before the way into the chat. */
  actions: React.ReactNode;
}): React.JSX.Element {
  const known = useThreadIdentity(threadRunId);
  const goTo = useGoToThread(threadRunId);
  const phone = useNarrowViewport();
  const identity = known ?? bareThreadIdentity(title);
  if (phone) {
    return (
      <ThreadRequestPhoneHead
        identity={identity}
        state={state}
        replied={replied}
        onOpen={goTo}
        actions={actions}
      />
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
            {replied ? <RepliedTag /> : null}
          </span>
        }
        aside={
          <span
            className={cn(
              'flex shrink-0 items-center gap-[2px]',
              PHONE_TOUCH_CLUSTER_CLASS,
            )}>
            {actions}
            <ThreadCardActions
              slot="thread-question"
              title={identity.title}
              onGoTo={goTo}
              iconOnly
            />
          </span>
        }
      />
    </div>
  );
}

/** The messages a waiting request was asked after, with the pages it attached. */
export function ThreadRequestMessages({
  threadRunId,
  threadRequestId,
  attached,
}: {
  threadRunId: string;
  threadRequestId: string | null;
  attached?: QuestionAttachmentSet;
}): React.JSX.Element {
  return (
    <QuestionContextMessages
      threadRunId={threadRunId}
      threadRequestId={threadRequestId}
      attachments={attached}
      attachmentsVariant="compact"
    />
  );
}

/** What a relayed request asked: its one line, and all of it for an open card. */
export interface RelayedAsk {
  line: string;
  whole: React.ReactNode;
}

const CLOSED_NOTE = (
  <p className="m-0 text-xs text-muted-foreground">
    Answered in the chat, or its turn ended.
  </p>
);

/**
 * A managed thread's question or approval in the command center manager's chat.
 * Waiting, it stands docked above the composer: one line names the thread with
 * its state, its messages and the way in, then come the thread's pages and the
 * request. Settled, it is two lines (`ThreadReceipt`) that open onto the card;
 * one closed with no answer keeps an answer that was never sent in sight.
 */
export function ThreadQuestionCard({
  relay,
  verdict,
  expired = false,
  fold,
  asked,
  questionCount = 0,
  closed,
  children,
}: {
  relay: ThreadQuestionRelay;
  /** null while pending; the user's answer once the verdict item arrived. */
  verdict: boolean | null;
  /** Closed with no answer — answered in the thread, or its turn ended. */
  expired?: boolean;
  fold: CardFold;
  asked: RelayedAsk;
  /** How many questions the relayed request asks; 0 for a permission. */
  questionCount?: number;
  /** Draws the foot of a closed card around the line saying so. */
  closed: (note: React.ReactNode) => React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const state = stateOf(verdict, expired);
  const layout = useCardLayout();
  const docked = layout === 'docked';
  const root = {
    'data-slot': 'thread-question-card',
    'data-state': state,
    'data-run': relay.threadRunId,
    'data-folded': fold.collapsed || undefined,
  };
  const context = (
    <div className="min-w-0 px-[12px] pb-[8px] empty:hidden has-[[data-away]]:hidden">
      {fold.context}
    </div>
  );
  if (layout === 'row') {
    return (
      <TranscriptCard {...root} className="flex w-full min-w-0 flex-col">
        {context}
        {state === 'closed' ? (
          <div className="flex min-w-0 flex-col gap-[10px] px-[12px] pb-[12px]">
            {asked.whole}
            {closed(CLOSED_NOTE)}
          </div>
        ) : (
          children
        )}
        {fold.note === null ? null : (
          <div className="px-[12px] pb-[12px]">{fold.note}</div>
        )}
      </TranscriptCard>
    );
  }
  if (docked) {
    return (
      <TranscriptCard
        {...root}
        needsYou={state === 'waiting'}
        className="flex w-full min-w-0 flex-col">
        <ThreadRequestDockHead
          threadRunId={relay.threadRunId}
          title={relay.threadTitle}
          state={DOCK_MARK[state]}
          replied={state === 'waiting' && relay.cameBack !== undefined}
          meta={questionCount > 1 ? `· ${questionCount} questions` : null}
          actions={fold.actions}
        />
        {context}
        <DockedHeadAboveProvider value={true}>
          <div className="min-w-0 [--dock-controls:12px]">
            {state === 'closed' ? (
              // The docked footer brings its own padding, as wide as the card.
              <div className="flex min-w-0 flex-col gap-[10px] px-[12px] pb-[12px] [&_[data-slot=transcript-card-footer]]:-mx-[12px] [&_[data-slot=transcript-card-footer]]:-mb-[12px]">
                {asked.whole}
                {closed(CLOSED_NOTE)}
              </div>
            ) : (
              children
            )}
          </div>
        </DockedHeadAboveProvider>
        {fold.note === null ? null : (
          <div className="px-[12px] pb-[12px]">{fold.note}</div>
        )}
      </TranscriptCard>
    );
  }
  if (verdict !== null) {
    return (
      <article {...root} className="w-full min-w-0">
        {children}
      </article>
    );
  }
  const open = !fold.collapsed;
  return (
    <TranscriptCard
      {...root}
      needsYou={state === 'waiting'}
      className="flex w-full min-w-0 flex-col">
      <ThreadReceipt
        outcome={expired ? 'closed' : 'waiting'}
        verb={expired ? 'No longer open' : 'Question for you'}
        name={fold.askedBy}
        line={open ? undefined : asked.line}
        actions={open ? fold.actions : null}
        onOpenChat={fold.onOpenChat}
        fold={
          expired
            ? {
                open,
                onToggle: () => fold.setCollapsed(open),
                slot: 'question-card-toggle',
              }
            : undefined
        }
      />
      {open ? context : null}
      {expired ? (
        <div className="flex min-w-0 flex-col gap-[10px] px-[12px] pb-[12px] empty:hidden">
          {open ? asked.whole : null}
          {closed(open ? CLOSED_NOTE : null)}
        </div>
      ) : (
        children
      )}
    </TranscriptCard>
  );
}
