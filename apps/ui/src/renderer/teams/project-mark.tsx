import type { ProfileColor } from '../../shared/contracts';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';

/**
 * A project's name on a neutral tag, led by the project's own dot: marks a
 * value, a row or a label that belongs to that project alone.
 */
export function ProjectTag({
  projectName,
  color,
  children,
  className,
}: {
  projectName: string;
  color: ProfileColor | null | undefined;
  children?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <Tag variant="neutral" className={className}>
      <span
        aria-hidden="true"
        className={cn(
          'size-[6px] shrink-0 rounded-full',
          color === null || color === undefined
            ? 'bg-hint'
            : PALETTE_DOT_CLASS[color],
        )}
      />
      {children ?? projectName}
    </Tag>
  );
}
