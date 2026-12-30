import type { ProfileColor } from '../../shared/contracts';
import { ProjectDot } from './project-mark';
import type { FollowingTeam } from './team-page';

/** What a team's page is headed by: its own name, or the project one that follows another is set up for. */
export function teamTitleOf({
  name,
  baseName,
  project,
  color,
  onOpenBase,
}: {
  name: string;
  /** Null for a team of its own. */
  baseName: string | null;
  /** The project it runs in; null for every project, and for one that is gone. */
  project: { name: string } | null;
  color: ProfileColor | undefined;
  onOpenBase: () => void;
}): { title: string; following: FollowingTeam | null } {
  if (baseName === null) {
    return { title: name, following: null };
  }
  const following = { baseName, onOpenBase };
  return project === null
    ? { title: name, following: { ...following, ownName: null } }
    : {
        title: project.name,
        following: {
          ...following,
          lead: <ProjectDot color={color} />,
          ownName: name === `${baseName} · ${project.name}` ? null : name,
        },
      };
}
