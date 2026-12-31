import { MemberAvatar } from '../components/member-avatar';
import { StatusDot, type StatusTone } from '../components/status-dot';
import { cn } from '../components/ui/utils';
import { useSecondNow } from '../components/use-second-tick';
import { StandingFacts, StandingPill } from './agent-standing-mark';
import { callClockTitle, useCallClockMs } from './call-clock';
import { formatElapsed } from './live-row';
import type { RunStatusKind } from './run-status';
import { formatDuration } from './turn-duration';
import type { WorkingAgentRow } from './working-agents';

const RAIL: Partial<Record<RunStatusKind, string>> = {
  running: 'border-info/50',
  held: 'border-info/30',
  monitoring: 'border-info/30',
  'needs-input': 'border-attention/50',
  stalled: 'border-attention/50',
  failed: 'border-destructive/50',
};

const DOT: Partial<
  Record<RunStatusKind, { tone: StatusTone; hollow?: boolean }>
> = {
  running: { tone: 'info' },
  held: { tone: 'info', hollow: true },
  monitoring: { tone: 'info', hollow: true },
  queued: { tone: 'unknown', hollow: true },
  'needs-input': { tone: 'warn' },
  stalled: { tone: 'warn' },
  failed: { tone: 'bad' },
};

/** The colour of the line a conversation's messages hang on. */
export function workingAgentRailClass(status: RunStatusKind): string {
  return RAIL[status] ?? 'border-border';
}

/** A message's dot on that line, in the agent's state. */
export function WorkingAgentStateDot({
  status,
  className,
}: {
  status: RunStatusKind;
  className?: string;
}): React.JSX.Element {
  const { tone, hollow = false } = DOT[status] ?? { tone: 'unknown' as const };
  return (
    <StatusDot
      tone={tone}
      className={cn(
        'size-1.5 shrink-0',
        hollow && 'border border-muted-foreground bg-transparent',
        className,
      )}
    />
  );
}

/**
 * The daemon's clock for the conversation, the one its card reads; only a live
 * call the daemon has no clock for yet is timed from its own start.
 */
function WorkingAgentElapsed({
  row,
}: {
  row: WorkingAgentRow;
}): React.JSX.Element | null {
  const live = row.open;
  const clockMs = useCallClockMs(row.clocks, live);
  const now = useSecondNow(live && clockMs === null);
  const ms =
    clockMs ?? (live && row.startedAt !== null ? now - row.startedAt : null);
  return ms === null || ms <= 0 ? null : (
    <span
      data-slot="working-agent-elapsed"
      title={callClockTitle(ms, live)}
      className="ml-auto shrink-0 text-xs max-sm:text-[13px] text-foreground/80 tabular-nums">
      {live ? formatElapsed(ms) : formatDuration(ms)}
    </span>
  );
}

/** What the agent is doing, in its colour, and who asked for it. */
function WorkingAgentStateLine({
  row,
}: {
  row: WorkingAgentRow;
}): React.JSX.Element {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[12px] max-sm:text-[13px] text-muted-foreground">
      <StandingPill standing={row.standing} />
      {row.caller === null ? null : (
        <span className="truncate">from {row.caller}</span>
      )}
    </span>
  );
}

/** One current run under its agent's name: where it stands, for how long, and what for. */
export function WorkingAgentRunFacts({
  row,
}: {
  row: WorkingAgentRow;
}): React.JSX.Element {
  return (
    <div
      data-slot="working-agent-run"
      className="flex min-w-0 flex-col gap-1.5">
      <span className="flex min-w-0 items-center gap-2">
        <WorkingAgentStateLine row={row} />
        <WorkingAgentElapsed row={row} />
      </span>
      <StandingFacts
        standing={row.standing}
        className="text-[12px] max-sm:text-[13px]"
      />
      {row.title === null ? null : (
        <span
          data-slot="working-agent-run-title"
          className="line-clamp-2 text-[13px] leading-snug font-medium break-words text-foreground">
          {row.title}
        </span>
      )}
    </div>
  );
}

/** What the conversation was asked to do, the line the eye goes to under its head. */
export function WorkingAgentTitle({
  row,
}: {
  row: WorkingAgentRow;
}): React.JSX.Element | null {
  return row.title === null ? null : (
    <span
      data-slot="working-agent-title"
      className="line-clamp-2 text-[13px] leading-snug font-medium break-words text-foreground">
      {row.title}
    </span>
  );
}

/** Who was called, for how long, where the call stands and who asked: the face holds both lines. */
export function WorkingAgentHead({
  row,
  facts = true,
}: {
  row: WorkingAgentRow;
  /** False where the conversation under it says what the agent waits for. */
  facts?: boolean;
}): React.JSX.Element {
  return (
    <span
      data-slot="working-agent-head"
      className="flex w-full min-w-0 items-center gap-2.5">
      <MemberAvatar
        name={row.callee}
        colorKey={row.calleeKey}
        avatar={row.calleeAvatar}
        size={40}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-foreground">
            {row.callee}
          </span>
          {row.departure === null ? null : (
            <span
              data-slot="working-agent-departure"
              className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-[12px] max-sm:text-[13px] text-muted-foreground">
              {row.departure}
            </span>
          )}
          <WorkingAgentElapsed row={row} />
        </span>
        <WorkingAgentStateLine row={row} />
        {facts ? (
          <StandingFacts
            standing={row.standing}
            className="text-[12px] max-sm:text-[13px]"
          />
        ) : null}
      </span>
    </span>
  );
}
