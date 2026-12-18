import { Fragment, useRef, useState } from 'react';

import { HoverPopover } from '../components/hover-popover';
import { type LiveValue, useLiveValue } from '../components/live-value';
import { ThreadFace } from '../components/thread-face';
import { ThreadHead, type ThreadIdentity } from '../components/thread-head';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { plainPreview } from './brief-text';
import { formatDateTime, formatRelativeTime } from './relative-time';
import { threadStatusPhrase } from './run-status';
import { scriptCallName } from './script-payload';
import {
  CallGlyph,
  MonitorGlyph,
  SubagentGlyph,
  TerminalGlyph,
} from './shelf-glyphs';
import {
  AgentsTile,
  type AgentsTileFace,
  CONTROL_HOVER,
} from './working-card-parts';

/** Work a settled thread still has out: a held turn, background sub-agents, detached commands, monitors. */
export interface WorkingThreadBackground {
  held: boolean;
  subagents: number;
  commands: number;
  monitors: number;
  /** The geniro tools whose results a handed-back script still waits for. */
  scripts?: readonly string[];
}

export interface WorkingThread {
  runId: string;
  /** The thread as its node on the graph shows it. */
  identity: ThreadIdentity;
  status: 'working' | 'monitoring' | 'waiting';
  lastMessage: string | null;
  /** When the thread last moved. */
  lastAt: string;
  background: WorkingThreadBackground;
}

type ThreadStatus = WorkingThread['status'];

const GROUPS: readonly { status: ThreadStatus; title: string; rail: string }[] =
  [
    { status: 'waiting', title: 'Waiting on you', rail: 'border-warning/50' },
    { status: 'working', title: 'Working', rail: 'border-success/50' },
    {
      status: 'monitoring',
      title: threadStatusPhrase({ status: 'monitoring' }),
      rail: 'border-info/50',
    },
  ];

/**
 * Marks the element the panel may rise to: the top of the page's body, under
 * its header. The panel's list never grows past it.
 */
export const WORKING_THREADS_CEILING = 'data-working-threads-ceiling';

const LIST_MAX_PX = 480;
const PANEL_HEAD_PX = 44;
const CEILING_GAP_PX = 8;

export type WorkingThreadsSize = 'default' | 'compact';

/**
 * The pill in the graph's corner stands beside its 44px chat toggle; the manager
 * chat's corner is compact. On a touch screen the compact pill's invisible box
 * grows its press target back to 44px.
 */
const PILL: Record<
  WorkingThreadsSize,
  { trigger: string; tile: 'card' | 'pill'; words: string; touch: string }
> = {
  default: {
    trigger: 'h-[44px] gap-[8px] pr-[12px] pl-[8px]',
    tile: 'card',
    words: 'text-[12.5px] leading-[16px]',
    touch: '',
  },
  compact: {
    trigger: 'h-[32px] gap-[6px] pr-[10px] pl-[4px]',
    tile: 'pill',
    words: 'text-[12px] whitespace-nowrap',
    touch:
      'pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-[6px]',
  },
};

/** A press that lands on a control of its own inside an openable row. */
function pressedOwnControl(event: React.MouseEvent): boolean {
  const control =
    event.target instanceof Element ? event.target.closest('button, a') : null;
  return control !== null && control !== event.currentTarget;
}

function tileFace(thread: WorkingThread): AgentsTileFace {
  return {
    name: thread.identity.agentLabel ?? thread.identity.title,
    colorKey: thread.identity.agentLabel ?? thread.runId,
  };
}

function summaryParts(threads: readonly WorkingThread[]): string[] {
  const count = (status: ThreadStatus): number =>
    threads.filter((thread) => thread.status === status).length;
  const working = count('working');
  const monitoring = count('monitoring');
  const waiting = count('waiting');
  const words: string[] = [];
  if (working > 0) {
    words.push(`${working} working`);
  }
  if (monitoring > 0) {
    words.push(`${monitoring} on a monitor`);
  }
  if (waiting > 0) {
    words.push(`${waiting} waiting on you`);
  }
  return words;
}

