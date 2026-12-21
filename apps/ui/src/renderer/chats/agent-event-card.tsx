import {
  Activity,
  Ban,
  CircleCheck,
  CircleMinus,
  CirclePlay,
  CircleSlash,
  CircleStop,
  CircleX,
  CornerDownRight,
  Inbox,
  type LucideIcon,
  MessageCircleQuestion,
  Reply,
  RotateCw,
  Send,
  SquareArrowOutUpRight,
} from 'lucide-react';
import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { AgentIdentityContext, agentShortName } from '../agent-identity';
import { AttentionBar } from '../components/attention-bar';
import { watchClampedBody } from '../components/clamp-overflow';
import { CopyableDetails, DetailsToggle } from '../components/error-details';
import {
  bareThreadIdentity,
  ThreadActionButton,
  ThreadHead,
  type ThreadIdentity,
} from '../components/thread-head';
import type {
  ThreadAttention,
  ThreadLabelsView,
} from '../components/thread-labels';
import { AnsiText } from '../components/ui/ansi-text';
import { OptionList } from '../components/ui/option-list';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { WarnPill } from '../components/warn-pill';
import { plural } from '../plural';
import { formatDuration } from '../stats/stats-format';
import { type AgentStanding, isStandingLive } from './agent-standing';
import { BlockShell, type BlockStatus } from './block-shell';
import { RevealCallContext } from './call-block';
import { ClampedMarkdown } from './clamped-markdown';
import type { MonitorEnd, MonitorEntry } from './monitor-payload';
import { useMonitorStillRunning } from './running-monitors-context';
import { StoppedMonitorStrip } from './stopped-monitor-strip';
import { useThreadFlag } from './thread-ui-memory';
import type { TranscriptNodeMeta } from './transcript-payload';

/** What happened between this thread and another one. */
export type ThreadEventKind =
  | 'sent'
  | 'received'
  | 'woken'
  | 'done'
  | 'resumed'
  | 'resumed-waiting'
  | 'resumed-failed';

/** What happened between agents of one run, or with an agent's monitor. */
export type MemberEventKind =
  | 'finished'
  | 'failed'
  | 'cancelled'
  | 'skipped'
  | 'asked'
  | 'answered'
  | 'no-answer'
  | 'message'
  | 'answer'
  | 'monitor-reported'
  | 'monitor-stopped'
  | 'monitor-ended';

export type AgentEventKind = ThreadEventKind | MemberEventKind;

export type EventTone =
  'muted' | 'success' | 'destructive' | 'warning' | 'primary' | 'info';

const ICON_TONE: Record<EventTone, string> = {
  muted: 'text-muted-foreground',
  success: 'text-success',
  destructive: 'text-destructive',
  warning: 'text-warning',
  primary: 'text-primary',
  info: 'text-info',
};

const KIND_META: Record<
  AgentEventKind,
  { icon: LucideIcon; label: string; tone: EventTone }
> = {
  sent: { icon: Send, label: 'Message to', tone: 'muted' },
  received: {
    icon: Inbox,
    label: 'Message from',
    tone: 'muted',
  },
  woken: {
    icon: RotateCw,
    label: 'Woken by a message from',
    tone: 'muted',
  },
  done: { icon: CircleCheck, label: 'Done', tone: 'success' },
  resumed: { icon: CirclePlay, label: 'Working again', tone: 'info' },
  'resumed-waiting': {
    icon: MessageCircleQuestion,
    label: 'Needs you',
    tone: 'warning',
  },
  'resumed-failed': { icon: CircleX, label: 'Failed', tone: 'destructive' },
  finished: {
    icon: CircleCheck,
    label: 'Done',
    tone: 'success',
  },
  failed: {
    icon: CircleX,
    label: 'Failed',
    tone: 'destructive',
  },
  cancelled: {
    icon: CircleSlash,
    label: 'Cancelled',
    tone: 'muted',
  },
  skipped: {
    icon: CircleMinus,
    label: 'Skipped',
    tone: 'muted',
  },
  asked: {
    icon: MessageCircleQuestion,
    label: 'Question from',
    tone: 'warning',
  },
  answered: {
    icon: MessageCircleQuestion,
    label: 'Answered question from',
    tone: 'success',
  },
  'no-answer': {
    icon: Ban,
    label: 'Question from',
    tone: 'destructive',
  },
  message: { icon: Send, label: 'Message to', tone: 'muted' },
  answer: { icon: Reply, label: 'Answer to', tone: 'muted' },
  'monitor-reported': {
    icon: Activity,
    label: 'Monitor reported',
    tone: 'muted',
  },
  'monitor-stopped': {
    icon: CircleStop,
    label: 'Monitor stopped',
    tone: 'muted',
  },
  'monitor-ended': {
    icon: CircleStop,
    label: 'Monitor ended',
    tone: 'destructive',
  },
};

