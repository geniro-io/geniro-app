import { cn } from '../components/ui/utils';

/**
 * The folder in full, cut at its start: the end, the folder's own name, stays
 * in view. The text is bidi-isolated LTR inside an RTL block, which puts the
 * ellipsis at the left and keeps the path selectable.
 */
export function FolderPath({
  folder,
  className,
}: {
  folder: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="project-folder"
      title={folder}
      className={cn(
        'block min-w-0 truncate text-left font-mono text-[12px] text-hint [direction:rtl]',
        className,
      )}>
      <bdi dir="ltr">{folder}</bdi>
    </span>
  );
}
