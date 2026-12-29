import { Server } from 'lucide-react';

/** Over the message box of a chat whose machine cannot be asked now: why, and how old what is shown is. */
export function MachineLine({
  children,
}: {
  children: string;
}): React.JSX.Element {
  return (
    <p
      role="status"
      data-slot="machine-line"
      className="m-0 flex min-w-0 items-start gap-[6px] text-[12px]/[16px] text-muted-foreground max-sm:text-[13px]/[18px]">
      <Server aria-hidden="true" className="mt-px size-[14px] shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