type ThreadStatusView = NonNullable<ThreadLabelsView['status']>;

const CALL_STATUS: Partial<Record<MemberEventKind, ThreadStatusView>> = {
  finished: { attention: 'done', text: 'finished' },
  answered: { attention: 'done', text: 'answered' },
  failed: { attention: 'blocked', text: 'failed' },
  asked: { attention: 'question', text: 'asking' },
  'no-answer': { attention: 'blocked', text: 'no answer' },
};

/**
 * The line every event card opens with: what happened, the short name of what
 * it happened in, who it involved, and whether it waits on the reader. Each
 * part's slot is `slot` followed by what it is.
 */
export function EventLine({
  icon,
  tone,
  label,
  slot,
  handle = null,
  member = null,
  waiting = false,
  headingGivesWay = false,
}: {
  icon: LucideIcon;
  tone: EventTone;
  label: string;
  slot: string;
  handle?: string | null;
  member?: string | null;
  waiting?: boolean;
  headingGivesWay?: boolean;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <p
      className={cn(
        'flex min-w-0 items-center text-[12px] leading-4 text-muted-foreground',
        headingGivesWay ? 'flex-wrap gap-x-1.5 gap-y-0.5' : 'gap-1.5',
      )}>
      <Icon
        aria-hidden="true"
        className={cn('size-3.5 shrink-0', ICON_TONE[tone])}
      />
      <span
        data-slot={`${slot}-label`}
        title={headingGivesWay ? label : undefined}
        className={cn(
          'font-medium',
          headingGivesWay ? 'min-w-0 truncate' : 'shrink-0',
        )}>
        {label}
      </span>
      {handle === null ? null : (
        <span
          data-slot={`${slot}-handle`}
          className="shrink-0 rounded-sm bg-muted px-1 font-mono text-foreground/80">
          {handle}
        </span>
      )}
      {member === null ? null : (
        <span
          data-slot={`${slot}-member`}
          title={member}
          className={cn(
            'min-w-0 truncate',
            // Cut on the label's line down to 6rem, then moved under the label.
            headingGivesWay && 'max-w-max grow basis-24',
          )}>
          · {member}
        </span>
      )}
      {waiting ? (
        <span
          data-slot={`${slot}-waiting`}
          className="ml-auto inline-flex shrink-0">
          <WarnPill>Waiting on you</WarnPill>
        </span>
      ) : null}
    </p>
  );
}

/** What became of the event, in words, at the card's foot. */
export interface EventOutcome {
  text: string;
  tone?: 'muted' | 'destructive';
  /** The whole text behind `text`, opened by a Details press; null or absent when `text` says it all. */
  detail?: string | null;
}

export interface AgentEventCardProps {
  kind: AgentEventKind;
  /** The prefix of every slot the card draws. */
  slot: string;
  identity?: ThreadIdentity;
  /** Drawn in place of the event line and the head: a card folded to one line. */
  line?: React.ReactNode;
  /** Overrides the kind's own label. */
  label?: string;
  handle?: string | null;
  member?: string | null;
  waiting?: boolean;
  onOpen?: () => void;
  headAside?: React.ReactNode;
  /** Heads the card as the command center's node does: the title folds onto two lines and the labels run onto their own. */
  fullHead?: boolean;
  /** Makes the head's pull request label open it — see `ThreadHead`. */
  linkPullRequest?: (url: string, label: React.ReactNode) => React.ReactNode;
  /** Drawn between the head and the text. */
  lead?: React.ReactNode;
  text?: string | null;
  /** Where the text's Show more is remembered within the thread. */
  memoryKey?: string;
  /** Answers a question offered, drawn inert. */
  options?: readonly string[];
  /** Drawn after the text. */
  body?: React.ReactNode;
  actions?: React.ReactNode;
  outcome?: EventOutcome | null;
  /** Drawn last, e.g. the card's time and its actions. */
  foot?: React.ReactNode;
  data?: Record<`data-${string}`, string | undefined>;
}

