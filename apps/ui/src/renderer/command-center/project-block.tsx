import type { ProfileColor } from '../../shared/contracts';
import { PaletteDot } from '../components/ui/palette-dot';
import { cn } from '../components/ui/utils';

export const NO_PROJECT_NAME = 'No project';

export interface ProjectBlockProps {
  name: string;
  /** The project's colour on the graph, worn as the dot in the header; null for the threads of no project. */
  color: ProfileColor | null;
  threads: number;
  working: number;
}

/** The project's colour dot, name, how many threads it has and how many of them work. */
export function ProjectBlockHeader({
  name,
  color,
  threads,
  working,
  className,
}: ProjectBlockProps & { className?: string }): React.JSX.Element {
  return (
    <div
      data-slot="project-block-header"
      className={cn('flex min-w-0 items-center gap-2', className)}>
      {color === null ? null : <PaletteDot color={color} size="md" />}
      <span className="truncate text-[12.5px] font-semibold text-foreground">
        {name}
      </span>
      <span className="shrink-0 text-[12.5px] whitespace-nowrap text-hint tabular-nums">
        {threads} {threads === 1 ? 'thread' : 'threads'}
        {working > 0 ? ` · ${working} working` : ''}
      </span>
    </div>
  );
}

/** One project's threads on the command center's canvas: a tonal panel headed by the project's name. */
export function ProjectBlock({
  headerClassName,
  ...props
}: ProjectBlockProps & {
  /** Added to the header strip, which a movable block is dragged by. */
  headerClassName?: string;
}): React.JSX.Element {
  return (
    <section
      aria-label={`Project ${props.name}`}
      data-slot="project-block"
      data-color={props.color ?? undefined}
      className="size-full rounded-[14px] bg-sidebar">
      <ProjectBlockHeader
        {...props}
        className={cn('h-[38px] px-3', headerClassName)}
      />
    </section>
  );
}
