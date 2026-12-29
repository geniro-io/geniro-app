import { TriangleAlert } from 'lucide-react';

import { EventRow } from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { ROW_TEXT_PRESS_CLASS } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { plural } from '../plural';
import type { StoppedCommands } from './commands-stopped';
import { useThreadFlag } from './thread-ui-memory';

/** The commands a restart of Geniro ended, as one line that opens on the whole note. */
export function CommandsStoppedRow({
  stopped,
  message,
  time,
  memoryKey,
}: {
  stopped: StoppedCommands;
  message: string;
  time?: string;
  memoryKey?: string;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, false);
  const words = (
    <>
      <b>Geniro restarted</b> and stopped{' '}
      {plural(stopped.count, 'running command', 'running commands')}
    </>
  );
  const foldable = stopped.commands.length > 0;
  return (
    <div data-slot="commands-stopped" className="flex min-w-0 flex-col">
      <EventRow
        wrapOnPhone
        icon={<TriangleAlert aria-hidden="true" className="text-warning" />}
        time={time === undefined || time === '' ? null : <time>{time}</time>}
        {...(foldable ? {} : { title: message })}>
        {foldable ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn(
              ROW_TEXT_PRESS_CLASS,
              'inline-flex items-center gap-[6px] hover:text-foreground focus-outline max-sm:min-h-touch max-sm:whitespace-normal',
            )}>
            <span className="min-w-0 truncate max-sm:whitespace-normal">
              {words}
            </span>
            <FoldChevron open={open} className="size-3" />
          </button>
        ) : (
          words
        )}
      </EventRow>
      {foldable && open ? (
        <p
          data-slot="commands-stopped-note"
          className="m-0 min-w-0 pl-[22px] text-[12.5px] break-words whitespace-pre-wrap text-muted-foreground max-sm:text-[13px]">
          {message}
        </p>
      ) : null}
    </div>
  );
}
