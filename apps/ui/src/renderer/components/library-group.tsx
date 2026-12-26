import type React from 'react';

import type { LibraryGroupProject } from '../agents/library-groups';
import { ProjectDot } from '../teams/project-mark';

/** One place of a library: everything shared, or one project's own. */
export function LibraryGroup({
  project,
  children,
}: {
  /** Null for what lives in every project. */
  project: LibraryGroupProject | null;
  children: React.ReactNode;
}): React.JSX.Element {
  const name = project === null ? 'Every project' : project.name;
  return (
    <section
      aria-label={name}
      data-slot="library-group"
      className="flex min-w-0 flex-col gap-[12px]">
      <h3 className="m-0 flex min-w-0 items-center gap-[8px] text-[13px] leading-[18px] font-semibold max-sm:text-[14px]">
        {project === null ? null : <ProjectDot color={project.color} />}
        <span className="min-w-0 truncate">{name}</span>
        {project === null ? null : (
          <span className="shrink-0 font-normal text-muted-foreground">
            only there
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}