/**
 * One event, drawn the way the command center draws a thread: the event line,
 * a head with the face and name of whoever it involved, the text on a rail, its
 * actions and what became of it. Reads no context, so every kind of event —
 * between threads, between agents of a run, from a monitor — shares it.
 */
export function AgentEventCard({
  kind,
  slot,
  identity,
  line,
  label,
  handle = null,
  member = null,
  waiting = false,
  onOpen,
  headAside,
  fullHead = false,
  linkPullRequest,
  lead,
  text = null,
  memoryKey,
  options = [],
  body,
  actions,
  outcome = null,
  foot,
  data,
}: AgentEventCardProps): React.JSX.Element {
  const meta = KIND_META[kind];
  const top = line ?? (
    <EventLine
      icon={meta.icon}
      tone={meta.tone}
      label={label ?? meta.label}
      slot={slot}
      handle={handle}
      member={member}
      waiting={waiting}
    />
  );
  return (
    <article
      data-slot={`${slot}-card`}
      data-kind={kind}
      {...data}
      data-needs-you={waiting ? '' : undefined}
      className={cn(
        'relative flex w-full min-w-0 flex-col gap-[6px] overflow-hidden rounded-card bg-card px-[12px] text-[13px]',
        line === undefined ? 'py-[10px]' : 'py-[6px]',
      )}>
      {waiting ? <AttentionBar inset="card" /> : null}
      {actions === undefined || actions === null ? (
        top
      ) : (
        <div
          data-slot={`${slot}-top`}
          className={cn(
            'flex min-w-0 items-center',
            // A folded line's actions drop their words in a card 480px wide or less (the /foot query), and move under the line only when it would keep less than 12rem.
            line === undefined
              ? 'gap-2'
              : '@container/foot flex-wrap gap-x-2 gap-y-1',
          )}>
          <div
            className={cn('min-w-0 flex-1', line !== undefined && 'basis-48')}>
            {top}
          </div>
          <div
            data-slot={`${slot}-actions`}
            className="ml-auto flex shrink-0 items-center gap-1">
            {actions}
          </div>
        </div>
      )}
      {line === undefined && identity !== undefined ? (
        <ThreadHead
          identity={identity}
          slot={slot}
          onOpen={onOpen}
          aside={headAside}
          linkPullRequest={linkPullRequest}
          wrap={fullHead}
          compact={!fullHead}
        />
      ) : null}
      {lead}
      {text === null || text === '' ? null : (
        <div className="border-l-2 border-border py-px pl-[10px]">
          <ClampedMarkdown
            text={text}
            lines={8}
            slot={`${slot}-text`}
            className="text-[13px] text-foreground"
            toggleClassName="text-[12px]"
            memoryKey={memoryKey}
          />
        </div>
      )}
      {options.length === 0 ? null : (
        <OptionList
          options={options}
          selected={[]}
          arity="one"
          inert
          label="Options"
          onPick={() => undefined}
        />
      )}
      {body}
      {outcome === null ? null : (
        <EventOutcomeLine outcome={outcome} slot={slot} memoryKey={memoryKey} />
      )}
      {foot}
    </article>
  );
}

/**
 * What became of an event, at the card's foot: its words held to two lines, and
 * the whole text behind Details when the words leave any of it out or the
 * lines cut them.
 */
