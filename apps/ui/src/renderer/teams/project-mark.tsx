import type { ProfileColor } from '../../shared/contracts';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { cn } from '../components/ui/utils';

/** A project's own dot from the app's palette, marking what belongs to that project alone; a hint-coloured one while it has none. */
export function ProjectDot({
  color,
}: {
  color: ProfileColor | null | undefined;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="project-dot"
      className={cn(
        'size-[8px] shrink-0 rounded-full',
        color === null || color === undefined
          ? 'bg-hint'
          : PALETTE_DOT_CLASS[color],
      )}
    />
  );
}