function scriptCallsLabel(tools: readonly string[]): string {
  return tools.length === 1
    ? scriptCallName(tools[0]!)
    : plural(tools.length, 'script call', 'script calls');
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** What the thread still has running after its turn, one glyph and count each. */
function ThreadBackground({
  background,
}: {
  background: WorkingThreadBackground;
}): React.JSX.Element | null {
  if (
    !background.held &&
    background.subagents === 0 &&
    background.commands === 0 &&
    background.monitors === 0 &&
    (background.scripts ?? []).length === 0
  ) {
    return null;
  }
  const item = 'inline-flex shrink-0 items-center gap-1';
  return (
    <span data-slot="working-thread-background" className="contents">
      {background.held ? (
        <span data-slot="working-thread-held" className={item}>
          <CallGlyph live className="size-3.5 text-info" />
          Turn held for background work
        </span>
      ) : null}
      {(background.scripts ?? []).length === 0 ? null : (
        <span data-slot="working-thread-scripts" className={item}>
          <CallGlyph live className="size-3.5 text-info" />
          {scriptCallsLabel(background.scripts ?? [])}
        </span>
      )}
      {background.subagents === 0 ? null : (
        <span data-slot="working-thread-subagents" className={item}>
          <SubagentGlyph live className="size-3.5" />
          {plural(background.subagents, 'sub-agent', 'sub-agents')}
        </span>
      )}
      {background.commands === 0 ? null : (
        <span data-slot="working-thread-commands" className={item}>
          <TerminalGlyph live className="size-3.5" />
          {plural(background.commands, 'command', 'commands')}
        </span>
      )}
      {background.monitors === 0 ? null : (
        <span data-slot="working-thread-monitors" className={item}>
          <MonitorGlyph live className="size-3.5" />
          {plural(background.monitors, 'monitor', 'monitors')}
        </span>
      )}
    </span>
  );
}

/** Who works the thread and when it last moved, then what it still has running, on a line of their own. */
function ThreadMeta({
  thread,
  now,
  face,
}: {
  thread: WorkingThread;
  now: number;
  /** The thread's face leads the line, where the row has no face column. */
  face: boolean;
}): React.JSX.Element {
  return (
    <div
      data-slot="working-thread-meta"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      {face ? (
        <ThreadFace
          look={thread.identity.face}
          slot="working-thread-face"
          ringClassName="ring-popover"
          size="sm"
          crewShown={2}
        />
      ) : null}
      <span
        data-slot="working-thread-time"
        title={formatDateTime(thread.lastAt)}
        className="whitespace-nowrap tabular-nums">
        {formatRelativeTime(thread.lastAt, now)}
      </span>
      <ThreadBackground background={thread.background} />
    </div>
  );
}

function ThreadMessage({
  thread,
  rail,
}: {
  thread: WorkingThread;
  rail: string;
}): React.JSX.Element | null {
  const message =
    thread.lastMessage === null ? '' : plainPreview(thread.lastMessage);
  if (message === '') {
    return null;
  }
  return (
    <div
      data-slot="working-thread-rail"
      className={cn('border-l-2 pl-3 max-sm:pl-2', rail)}>
      <span
        data-slot="working-thread-message"
        title={message}
        className="line-clamp-2 text-xs/relaxed text-muted-foreground max-sm:line-clamp-3">
        {message}
      </span>
    </div>
  );
}

function ThreadRow({
  thread,
  rail,
  now,
  phone,
  onOpenThread,
}: {
  thread: WorkingThread;
  rail: string;
  now: number;
  /** A phone-width row gives its text the whole width and draws the face on the meta line. */
  phone: boolean;
  onOpenThread?: (runId: string) => void;
}): React.JSX.Element {
  const open =
    onOpenThread === undefined ? undefined : () => onOpenThread(thread.runId);
  return (
    <div
      data-slot="working-thread-row"
      data-run={thread.runId}
      data-status={thread.status}
      onClick={
        open === undefined
          ? undefined
          : (event) => {
              if (!pressedOwnControl(event)) {
                open();
              }
            }
      }
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg px-2.5 py-2',
        open !== undefined && 'cursor-pointer',
        open !== undefined && CONTROL_HOVER,
      )}>
      <ThreadHead
        identity={thread.identity}
        slot="working-thread"
        onOpen={open}
        ringClassName="ring-popover"
        wrap
        faceSize="sm"
        crewShown={2}
        faceColumnClassName="w-12"
        faceColumn={!phone}
        below={
          <>
            <ThreadMeta thread={thread} now={now} face={phone} />
            <ThreadMessage thread={thread} rail={rail} />
          </>
        }
      />
    </div>
  );
}

/** How tall the list may grow under the panel's head before it reaches the ceiling. */
function listRoom(section: HTMLElement | null): number {
  if (section === null) {
    return LIST_MAX_PX;
  }
  const ceiling = section.closest(`[${WORKING_THREADS_CEILING}]`);
  const top = ceiling === null ? 0 : ceiling.getBoundingClientRect().top;
  const room =
    section.getBoundingClientRect().top - top - PANEL_HEAD_PX - CEILING_GAP_PX;
  return Math.max(120, Math.min(LIST_MAX_PX, room));
}