function EventOutcomeLine({
  outcome,
  slot,
  memoryKey,
}: {
  outcome: EventOutcome;
  slot: string;
  memoryKey: string | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(
    memoryKey === undefined ? undefined : `${memoryKey}:outcome`,
    false,
  );
  const wordsRef = useRef<HTMLSpanElement | null>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const words = wordsRef.current;
    return words === null ? undefined : watchClampedBody(words, setCut);
  }, [outcome.text]);
  const detail = outcome.detail ?? (cut ? outcome.text : null);
  return (
    <>
      <p
        data-slot={`${slot}-outcome`}
        className={cn(
          'flex min-w-0 items-start gap-1.5 text-xs',
          outcome.tone === 'destructive'
            ? 'text-destructive'
            : 'text-muted-foreground',
          // On a phone Details reaches 40px by padding that overhangs the line by 11px: this keeps its ring inside the card.
          detail !== null && 'max-sm:pb-[3px]',
        )}>
        <CornerDownRight
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0"
        />
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span
            ref={wordsRef}
            data-slot={`${slot}-outcome-words`}
            className="line-clamp-2 min-w-0 break-words">
            {outcome.text}
          </span>
          {detail === null ? null : (
            <DetailsToggle
              inset
              data-slot={`${slot}-outcome-details`}
              open={open}
              onClick={() => setOpen((was) => !was)}
            />
          )}
        </span>
      </p>
      {detail !== null && open ? (
        <div className="min-w-0 pl-5">
          <CopyableDetails
            text={detail}
            slot={`${slot}-outcome-detail`}
            textClassName="text-[12px]"
          />
        </div>
      ) : null}
    </>
  );
}

/** Several events of one row, one under the other. */
export function AgentEventStack({
  children,
  slot = 'agent-event-stack',
}: {
  children: React.ReactNode;
  slot?: string;
}): React.JSX.Element {
  return (
    <div data-slot={slot} className="flex w-full min-w-0 flex-col gap-1.5">
      {children}
    </div>
  );
}

/** A member of the run as its card heads it: its face, its name, its status and its CLI. */
function memberIdentity(
  name: string,
  memberId: string | null,
  meta: TranscriptNodeMeta | undefined,
  agentLabel: string | null,
  status: ThreadStatusView | null,
): ThreadIdentity {
  return {
    ...bareThreadIdentity(name),
    face: {
      kind: 'member',
      name,
      avatar: meta?.avatar ?? null,
      colorKey: memberId ?? name,
    },
    status,
    agentLabel,
  };
}

function OpenCallButton({
  callId,
  open,
}: {
  callId: string;
  open: () => void;
}): React.JSX.Element {
  return (
    <ThreadActionButton
      slot="agent-event-open-call"
      label={`Open ${callId}`}
      title="Show this call in the conversation"
      icon={<SquareArrowOutUpRight aria-hidden="true" />}
      onClick={() => open()}>
      Open call
    </ThreadActionButton>
  );
}

/**
 * Each call's standing now, by the call it was last continued in: a Done card
 * of that call reads it while its agent works on after the call returned.
 */
export const CallStandingsContext = createContext<ReadonlyMap<
  string,
  AgentStanding
> | null>(null);

function standingAttention(standing: AgentStanding): ThreadAttention {
  switch (standing.status) {
    case 'needs-input':
      return 'question';
    case 'stalled':
      return 'blocked';
    default:
      return 'working';
  }
}

export interface MemberEventCardProps {
  kind: MemberEventKind;
  /** The member's name as the row recorded it. */
  name: string;
  memberId: string | null;
  /** What the run knows of the member, when it is one of its team. */
  meta?: TranscriptNodeMeta;
  callId: string | null;
  /** What the event line says after the label. */
  tail?: string | null;
  text?: string | null;
  options?: readonly string[];
  waiting?: boolean;
  outcome?: EventOutcome | null;
  memoryKey?: string;
}

/**
 * An event between agents of one team run — a call finished, failed or asked
 * something, the lead wrote into a call — headed by the member it is about.
 */
export const MemberEventCard = memo(function MemberEventCard({
  kind,
  name,
  memberId,
  meta,
  callId,
  tail = null,
  text = null,
  options = [],
  waiting = false,
  outcome = null,
  memoryKey,
}: MemberEventCardProps): React.JSX.Element {
  const identities = useContext(AgentIdentityContext);
  const reveal = useContext(RevealCallContext);
  const standings = useContext(CallStandingsContext);
  const open = callId === null ? null : (reveal?.(callId) ?? null);
  const agentLabel =
    meta?.agent === null || meta?.agent === undefined
      ? null
      : agentShortName(identities, meta.agent);
  const now =
    kind === 'finished' && callId !== null
      ? (standings?.get(callId) ?? null)
      : null;
  const workingOn = now !== null && isStandingLive(now) ? now : null;
  return (
    <AgentEventCard
      kind={workingOn === null ? kind : 'resumed'}
      slot="agent-event"
      identity={memberIdentity(
        name,
        memberId,
        meta,
        agentLabel,
        workingOn === null
          ? (CALL_STATUS[kind] ?? null)
          : {
              attention: standingAttention(workingOn),
              text: workingOn.words,
              glyph: workingOn.status,
            },
      )}
      handle={callId}
      member={tail}
      waiting={waiting}
      text={text}
      options={options}
      outcome={outcome}
      memoryKey={memoryKey}
      actions={
        callId === null || open === null ? null : (
          <OpenCallButton callId={callId} open={open} />
        )
      }
      data={{
        'data-member': memberId ?? undefined,
        'data-call': callId ?? undefined,
      }}
    />
  );
});

