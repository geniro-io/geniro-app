import { cva } from 'class-variance-authority';
import {
  ArrowUpRight,
  Bot,
  Circle,
  Flag,
  Moon,
  Pause,
  Users,
} from 'lucide-react';

import type { ProfileColor } from '../../shared/contracts';
import { plainPreview } from '../chats/brief-text';
import {
  RunStatusIcon,
  type RunStatusKind,
  threadStatusPhrase,
} from '../chats/run-status';
import { AttentionBar } from '../components/attention-bar';
import { CARD_HOVER_CLASS } from '../components/card-hover';
import { textWidth } from '../components/text-width';
import {
  archiveThreadAction,
  ArchiveThreadButton,
  useThreadArchive,
} from '../components/thread-archive';
import { ThreadCardActions } from '../components/thread-card-actions';
import type { ThreadFaceLook } from '../components/thread-face';
import {
  ThreadFoot,
  ThreadHeadIcon,
  type ThreadIdentity,
} from '../components/thread-head';
import {
  BoardCardLabel,
  DECIDING_CHIP_TONE,
  DecisionLabel,
  PullRequestLabel,
  type ThreadAttention,
  type ThreadCardBoardCard,
  type ThreadFlagMark,
  ThreadLabelChip,
  type ThreadPullRequestState,
  ThreadStatusChip,
} from '../components/thread-labels';
import { Button } from '../components/ui/button';
import { FoldChevron } from '../components/ui/fold-chevron';
import {
  PHONE_TOUCH_CLUSTER_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

export type ThreadCardStatus =
  'working' | 'monitoring' | 'waiting' | 'idle' | 'failed' | 'done';

export interface ThreadCardProps {
  /** The thread's run, which the page's archive control is offered for. */
  runId?: string;
  title: string;
  status: ThreadCardStatus;
  /** The status chip's words, which say why the card stands in its band. */
  statusText: string;
  attention: ThreadAttention;
  /** The run's own status glyph while it works or waits on a monitor; null otherwise. */
  glyph?: RunStatusKind | null;
  /** A flag its agent raised for the user, standing, and how it is drawn. */
  flag?: ThreadFlagMark | null;
  project: string | null;
  /** The project's colour, drawn as the dot on its block's header; the card itself wears none. */
  projectColor?: ProfileColor | null;
  /** The agent's short name, or the team's name for a team run. */
  agentLabel: string | null;
  isTeam: boolean;
  /** The thread's face: its agent, its team's members, or a plain mark. */
  face: ThreadFaceLook;
  pullRequest: {
    number: number;
    state: ThreadPullRequestState | null;
    url: string | null;
  } | null;
  note: string | null;
  /** The thread's latest message, as the thread list previews it. */
  lastMessage: string | null;
  boardCard: ThreadCardBoardCard | null;
  /** Whole days nobody has touched it, once it counts as idle; else null. */
  idleDays: number | null;
  /** When the thread last moved. */
  lastAt: string;
  now: number;
  /** What a screen reader hears for the whole card. */
  summary?: string;
  /** A taller height to stand in; never shorter than its content. */
  height?: number;
  /** Leave the command center for the thread in Chats. */
  onOpenInChats: () => void;
  /** Turn the node into the thread's card on the canvas, its chat under this head; absent where no card can open. */
  onToggleCard?: () => void;
  /** Open the thread's waiting question or approval from the pressed button; absent when it holds none. */
  onAnswer?: (anchor: HTMLElement) => void;
  /** What the thread holds for the user, which names that button. */
  answerKind?: 'question' | 'approval' | null;
}

export const THREAD_CARD_WIDTH = 296;

const PAD_X_PX = 12;
const PAD_Y_PX = 10;
const GAP_PX = 7;
const FOOT_GAP_PX = 7;
const TITLE_BLOCK_PX = 18;
const CHIP_ROW_PX = 17;
const NOTE_PX = 20;
const FOOT_PX = 22;
const LINE_PX = 17.4;

const MESSAGE_WIDTH_PX = THREAD_CARD_WIDTH - PAD_X_PX * 2;

/** About how many characters fit one line where text cannot be measured. */
const MESSAGE_LINE_CHARS = 44;

/** How wide `text` runs in the card's preview font, or null where nothing can measure it. */
function previewWidth(text: string): number | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const family = getComputedStyle(document.body).fontFamily;
  return textWidth(text, `12px ${family === '' ? 'sans-serif' : family}`);
}

