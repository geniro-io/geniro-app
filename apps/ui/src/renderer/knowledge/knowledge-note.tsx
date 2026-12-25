/** A standing note on a screen, with what can be done about it. */
export function KnowledgeNote({
  children,
  action = null,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="status"
      className="type-description flex flex-wrap items-center gap-[12px] rounded-lg bg-card ring-1 ring-border ring-inset px-[12px] py-[10px]">
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {action}
    </div>
  );
}