/**
 * A member's event whose report an earlier card already shows, as the event
 * line alone.
 */
export function MemberEventLine({
  kind,
  memberId,
  callId,
  text,
}: {
  kind: MemberEventKind;
  memberId: string | null;
  callId: string;
  /** What the line says after the call's id. */
  text: string;
}): React.JSX.Element {
  const reveal = useContext(RevealCallContext);
  const open = reveal?.(callId) ?? null;
  const meta = KIND_META[kind];
  return (
    <AgentEventCard
      kind={kind}
      slot="agent-event"
      line={
        <EventLine
          icon={meta.icon}
          tone={meta.tone}
          label={meta.label}
          slot="agent-event"
          handle={callId}
          member={text}
        />
      }
      actions={
        open === null ? null : <OpenCallButton callId={callId} open={open} />
      }
      data={{
        'data-member': memberId ?? undefined,
        'data-call': callId,
        'data-repeat': '',
      }}
    />
  );
}

/** How a monitor's command ended, in the words a reader expects. */
export function monitorEndText(end: MonitorEnd): string {
  switch (end.kind) {
    case 'exit':
      return end.code === undefined ? 'exited' : `exit code ${end.code}`;
    case 'signal':
      return end.signal === undefined
        ? 'killed by a signal'
        : `killed by ${end.signal}`;
    case 'timeout':
      return 'timed out';
    case 'stopped':
      return end.by === 'user' ? 'stopped by you' : 'stopped';
    case 'flooded':
      return 'flooded';
    case 'interrupted':
      return 'interrupted';
  }
}

/** An ending the reader should not skim past: the command did not finish cleanly. */
function isBadEnd(end: MonitorEnd): boolean {
  return end.kind === 'exit' ? end.code !== 0 : end.kind !== 'stopped';
}

function monitorKindOf(entry: MonitorEntry, woke: boolean): MemberEventKind {
  if (woke || entry.event === 'batch') {
    return 'monitor-reported';
  }
  return entry.end !== null && isBadEnd(entry.end)
    ? 'monitor-ended'
    : 'monitor-stopped';
}

/** A monitor's state by its ending, as its card's status chip says it. */
export function monitorStatusOf(end: MonitorEnd | null): ThreadStatusView {
  if (end === null) {
    return { attention: 'working', text: 'running' };
  }
  switch (end.kind) {
    case 'exit':
      return end.code === 0
        ? { attention: 'done', text: 'finished' }
        : { attention: 'blocked', text: monitorEndText(end) };
    case 'signal':
      return { attention: 'blocked', text: monitorEndText(end) };
    case 'timeout':
    case 'flooded':
    case 'interrupted':
      return { attention: 'question', text: monitorEndText(end) };
    case 'stopped':
      return { attention: 'quiet', text: monitorEndText(end) };
  }
}

/** What the folded line says after the state: how much it printed. */
export function monitorOutputSize(entry: MonitorEntry): string {
  const count = entry.lines.length + entry.omitted;
  return count === 0 ? 'no output' : plural(count, 'line');
}

const MONITOR_BLOCK_STATUS: Record<ThreadStatusView['attention'], BlockStatus> =
  {
    working: 'running',
    done: 'done',
    blocked: 'error',
    question: 'waiting',
    inactive: 'stopped',
    quiet: 'stopped',
  };

