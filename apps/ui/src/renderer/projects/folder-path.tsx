import { shortenPath } from '../chats/directory-select';
import { cn } from '../components/ui/utils';

/** How many folder names a project's folder keeps in view; the full path is the tooltip. */
const FOLDER_SEGMENTS = 2;

/** A project's folder as its last two folder names, the whole path in the tooltip. */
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
        'block min-w-0 truncate font-mono text-[12px] text-hint',
        className,
      )}>
      {shortenPath(folder, FOLDER_SEGMENTS)}
    </span>
  );
}
