import { CalendarDays } from 'lucide-react';
import { memo } from 'react';

import { CARD_BUTTON_CLASS } from '../components/card-hover';
import { cn } from '../components/ui/utils';
import { DEFAULT_DISPLAY } from './board-display';
import { RowStateMark } from './board-state';
import { dayLabel } from './due-date';
import { PriorityGlyph } from './priority-glyph';
import { taskIdentifier } from './task-identifier';
import {
  CardLabels,
  DueMark,
  EpicProgress,
  ParentPill,
  PILL_CLASS,
  ProjectPill,
} from './task-parts';
import {
  movable,
  shownOf,
  StatusGlyph,
  type TaskRowProps,
  taskWords,
} from './task-row';
import { isClosed } from './task-status';
import { TaskTypeIcon } from './task-type-icon';
import { TrackerChip } from './tracker-chip';

/** A card of the board laid out in columns. */
export const TaskCard = memo(function TaskCard({
  task,
  taskKey,
  project = null,
  state: rowState,
  face = null,
  display = DEFAULT_DISPLAY,
  selected = false,
  dragging = false,
  onOpen,
  onDragStart,
  onDragEnd,
  onKeyDown,
}: TaskRowProps): React.JSX.Element {
  const { has, state } = shownOf(display, rowState);
  const created = dayLabel(task.createdAt);
  const drags = onDragStart !== undefined && movable(task);
  return (
    <button
      type="button"
      data-task-id={task.id}
      data-board-row
      draggable={drags}
      aria-label={taskWords(task, taskKey, rowState, project)}
      onDragStart={
        drags
          ? (event) => {
              event.dataTransfer.setData('text/plain', task.id);
              event.dataTransfer.effectAllowed = 'move';
              onDragStart(task.id);
            }
          : undefined
      }
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task.id)}
      onKeyDown={(event) => onKeyDown?.(event, task.id)}
      className={cn(
        'flex w-full min-w-0 cursor-pointer flex-col gap-[8px] rounded-card bg-card px-[12px] py-[10px] text-left ring-1 ring-border/60',
        CARD_BUTTON_CLASS,
        selected && 'bg-accent',
        dragging && 'fade-but-logo-40',
      )}>
      <span className="flex min-h-[20px] w-full min-w-0 items-center gap-[7px] text-[12.5px] text-hint tabular-nums">
        <TaskTypeIcon type={task.type} />
        {has('id') ? taskIdentifier(taskKey, task.number) : null}
        <span className="ml-auto flex shrink-0">{face}</span>
      </span>
      <span className="flex w-full min-w-0 items-start gap-[7px]">
        <span className="flex h-[18px] shrink-0 items-center">
          <StatusGlyph status={task.status} />
        </span>
        <span
          title={task.title}
          className={cn(
            'line-clamp-2 min-w-0 text-[13px]/[18px] font-medium wrap-anywhere',
            isClosed(task.status) && 'text-muted-foreground',
          )}>
          {task.title}
        </span>
      </span>
      <span className="flex w-full min-w-0 flex-wrap items-center gap-[6px] empty:hidden">
        <RowStateMark state={state} taskKey={taskKey} />
        {!task.tracker ? null : (
          <TrackerChip
            tracker={task.tracker}
            className="max-w-full"
            statusClassName="@max-[760px]/board:hidden"
          />
        )}
        {project === null ? null : <ProjectPill project={project} />}
        {has('priority') ? (
          <span className={cn(PILL_CLASS, 'px-[7px]')}>
            <PriorityGlyph priority={task.priority} showNone />
          </span>
        ) : null}
        <EpicProgress task={task} />
        {has('epic') ? <ParentPill task={task} /> : null}
        {has('labels') ? <CardLabels labels={task.labels} /> : null}
        {has('due') && task.dueDate !== null ? (
          <span className={PILL_CLASS}>
            <CalendarDays className="size-[12px] shrink-0" aria-hidden />
            <DueMark task={task} className="text-[12px]" />
          </span>
        ) : null}
      </span>
      {has('created') && created !== null ? (
        <span className="text-[12px]/[16px] text-hint">Created {created}</span>
      ) : null}
    </button>
  );
});
