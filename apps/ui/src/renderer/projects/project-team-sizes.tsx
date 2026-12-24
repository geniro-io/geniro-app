import { SettingsGroup } from '../components/settings-group';
import { LiveTeamInstructionSizes } from '../teams/live-instruction-sizes';
import { memberLabels } from '../teams/member-pick';
import type { ProjectTeamScopeState } from './project-team-scope';

/** What each member of the project's default team carries here, its differences included. */
export function ProjectTeamSizes({
  scope,
}: {
  scope: ProjectTeamScopeState;
}): React.JSX.Element | null {
  const { team, overlay } = scope;
  if (team === null || overlay.overlay === null) {
    return null;
  }
  return (
    <SettingsGroup
      title={`In ${team.name}`}
      description="What each member’s every turn carries here, this project’s changes included.">
      <div data-slot="project-team-sizes">
        <LiveTeamInstructionSizes
          sizes={scope.instructionSizes}
          members={team.members}
          labels={memberLabels(team.members)}
          blocks={[
            ...team.instructionBlocks,
            ...(overlay.overlay.instructionBlocks ?? []).map((block) => ({
              id: scope.overlaySizeId(block.id),
              title: block.title,
            })),
          ]}
        />
      </div>
    </SettingsGroup>
  );
}
