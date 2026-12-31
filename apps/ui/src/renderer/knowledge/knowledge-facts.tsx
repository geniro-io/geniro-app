/** What is worth knowing of a proposed text before it, one line each. */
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

/** One fact: its name and what it is, under the name where the list is narrow. */
export function KnowledgeFact({
  label,
  children,
}: {
  label: React.ReactNode;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-[138px_minmax(0,1fr)] items-start gap-x-[16px] max-sm:grid-cols-1 max-sm:border-border max-sm:py-[10px] max-sm:not-last:border-b @max-[360px]/facts:grid-cols-1">
      <span className="text-muted-foreground max-sm:text-[13px]">{label}</span>
      <div className="min-w-0 text-foreground wrap-anywhere">{children}</div>
    </div>
  );
}
