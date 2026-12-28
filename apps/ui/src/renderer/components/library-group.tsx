import type React from 'react';

import type { LibraryGroupProject } from '../agents/library-groups';
import { ProjectDot } from '../teams/project-mark';

/** One place of a library: what every project has, under no heading, or one project's own. */
export function LibraryGroup({
  project,
  children,
}: {
  /** Null for what lives in every project. */
  project: LibraryGroupProject | null;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      aria-label={project?.heading ?? 'Every project'}
      data-slot="library-group"
      className="flex min-w-0 flex-col gap-[12px]">
      {project === null ? null : (
        <h3 className="m-0 flex min-w-0 items-center gap-[8px] text-[13px] leading-[18px] font-semibold max-sm:text-[14px]">
          <ProjectDot color={project.color} />
          <span title={project.heading} className="min-w-0 truncate">
            {project.heading}
          </span>
        </h3>
      )}
      {children}
    </section>
  );
}
