import { memo } from 'react';

import { CARD_BUTTON_CLASS } from '../components/card-hover';
import { cn } from '../components/ui/utils';
import { RowStateMark } from './board-state';
import { LoudPriority } from './priority-glyph';
import { taskIdentifier } from './task-identifier';
import { DueMark, LabelMark } from './task-parts';
import { type TaskRowProps, taskWords } from './task-row';
import { isClosed } from './task-status';
import { TaskTypeIcon } from './task-type-icon';

/** A card of the board laid out in columns. */
export const TaskCard = memo(function TaskCard({
  task,
  taskKey,
  state,
  selected = false,
  dragging = false,
  onOpen,
  onDragStart,
  onDragEnd,
  onKeyDown,
}: TaskRowProps): React.JSX.Element {
  const hasFoot = task.labels.length > 0 || task.dueDate !== null;
  return (
    <button
      type="button"
      data-task-id={task.id}
      data-board-row
      draggable={onDragStart !== undefined}
      aria-label={taskWords(task, taskKey, state)}
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', task.id);
        event.dataTransfer.effectAllowed = 'move';
        onDragStart?.(task.id);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task.id)}
      onKeyDown={(event) => onKeyDown?.(event, task.id)}
      className={cn(
        'flex w-full min-w-0 cursor-pointer flex-col gap-[7px] rounded-card bg-card px-[12px] py-[10px] text-left ring-1 ring-border/60',
        CARD_BUTTON_CLASS,
        selected && 'bg-accent',
        dragging && 'opacity-40',
      )}>
      <span className="flex min-h-[20px] w-full min-w-0 items-center gap-[7px]">
        <TaskTypeIcon type={task.type} />
        <span className="shrink-0 font-mono text-[11.5px] text-hint">
          {taskIdentifier(taskKey, task.number)}
        </span>
        <LoudPriority priority={task.priority} />
        <span className="ml-auto flex min-w-0 justify-end">
          <RowStateMark state={state} taskKey={taskKey} />
        </span>
      </span>
      <span
        title={task.title}
        className={cn(
          'line-clamp-3 text-[13px] leading-[18px] font-medium wrap-anywhere',
          isClosed(task.status) && 'text-muted-foreground',
        )}>
        {task.title}
      </span>
      {hasFoot ? (
        <span className="flex min-h-[18px] w-full min-w-0 items-center gap-[10px]">
          <LabelMark labels={task.labels} />
          <DueMark task={task} />
        </span>
      ) : null}
    </button>
  );
});
