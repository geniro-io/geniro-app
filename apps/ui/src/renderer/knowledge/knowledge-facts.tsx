import { cn } from '../components/ui/utils';

/** What is worth knowing of a document before its text, one line each. */
export function KnowledgeFactList({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="knowledge-facts"
      className="@container/facts flex min-w-0 flex-col gap-[10px] border-b border-border pb-[16px] text-[13px] leading-[20px] max-sm:gap-0 max-sm:pb-0 max-sm:text-[15px] max-sm:leading-[22px]">
      {children}
    </div>
  );
}

/** One fact: its name, what it is, and the control that changes it. Where the list is narrow the value stands under its name, or gives way to its control. */
export function KnowledgeFact({
  label,
  control = null,
  children,
}: {
  label: React.ReactNode;
  control?: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'grid grid-cols-[138px_minmax(0,1fr)_auto] items-start gap-x-[16px] max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:border-border max-sm:py-[10px] max-sm:not-last:border-b @max-[360px]/facts:grid-cols-[minmax(0,1fr)_auto]',
        control !== null && 'max-sm:min-h-[52px] max-sm:items-center',
      )}>
      <span
        className={cn(
          'flex items-center gap-[6px] text-muted-foreground',
          control === null
            ? 'max-sm:col-span-full max-sm:text-[13px] @max-[360px]/facts:col-span-full'
            : 'max-sm:gap-[13px] max-sm:text-foreground',
        )}>
        {label}
      </span>
      <div
        className={cn(
          'min-w-0 text-foreground wrap-anywhere max-sm:col-span-full @max-[360px]/facts:col-span-full',
          control !== null && 'max-sm:hidden @max-[360px]/facts:hidden',
        )}>
        {children}
      </div>
      {control === null ? null : (
        <span className="flex h-[20px] items-center max-sm:h-touch">
          {control}
        </span>
      )}
    </div>
  );
}
