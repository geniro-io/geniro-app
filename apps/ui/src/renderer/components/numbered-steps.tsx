import { Check } from 'lucide-react';
import type React from 'react';

import { cn } from './ui/utils';

/** Steps the user takes in order, each with a number, its words and its one control at the right. */
export function NumberedSteps({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <ol
      data-slot="numbered-steps"
      className={cn(
        'm-0 flex min-w-0 flex-1 list-none flex-col gap-[14px] p-0',
        className,
      )}>
      {children}
    </ol>
  );
}

/** Where a step stands among the others: the one to take, taken, or still ahead. */
export type StepState = 'now' | 'done' | 'ahead';

const NUMBER_CLASS: Record<StepState, string> = {
  now: 'bg-primary text-primary-foreground',
  done: 'bg-accent text-success',
  ahead: 'bg-accent text-muted-foreground',
};

export function NumberedStep({
  number,
  children,
  action,
  state,
  scene,
}: {
  number: number;
  children: React.ReactNode;
  action?: React.ReactNode;
  /** Absent where the steps are only read, with nothing to tell which is taken. */
  state?: StepState;
  /** The picture of the step, at its right; under it where the steps are too narrow for both. */
  scene?: React.ReactNode;
}): React.JSX.Element {
  return (
    <li
      aria-current={state === 'now' ? 'step' : undefined}
      data-state={state}
      className={cn(
        'flex min-w-0 items-start gap-[10px]',
        scene !== undefined &&
          'grid grid-cols-[20px_minmax(0,1fr)_270px] @max-[600px]:grid-cols-[20px_minmax(0,1fr)_206px] @max-[440px]:grid-cols-[20px_minmax(0,1fr)]',
      )}>
      <span
        aria-hidden="true"
        className={cn(
          'flex size-[20px] shrink-0 items-center justify-center rounded-full text-[12px] font-medium tabular-nums',
          NUMBER_CLASS[state ?? 'ahead'],
        )}>
        {state === 'done' ? <Check className="size-[14px]" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[2px] text-[13px] leading-[20px]">
        {children}
      </div>
      {action === undefined ? null : (
        <div className="flex shrink-0 items-center">{action}</div>
      )}
      {scene === undefined ? null : (
        <div className="min-w-0 pl-[10px] @max-[600px]:pl-[4px] @max-[440px]:col-start-2 @max-[440px]:pl-0">
          {scene}
        </div>
      )}
    </li>
  );
}