/** The latest message as the card shows it: one line of plain text, or empty. */
export function previewLine(message: string | null): string {
  return message === null ? '' : plainPreview(message).replace(/`/g, '');
}

/** How many lines the preview takes: none, one, or two at most. */
export function previewLines(message: string | null): 0 | 1 | 2 {
  const text = previewLine(message);
  if (text === '') {
    return 0;
  }
  const width = previewWidth(text);
  if (width === null) {
    return text.length <= MESSAGE_LINE_CHARS ? 1 : 2;
  }
  return width <= MESSAGE_WIDTH_PX ? 1 : 2;
}

/** The card's height for what it shows, so the graph can lay it out before it is drawn. */
export function threadCardHeight(view: {
  note: string | null;
  lastMessage: string | null;
}): number {
  const lines = previewLines(view.lastMessage);
  const rows = [
    TITLE_BLOCK_PX + GAP_PX + CHIP_ROW_PX,
    ...(view.note === null ? [] : [GAP_PX + NOTE_PX]),
    ...(lines === 0 ? [] : [GAP_PX + lines * LINE_PX]),
    FOOT_GAP_PX + FOOT_PX,
  ];
  return PAD_Y_PX * 2 + rows.reduce((sum, row) => sum + row, 0);
}

export const THREAD_STATUS_TEXT: Record<ThreadCardStatus, string> = {
  working: threadStatusPhrase({ status: 'running' }),
  monitoring: threadStatusPhrase({ status: 'monitoring' }),
  waiting: 'Waiting on you',
  idle: threadStatusPhrase({ status: 'completed' }),
  failed: threadStatusPhrase({ status: 'failed' }),
  done: threadStatusPhrase({ status: 'completed' }),
};

/** The chip of a thread the manager awaits a reply from — a state only the board knows. */
export const AWAITING_REPLY_TEXT = 'Awaiting reply';

export const ATTENTION_TEXT: Record<ThreadAttention, string> = {
  blocked: 'Blocked',
  working: 'Working',
  monitoring: THREAD_STATUS_TEXT.monitoring,
  question: 'Question',
  quiet: 'Quiet',
  inactive: 'Inactive a day+',
  done: 'Done',
};

/** A card's ground by where its thread stands, always opaque: a blocked thread's red tint lies over the card colour, and nothing sits on any edge. */
export const attentionGroundVariants = cva('bg-card', {
  variants: {
    attention: {
      blocked:
        'bg-[image:linear-gradient(var(--destructive-soft),var(--destructive-soft))]',
      working: '',
      monitoring: '',
      question: '',
      quiet: '',
      inactive: '',
      done: '',
    } satisfies Record<ThreadAttention, string>,
  },
});

/** Who the card's thread is, as its head and every transcript head it. */
export function threadCardIdentity(
  props: Pick<
    ThreadCardProps,
    | 'title'
    | 'face'
    | 'pullRequest'
    | 'attention'
    | 'statusText'
    | 'glyph'
    | 'flag'
    | 'agentLabel'
    | 'isTeam'
    | 'boardCard'
    | 'project'
    | 'projectColor'
  >,
): ThreadIdentity {
  return {
    title: props.title,
    face: props.face,
    pullRequest: props.pullRequest,
    status: {
      attention: props.attention,
      text: props.statusText,
      glyph: props.glyph ?? null,
      flag: props.flag ?? null,
    },
    agentLabel: props.agentLabel,
    isTeam: props.isTeam,
    boardCard: props.boardCard,
    project: props.project,
    projectColor: props.projectColor ?? null,
  };
}

/** Fold a thread's card on the canvas back into its node, from its head. */
export function HideChatIcon({
  title,
  onHide,
}: {
  title: string;
  onHide: () => void;
}): React.JSX.Element {
  return (
    <ThreadHeadIcon
      slot="thread-head-hide-chat"
      label={`Hide the chat of ${title}`}
      title="Hide chat"
      icon={<FoldChevron open />}
      onClick={onHide}
    />
  );
}

/** Leave the command center for the thread in Chats — the one control on the page that does. */
export function OpenInChatsIcon({
  title,
  onOpen,
}: {
  title: string;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <ThreadHeadIcon
      slot="thread-head-open-in-chats"
      label={`Open ${title} in Chats`}
      title="Open in Chats"
      icon={<ArrowUpRight aria-hidden="true" />}
      onClick={onOpen}
    />
  );
}

const CHIP_TONE: Partial<Record<ThreadAttention, string>> = {
  blocked: 'bg-destructive-soft text-destructive',
  working: 'bg-info-soft text-info',
  monitoring: 'bg-info-soft text-info',
  question: 'bg-attention-soft text-attention',
  done: 'bg-success-soft text-success',
};

function glyphStatusOf(
  attention: ThreadAttention,
  statusText: string,
  glyph: RunStatusKind | null,
): RunStatusKind | null {
  if (glyph !== null) {
    return glyph;
  }
  if (attention === 'monitoring') {
    return 'monitoring';
  }
  if (attention === 'blocked') {
    return statusText === THREAD_STATUS_TEXT.failed ? 'failed' : 'needs-input';
  }
  if (attention === 'question') {
    return 'needs-input';
  }
  if (attention === 'working') {
    return 'running';
  }
  if (attention === 'done') {
    return 'completed';
  }
  return null;
}

/** The chat list's status glyph for the thread; a quiet thread draws the hollow circle. */
function ThreadGlyph({
  attention,
  statusText,
  glyph,
  flagAlone,
}: {
  attention: ThreadAttention;
  statusText: string;
  glyph: RunStatusKind | null;
  flagAlone: boolean;
}): React.JSX.Element {
  if (flagAlone) {
    return (
      <Flag
        aria-hidden="true"
        data-status="deciding"
        className="mt-[2px] size-[13px] shrink-0 text-attention"
      />
    );
  }
  if (attention === 'working' && statusText === AWAITING_REPLY_TEXT) {
    return (
      <Pause
        aria-hidden="true"
        data-status="awaiting"
        className="mt-[2px] size-[13px] shrink-0 text-info"
      />
    );
  }
  const status = glyphStatusOf(attention, statusText, glyph);
  if (status === null) {
    return (
      <Circle
        aria-hidden="true"
        data-status="idle"
        className="mt-[2px] size-[13px] shrink-0 text-hint"
      />
    );
  }
  return <RunStatusIcon status={status} className="mt-[2px] size-[13px]" />;
}

function ThreadTitle({
  identity,
  slot,
  onOpen,
  wrap,
}: {
  identity: ThreadIdentity;
  slot: string;
  onOpen?: () => void;
  wrap: boolean;
}): React.JSX.Element {
  const className = cn(
    'min-w-0 text-left text-[13px] leading-[1.35] font-medium text-foreground max-sm:text-[15px]',
    wrap ? 'line-clamp-2 break-words' : 'block max-w-full truncate',
  );
  const pressClassName = cn(
    'block min-w-0 max-w-full text-left text-[13px] leading-[1.35] font-medium text-foreground max-sm:text-[15px]',
    PHONE_TOUCH_REACH_TALL_CLASS,
  );
  if (onOpen === undefined) {
    return (
      <span
        data-slot={`${slot}-title`}
        title={identity.title}
        className={className}>
        {identity.title}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-slot={`${slot}-title`}
      title={`Open ${identity.title}`}
      onClick={onOpen}
      className={cn(
        pressClassName,
        'cursor-pointer rounded-sm decoration-muted-foreground/60 underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring',
      )}>
      <span data-slot={`${slot}-title-text`} className={className}>
        {identity.title}
      </span>
    </button>
  );
}

/**
 * A thread's head on a card: the status glyph at the left, its title (two
 * lines, then an ellipsis, unless `wrapTitle` is off), and one chip line —
 * the state, the agent or team, the pull request and the board card. The
 * project is not a chip: the block it stands in names it. `aside` is drawn at
 * the end of the head.
 */
export function ThreadCardHead({
  slot,
  identity,
  attention,
  onOpen,
  aside,
  wrapTitle = true,
  className,
}: {
  slot: string;
  identity: ThreadIdentity;
  attention: ThreadAttention;
  onOpen?: () => void;
  aside?: React.ReactNode;
  wrapTitle?: boolean;
  className?: string;
}): React.JSX.Element {
  const status = identity.status;
  return (
    <div
      data-slot={`${slot}-head`}
      className={cn('flex min-w-0 flex-col gap-[7px]', className)}>
      <div className="flex min-w-0 items-start gap-[8px]">
        <ThreadGlyph
          attention={attention}
          statusText={status?.text ?? ''}
          glyph={status?.glyph ?? null}
          flagAlone={status?.flag === 'alone'}
        />
        <div className="min-w-0 flex-1">
          <ThreadTitle
            identity={identity}
            slot={slot}
            onOpen={onOpen}
            wrap={wrapTitle}
          />
        </div>
        {aside === undefined ? null : (
          <span className="flex shrink-0 items-center gap-1">{aside}</span>
        )}
      </div>
      <div
        data-slot={`${slot}-labels`}
        className="flex min-w-0 flex-wrap items-center gap-[5px]">
        {status === null ? null : (
          <ThreadStatusChip
            attention={attention}
            slot={`${slot}-status`}
            className={
              status.flag === 'alone'
                ? DECIDING_CHIP_TONE
                : CHIP_TONE[attention]
            }>
            {status.text}
          </ThreadStatusChip>
        )}
        {status?.flag === 'beside' ? (
          <DecisionLabel slot={`${slot}-flag`} />
        ) : null}
        {identity.agentLabel === null ? null : (
          <ThreadLabelChip
            slot={`${slot}-agent`}
            icon={identity.isTeam ? Users : Bot}
            text={identity.agentLabel}
            title={
              identity.isTeam
                ? `Team ${identity.agentLabel}`
                : `Agent ${identity.agentLabel}`
            }
            yields={false}
            besideFlag={status?.flag === 'beside'}
          />
        )}
        {identity.pullRequest === null ? null : (
          <PullRequestLabel
            pullRequest={identity.pullRequest}
            slot={`${slot}-pull-request`}
          />
        )}
        {identity.boardCard === null ? null : (
          <BoardCardLabel
            card={identity.boardCard}
            slot={`${slot}-board-card`}
          />
        )}
      </div>
    </div>
  );
}

/**
 * One thread as a card — a node of the command center's graph: its head (the
 * status glyph, title and chip line), the manager's note, its latest message,
 * and a footer with when it last moved and its actions. Show chat, Archive and
 * Open in Chats appear on hover and keyboard focus, and always on touch and on
 * the phone column; their room is kept either way. Its title and Show chat turn
 * it into the thread's card on the canvas.
 */
export function ThreadCard({
  runId,
  title,
  status,
  statusText,
  attention,
  glyph = null,
  flag = null,
  project,
  projectColor = null,
  agentLabel,
  isTeam,
  face,
  pullRequest,
  note,
  lastMessage,
  boardCard,
  idleDays,
  lastAt,
  now,
  summary,
  height,
  onOpenInChats,
  onToggleCard,
  onAnswer,
  answerKind = null,
}: ThreadCardProps): React.JSX.Element {
  const preview = previewLine(lastMessage);
  const lines = previewLines(lastMessage);
  const ownHeight = threadCardHeight({ note, lastMessage });
  const archive = useThreadArchive(runId);
  const identity = threadCardIdentity({
    title,
    face,
    pullRequest,
    attention,
    statusText,
    glyph,
    flag,
    agentLabel,
    isTeam,
    boardCard,
    project,
    projectColor,
  });
  return (
    <article
      aria-label={summary ?? title}
      data-slot="thread-card"
      data-status={status}
      data-attention={attention}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-card text-left',
        CARD_HOVER_CLASS,
        attentionGroundVariants({ attention }),
        attention === 'inactive' && 'opacity-[.55]',
      )}
      style={{
        width: THREAD_CARD_WIDTH,
        minHeight: Math.max(ownHeight, height ?? 0),
        padding: `${PAD_Y_PX}px ${PAD_X_PX}px`,
        gap: GAP_PX,
      }}>
      {attention === 'question' ? <AttentionBar inset="card" /> : null}
      <ThreadCardHead
        slot="thread-card"
        identity={identity}
        attention={attention}
        onOpen={onToggleCard}
      />
      {note === null ? null : (
        <p
          data-slot="thread-card-note"
          title={note}
          className="h-5 shrink-0 truncate border-l-2 border-primary/50 pl-2 text-xs leading-5 text-foreground/80 italic">
          {note}
        </p>
      )}
      {lines === 0 ? null : (
        <p
          data-slot="thread-card-message"
          title={preview}
          className={cn(
            'text-[12px] leading-[1.45] text-muted-foreground max-sm:text-[13.5px]',
            lines === 1 ? 'truncate' : 'line-clamp-2',
          )}>
          {preview}
        </p>
      )}
      <ThreadFoot
        slot="thread-card"
        at={lastAt}
        now={now}
        lead={
          idleDays === null ? null : (
            <Moon
              aria-label={`Nobody has touched this thread for ${idleDays} days`}
              data-slot="thread-card-idle"
              className="size-3 shrink-0"
            />
          )
        }>
        <span
          data-slot="thread-card-actions"
          className={cn(
            'flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100',
            PHONE_TOUCH_CLUSTER_CLASS,
          )}>
          <ThreadCardActions
            slot="thread-head"
            title={title}
            onOpen={onToggleCard ?? null}
            onGoTo={onOpenInChats}
            secondary={
              archive === null || attention === 'done'
                ? []
                : [archiveThreadAction(title, archive)]
            }
          />
        </span>
        {archive === null || attention !== 'done' ? null : (
          <ArchiveThreadButton
            slot="thread-card-archive"
            title={title}
            onArchive={archive}
          />
        )}
        {onAnswer === undefined ? null : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-slot="thread-card-answer"
            className={cn(
              'h-[24px] rounded-md px-[10px] max-sm:h-[30px]',
              PHONE_TOUCH_REACH_TALL_CLASS,
            )}
            onClick={(event) => onAnswer(event.currentTarget)}>
            {answerKind === 'approval' ? 'Review' : 'Answer'}
          </Button>
        )}
      </ThreadFoot>
    </article>
  );
}
