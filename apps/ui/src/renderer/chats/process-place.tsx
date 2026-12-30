import { cn } from '../components/ui/utils';
import type { GroupPlace } from './process-groups';

/** A folder on one line, cut at its start: the end is what tells two apart. */
export function FolderLine({
  folder,
  className,
}: {
  folder: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="folder-line"
      dir="rtl"
      title={folder}
      className={cn('block min-w-0 truncate text-left', className)}>
      <bdi dir="ltr">{folder}</bdi>
    </span>
  );
}

/** What tells a command's process from another of the same program. */
export function ProcessPlaceLines({
  place: { pid, ports, folder },
  className,
}: {
  place: GroupPlace;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      data-slot="process-place"
      className={cn(
        'flex min-w-0 flex-col text-[12px] text-muted-foreground max-sm:text-[13px]',
        className,
      )}>
      <span className="tabular-nums [overflow-wrap:anywhere]">
        {[`pid ${pid}`, ports].filter((part) => part !== null).join(' · ')}
      </span>
      {folder === null ? null : <FolderLine folder={folder} />}
    </div>
  );
}
