import type { ProfileColor } from '../../shared/contracts';
import { PaletteDot } from '../components/ui/palette-dot';
import { cn } from '../components/ui/utils';
import { SIDE_PRESS_CLASS, SIDE_ROW_CLASS, SideIcon } from './task-side-parts';

/** The project a task or an initiative belongs to: a fact, whose press opens the project's page. */
export interface ProjectFact {
  name: string;
  color: ProfileColor | undefined;
  onOpen: (() => void) | undefined;
}

export function ProjectFactRow({
  project,
  className,
}: {
  project: ProjectFact;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-slot="project-fact"
      aria-label={`Open the project ${project.name}`}
      title={project.name}
      disabled={project.onOpen === undefined}
      onClick={project.onOpen}
      className={cn(SIDE_ROW_CLASS, SIDE_PRESS_CLASS, className)}>
      <SideIcon>
        {project.color === undefined ? null : (
          <PaletteDot color={project.color} size="sm" />
        )}
      </SideIcon>
      <span className="min-w-0 truncate">{project.name}</span>
    </button>
  );
}
