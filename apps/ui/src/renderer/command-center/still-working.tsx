import { RunStatusIcon, STATUS_GROUND } from '../chats/run-status';
import { cn } from '../components/ui/utils';
import type { StillWorking } from './card-view';

const DECIDE_WORDS = 'decide now or later';
export const DECIDE_LATER = ` — ${DECIDE_WORDS}`;

/** A narrow row's line: what the thread still does, then what is to be decided. */
export function stillLineOf(still: StillWorking, line: string): string {
  return `${still.words} · ${line}`;
}

/** The whole sentence, which on a narrow line breaks after the dash. */
export function StillSentence({
  still,
}: {
  still: StillWorking;
}): React.JSX.Element {
  return (
    <>
      {still.words} — <span className="whitespace-nowrap">{DECIDE_WORDS}</span>
    </>
  );
}

export function StillWorkingNote({
  still,
  slot,
}: {
  still: StillWorking;
  slot: string;
}): React.JSX.Element {
  return (
    <p
      data-slot={slot}
      className={cn(
        'flex items-start gap-[8px] rounded-lg px-[12px] py-[10px] text-[15px] leading-[20px] font-semibold text-foreground',
        STATUS_GROUND[still.status],
      )}>
      <span className="flex h-[20px] shrink-0 items-center">
        <RunStatusIcon status={still.status} className="size-[16px]" />
      </span>
      <span className="min-w-0">
        <StillSentence still={still} />
      </span>
    </p>
  );
}