export function WorkingThreadsCard({
  threads,
  onOpenThread,
  size = 'default',
}: {
  threads: readonly WorkingThread[];
  onOpenThread?: (runId: string) => void;
  size?: WorkingThreadsSize;
}): React.JSX.Element | null {
  const pill = PILL[size];
  const sectionRef = useRef<HTMLElement | null>(null);
  const phone = useNarrowViewport();
  const [opened, setOpened] = useState({ room: LIST_MAX_PX, now: 0 });
  const onOpenChange = useLatestCallback((open: boolean) => {
    if (open) {
      setOpened({ room: listRoom(sectionRef.current), now: Date.now() });
    }
  }, []);
  const lead =
    threads.find((thread) => thread.status === 'working') ?? threads[0];
  if (lead === undefined) {
    return null;
  }
  const parts = summaryParts(threads);
  const summary = parts.join(' · ');
  const anyWorking = threads.some((thread) => thread.status === 'working');
  return (
    <section
      ref={sectionRef}
      data-slot="working-threads-card"
      aria-label="Threads working"
      className="pointer-events-auto relative z-20 flex min-w-0 flex-col rounded-card bg-card shadow-[0_0_0_1px_var(--border),var(--shadow-panel-md)]">
      <HoverPopover
        slot="working-threads-toggle"
        label={`Threads working · ${summary}`}
        panelLabel="Threads working"
        side="top"
        className="min-w-0"
        triggerClassName={cn(
          'group relative min-w-0 rounded-card text-left font-normal',
          CONTROL_HOVER,
          pill.touch,
        )}
        panelClassName="w-[26rem] max-w-[calc(100vw-1rem)] p-0"
        onOpenChange={onOpenChange}
        trigger={
          <span className={cn('flex min-w-0 items-center', pill.trigger)}>
            <span className="flex shrink-0">
              <AgentsTile
                face={tileFace(lead)}
                others={threads.length - 1}
                activity={anyWorking ? 'working' : 'waiting'}
                size={pill.tile}
              />
            </span>
            <span
              data-slot="working-threads-tile-summary"
              className={cn(
                'min-w-0 text-foreground tabular-nums',
                pill.words,
              )}>
              {parts.map((part, at) => (
                <Fragment key={part}>
                  {at === 0 ? null : ' '}
                  <span className="whitespace-nowrap">
                    {at === parts.length - 1 ? part : `${part} ·`}
                  </span>
                </Fragment>
              ))}
            </span>
          </span>
        }>
        <div className="flex flex-col">
          <div className="flex h-11 min-w-0 items-center gap-2 px-3">
            <CallGlyph
              live={anyWorking}
              className={cn('size-3.5 shrink-0', anyWorking && 'text-info')}
            />
            <span className="shrink-0 text-sm font-semibold text-foreground">
              Threads working
            </span>
            <span
              data-slot="working-threads-panel-summary"
              className="min-w-0 truncate text-xs text-muted-foreground">
              {summary}
            </span>
          </div>
          <div
            data-slot="working-threads-list"
            style={{ maxHeight: opened.room }}
            className="flex flex-col gap-2 overflow-y-auto border-t border-border/60 p-1.5">
            {GROUPS.map((group) => {
              const members = threads.filter(
                (thread) => thread.status === group.status,
              );
              return members.length === 0 ? null : (
                <section
                  key={group.status}
                  data-slot="working-threads-group"
                  data-status={group.status}
                  aria-label={group.title}
                  className="flex flex-col gap-0.5">
                  <h3 className="flex items-center gap-1.5 px-2.5 pt-1 pb-0.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                    {group.title}
                    <span className="tabular-nums">{members.length}</span>
                  </h3>
                  {members.map((thread) => (
                    <ThreadRow
                      key={thread.runId}
                      thread={thread}
                      rail={group.rail}
                      phone={phone}
                      now={
                        opened.now === 0
                          ? Date.parse(thread.lastAt)
                          : opened.now
                      }
                      onOpenThread={onOpenThread}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        </div>
      </HoverPopover>
    </section>
  );
}

/**
 * The chat's corner row of working threads, reading them live, so their moves
 * redraw this row alone and never the conversation around it.
 */
export function WorkingThreadsCorner({
  threads,
  onOpenThread,
}: {
  threads: LiveValue<readonly WorkingThread[]>;
  onOpenThread?: (runId: string) => void;
}): React.JSX.Element | null {
  const working = useLiveValue(threads);
  return working.length === 0 ? null : (
    <div data-slot="transcript-corner" className="flex justify-end">
      <WorkingThreadsCard
        threads={working}
        onOpenThread={onOpenThread}
        size="compact"
      />
    </div>
  );
}
