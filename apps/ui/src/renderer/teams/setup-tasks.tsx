import { TriangleAlert } from 'lucide-react';

import { AccountDot } from '../components/account-dot';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import type { SetupTask, SetupTaskLine } from './setup-task-list';

/** More accounts than this are counted, not listed. */
const LINES_SHOWN = 3;

/** An account and what is wrong on it: on one line the name gives way and a count never does; a phone wraps both. */
function AccountLine({ line }: { line: SetupTaskLine }): React.JSX.Element {
  const { name, color, detail, counted = false } = line;
  if (name === '') {
    return <span className="block wrap-anywhere">{detail}</span>;
  }
  return (
    <span
      title={detail === undefined ? name : `${name} · ${detail}`}
      className="flex min-w-0 items-start gap-[8px]">
      <span className="flex h-[20px] shrink-0 items-center max-sm:h-[21px]">
        <AccountDot color={color} />
      </span>
      <span className="flex min-w-0 max-sm:block max-sm:wrap-anywhere">
        <span className="min-w-0 truncate font-medium text-foreground max-sm:whitespace-normal">
          {name}
        </span>
        {detail === undefined ? null : (
          <span
            className={cn(
              'max-sm:whitespace-normal',
              counted
                ? 'shrink-0 whitespace-nowrap'
                : 'min-w-0 shrink-[2] truncate',
            )}>
            {`\u00a0· ${detail}`}
          </span>
        )}
      </span>
    </span>
  );
}

function Task({ task }: { task: SetupTask }): React.JSX.Element {
  const { level, title, lines, note, fix } = task;
  const shown =
    lines.length > LINES_SHOWN + 1 ? lines.slice(0, LINES_SHOWN) : lines;
  return (
    <div
      data-slot="setup-task"
      data-level={level}
      className="flex min-w-0 flex-col gap-[4px]">
      <div className="flex min-h-control min-w-0 items-center gap-[8px]">
        <TriangleAlert
          aria-hidden="true"
          className={cn(
            'size-[14px] shrink-0',
            level === 'error' ? 'text-destructive' : 'text-attention',
          )}
        />
        <span
          className={cn(
            'min-w-0 flex-1 font-medium wrap-anywhere',
            level === 'error' ? 'text-destructive' : 'text-attention',
          )}>
          {title}
        </span>
        {fix === undefined ? null : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="shrink-0 bg-foreground/9 px-[12px] is-hover:bg-foreground/15 is-hover:shadow-none"
            onClick={fix.run}>
            {fix.label}
          </Button>
        )}
      </div>
      {lines.length === 0 && note === undefined ? null : (
        <div className="flex min-w-0 flex-col gap-[4px] pl-[22px] leading-[20px] text-muted-foreground max-sm:leading-[21px]">
          {shown.map((line) => (
            <AccountLine key={line.key} line={line} />
          ))}
          {shown.length === lines.length ? null : (
            <span className="pl-[16px]">
              and {lines.length - shown.length} more accounts
            </span>
          )}
          {note === undefined ? null : (
            <span className="text-[12px] leading-[18px] max-sm:text-[13px] max-sm:leading-[20px]">
              {note}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** What an agent needs before it runs as it is set up: what stops it in a box of its own, the rest under it. */
export function SetupTasks({
  tasks,
}: {
  tasks: readonly SetupTask[];
}): React.JSX.Element | null {
  const boxes = (['error', 'warning'] as const)
    .map((level) => ({
      level,
      tasks: tasks.filter((task) => task.level === level),
    }))
    .filter((box) => box.tasks.length > 0);
  if (boxes.length === 0) {
    return null;
  }
  return (
    <div
      role="status"
      data-slot="setup-tasks"
      className="flex min-w-0 flex-col gap-[8px] text-[13px] max-sm:text-[15px]">
      {boxes.map((box) => (
        <div
          key={box.level}
          className={cn(
            'flex min-w-0 flex-col gap-[8px] rounded-control px-[12px] py-[8px] [&>*+*]:border-t [&>*+*]:border-foreground/10 [&>*+*]:pt-[8px]',
            box.level === 'error' ? 'bg-destructive-soft' : 'bg-attention-soft',
          )}>
          {box.tasks.map((task) => (
            <Task key={task.key} task={task} />
          ))}
        </div>
      ))}
    </div>
  );
}