function MonitorMeta({
  entry,
  agent,
}: {
  entry: MonitorEntry;
  agent: string | null;
}): React.JSX.Element {
  return (
    <span className="flex min-w-0 items-center gap-[6px]">
      <span
        data-slot="monitor-event-handle"
        className="shrink-0 rounded-sm bg-muted px-1 font-mono text-[11px] text-foreground/80">
        {entry.id}
      </span>
      {agent === null ? null : (
        <span
          data-slot="monitor-event-member"
          className="max-w-[140px] min-w-0 truncate">
          {agent}
        </span>
      )}
      <span data-slot="monitor-event-size" className="shrink-0 tabular-nums">
        {monitorOutputSize(entry)}
      </span>
    </span>
  );
}

function MonitorDetails({ entry }: { entry: MonitorEntry }): React.JSX.Element {
  const empty = entry.lines.length + entry.omitted === 0;
  return (
    <div
      data-slot="monitor-event-details"
      className="flex min-w-0 flex-col gap-1.5">
      {entry.command === null && entry.timeoutMs === null ? null : (
        <p
          data-slot="monitor-event-command"
          className="flex min-w-0 items-baseline gap-1.5 text-[11px] leading-4 text-muted-foreground">
          {entry.command === null ? null : (
            <span className="min-w-0 font-mono break-all text-foreground/80">
              <span aria-hidden="true" className="select-none">
                ${' '}
              </span>
              {entry.command}
            </span>
          )}
          {entry.timeoutMs === null ? null : (
            <span
              data-slot="monitor-event-timeout"
              className="ml-auto shrink-0">
              timeout {formatDuration(entry.timeoutMs)}
            </span>
          )}
        </p>
      )}
      {empty ? (
        <p
          data-slot="monitor-no-output"
          className="text-xs text-muted-foreground italic">
          No new output
        </p>
      ) : (
        <pre
          data-slot="monitor-output"
          className="max-h-80 w-full overflow-auto rounded-md bg-background px-2.5 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-foreground">
          <AnsiText text={entry.lines.join('\n')} />
          {entry.omitted > 0 ? (
            <span className="block text-muted-foreground">
              … {entry.omitted} more {entry.omitted === 1 ? 'line' : 'lines'}{' '}
              not delivered
            </span>
          ) : null}
        </pre>
      )}
    </div>
  );
}

/**
 * A monitor's batch that started a turn of the agent's own, or its end, folded
 * to one line — the monitor, where it stands, whose it is and how much it
 * printed — that opens onto its command and output.
 */
export function MonitorEventCard({
  entry,
  woke,
  agent,
  memoryKey,
  seq,
}: {
  entry: MonitorEntry;
  /** Whether the batch started a turn of the agent's own. */
  woke: boolean;
  /** The agent the monitor reports to. */
  agent: string | null;
  memoryKey: string;
  /** The row's own seq. */
  seq?: number;
}): React.JSX.Element {
  const kind = monitorKindOf(entry, woke);
  const meta = KIND_META[kind];
  const Icon = meta.icon;
  const narrow = useNarrowViewport();
  const stillRunning = useMonitorStillRunning(entry.id, seq);
  const facts = <MonitorMeta entry={entry} agent={agent} />;
  const status =
    entry.end !== null || stillRunning ? monitorStatusOf(entry.end) : null;
  const tip = [`${meta.label}: ${entry.description}`, entry.command ?? '']
    .filter((part) => part !== '')
    .join('\n');
  return (
    <div
      data-slot="monitor-event-card"
      data-kind={kind}
      data-monitor={entry.id}
      className="min-w-0">
      <BlockShell
        eyebrow={meta.label}
        eyebrowIcon={
          <Icon
            aria-hidden="true"
            className={cn('size-[14px]', ICON_TONE[meta.tone])}
          />
        }
        title={
          <span
            data-slot="monitor-event-title"
            title={status === null ? tip : undefined}>
            {entry.description}
          </span>
        }
        meta={narrow ? undefined : facts}
        // A phone's line has no room for both: the facts take a second one.
        figures={narrow ? facts : undefined}
        figuresAtStart
        status={
          status === null ? undefined : MONITOR_BLOCK_STATUS[status.attention]
        }
        statusTime={
          status === null ? undefined : (
            <span data-slot="monitor-event-status">{status.text}</span>
          )
        }
        statusTitle={tip}
        memoryKey={memoryKey}
        attached={<StoppedMonitorStrip monitorId={entry.id} end={entry.end} />}
        collapsible
        toggleLabel={entry.description}>
        <MonitorDetails entry={entry} />
      </BlockShell>
    </div>
  );
}
