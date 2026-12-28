import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import {
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { BoardPanel } from './board-panel';
import { PickList, type PickListProps } from './pick-list';
import { labelDotClass } from './task-labels';

/**
 * The daemon's own bounds (`TASK_LABEL_MAX` / `TASK_LABELS_MAX` in
 * `v1/tasks/tasks.types.ts`), restated here so the field cannot offer what the
 * route would refuse — a 21st label is a red banner, not a validation message.
 */
const LABEL_MAX = 40;
const LABELS_MAX = 20;

/** The labels of a task as a list to pick from: those in use on the board, and a new one. */
export function labelChoice({
  labels,
  suggestions = [],
  onChange,
}: {
  labels: readonly string[];
  /** Every label already in use on this board. */
  suggestions?: readonly string[];
  onChange: (next: string[]) => void;
}): PickListProps {
  const offered = [
    ...suggestions,
    ...labels.filter((label) => !suggestions.includes(label)),
  ];
  const full = labels.length >= LABELS_MAX;
  return {
    multiple: true,
    label: 'Labels',
    placeholder: full ? `${LABELS_MAX} labels at most` : 'Add labels…',
    value: labels,
    onChange,
    sections: [
      {
        label: suggestions.length === 0 ? undefined : 'Used in this project',
        options: offered.map((label) => ({
          value: label,
          label,
          dot: labelDotClass(label),
          disabled: full && !labels.includes(label),
        })),
      },
    ],
    ...(full
      ? {}
      : {
          create: {
            label: (text: string) => `Create label “${text}”`,
            onCreate: (text: string) => onChange([...labels, text]),
            maxLength: LABEL_MAX,
          },
        }),
    empty:
      offered.length === 0 ? 'Type a name to create a label' : 'No matches',
  };
}

/** The pick of labels standing in a panel that is already open. */
export function LabelList(
  props: Parameters<typeof labelChoice>[0],
): React.JSX.Element {
  return <PickList {...labelChoice(props)} />;
}

/** A task's labels as pills and a +; a press on either opens the list. */
export function LabelEditor(
  props: Parameters<typeof labelChoice>[0],
): React.JSX.Element {
  const { labels } = props;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement | null>(null);
  const trigger = {
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': open,
    onClick: () => setOpen((current) => !current),
  };
  return (
    <div
      ref={anchor}
      className="flex min-w-0 flex-wrap items-center gap-[6px] max-sm:gap-[10px]">
      {labels.map((label) => (
        <button
          key={label}
          type="button"
          aria-label={`Label ${label}`}
          {...trigger}
          className={cn(
            'flex h-[24px] max-w-full min-w-0 cursor-pointer items-center gap-[6px] rounded-full border border-border px-[9px] text-[12.5px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent max-sm:h-[34px] max-sm:px-[12px] max-sm:text-[14px]',
            PHONE_TOUCH_REACH_TALL_CLASS,
          )}>
          <span
            className={cn(
              'size-[7px] shrink-0 rounded-full',
              labelDotClass(label),
            )}
            aria-hidden
          />
          <span className="min-w-0 truncate">{label}</span>
        </button>
      ))}
      <Button
        variant="ghost"
        size={labels.length === 0 ? 'sm' : 'icon'}
        aria-label="Add a label"
        title="Add a label"
        {...trigger}
        className={cn(
          PHONE_TOUCH_REACH_CLASS,
          labels.length === 0 && '-ml-[12px] text-hint',
        )}>
        <Plus className="size-[14px]" aria-hidden />
        {labels.length === 0 ? 'Add label' : null}
      </Button>
      <BoardPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={anchor}
        label="Labels"
        align="start"
        className="w-[260px]">
        <LabelList {...props} />
      </BoardPanel>
    </div>
  );
}
