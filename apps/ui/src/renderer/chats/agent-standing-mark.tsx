import { cn } from '../components/ui/utils';
import { useSecondNow } from '../components/use-second-tick';
import { type AgentStanding, waitedFor } from './agent-standing';
import { RunStatusIcon, STATUS_GROUND } from './run-status';

/**
 * One line that says what an agent waits for, then its last words: the words
 * ({@link LAST_WORDS}) take what is left and drop whole where that is too little.
 */
export const WAIT_THEN_WORDS =
  'flex h-[1lh] flex-wrap items-center overflow-hidden';
export const LAST_WORDS = 'min-w-[48px] flex-[1_1_0%] truncate';

/** An agent's state as its glyph and words on the ground a thread's own pill stands on. */
export function StandingPill({
  standing,
  className,
}: {
  standing: AgentStanding;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="agent-standing"
      data-state={standing.status}
      className={cn(
        'inline-flex shrink-0 items-center gap-[4px] rounded-full px-[7px] py-px font-medium whitespace-nowrap text-foreground',
        STATUS_GROUND[standing.status],
        className,
      )}>
      <RunStatusIcon status={standing.status} />
      <span data-slot="agent-standing-words">{standing.words}</span>
    </span>
  );
}

/**
 * Whom or what a waiting agent waits for, or what a stalled one fell silent in,
 * and for how long: the name gives way, the time does not. Nothing for an agent
 * that works or has finished.
 */
export function StandingFacts({
  standing,
  className,
  wraps = false,
}: {
  standing: AgentStanding;
  className?: string;
  /** A phone, with no hover, reads the whole of {@link AgentStanding.what}. */
  wraps?: boolean;
}): React.JSX.Element | null {
  const now = useSecondNow(standing.since !== null);
  const spent = waitedFor(standing.since, now);
  if (standing.what === null && spent === null) {
    return null;
  }
  return (
    <span
      data-slot="agent-standing-facts"
      title={[standing.words, standing.what]
        .filter((part) => part !== null)
        .join(': ')}
      className={cn(
        'flex min-w-0 items-center',
        wraps && 'max-sm:items-baseline',
        className,
      )}>
      {standing.what === null ? (
        <span className="shrink-0 tabular-nums">for {spent}</span>
      ) : (
        <>
          <span
            data-slot="agent-standing-what"
            className={cn(
              'min-w-0 truncate',
              wraps && 'max-sm:wrap-anywhere max-sm:whitespace-normal',
            )}>
            {standing.what}
          </span>
          {spent === null ? null : (
            <span className="shrink-0 whitespace-pre tabular-nums">
              {' · '}
              {spent}
            </span>
          )}
        </>
      )}
    </span>
  );
}
