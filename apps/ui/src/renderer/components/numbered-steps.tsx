import type React from 'react';

/** Steps the user takes in order, each with a number, its words and its one control at the right. */
export function NumberedSteps({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ol
      data-slot="numbered-steps"
      className="m-0 flex min-w-0 flex-1 list-none flex-col gap-[14px] p-0">
      {children}
    </ol>
  );
}

export function NumberedStep({
  number,
  children,
  action,
}: {
  number: number;
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <li className="flex min-w-0 items-start gap-[10px]">
      <span
        aria-hidden="true"
        className="flex size-[20px] shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-medium text-muted-foreground tabular-nums">
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[2px] text-[13px] leading-[20px]">
        {children}
      </div>
      {action === undefined ? null : (
        <div className="flex shrink-0 items-center">{action}</div>
      )}
    </li>
  );
}
