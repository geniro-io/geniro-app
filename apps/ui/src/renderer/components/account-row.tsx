/** One account of an agent app: its colour, its name, one line about it, its own actions at the right. */
export function AccountRow({
  slot,
  lead,
  name,
  line,
  children,
}: {
  slot: string;
  /** The account's colour, in a 24px cell so names line up. */
  lead: React.ReactNode;
  name: React.ReactNode;
  /** Whose account it is, or what is wrong with it. */
  line: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot={slot}
      className="flex min-h-[44px] min-w-0 items-center gap-[6px] py-[4px] max-sm:min-h-[52px]">
      <span className="flex w-[24px] shrink-0 items-center">{lead}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-[1px]">
        {name}
        {line === null ? null : (
          <span className="flex min-w-0 text-[12px]/[16px] text-muted-foreground max-sm:text-[13px]/[18px]">
            {line}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-[4px] max-sm:gap-[12px] max-sm:[&_[data-slot=button][data-size=sm]]:h-touch">
        {children}
      </div>
    </div>
  );
}
