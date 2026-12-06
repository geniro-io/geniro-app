import { ArrowUpRight, UsersRound as TeamIcon } from 'lucide-react';

import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/select';
import { TeamPortraitStack } from './team-portrait-stack';
import type { RunConfigSources } from './use-run-config-sources';

/**
 * A project that runs as one agent is offered to run as a team instead: the
 * library's teams in one picker, or the way to the Teams screen when the
 * library has none.
 */
export function ProjectTeamOffer({
  projectName,
  teams,
  onChoose,
  onOpenTeams,
}: {
  projectName: string;
  teams: RunConfigSources['teams'];
  onChoose: (slug: string) => void;
  onOpenTeams?: () => void;
}): React.JSX.Element {
  const none = teams.length === 0;
  return (
    <SettingsPanel>
      <SettingsPanelRow
        label="Run as a team"
        action
        description={
          none
            ? `No teams yet. Make one on Teams, then pick it here for ${projectName}.`
            : `Its members split the work; how the team works in ${projectName} is then set here.`
        }>
        <div data-slot="project-team-offer" className="w-[220px] max-sm:w-full">
          {none ? (
            onOpenTeams === undefined ? null : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                title="Open the Teams screen to make a team"
                onClick={onOpenTeams}>
                Open Teams
                <ArrowUpRight className="size-[14px]" aria-hidden />
              </Button>
            )
          ) : (
            <Select
              value={null}
              placeholder="Choose a team…"
              align="end"
              aria-label={`Choose a team for ${projectName}`}
              title="Run this project's chats, cards and autopilot as a team"
              {...(teams.length > 6
                ? { searchPlaceholder: 'Search teams…' }
                : {})}
              groups={[
                {
                  label: 'Teams',
                  items: teams.map((team) => ({
                    value: team.slug,
                    label: team.name,
                    icon:
                      team.portrait !== undefined &&
                      team.portrait.length > 0 ? (
                        <TeamPortraitStack portrait={team.portrait} />
                      ) : (
                        <TeamIcon />
                      ),
                    ...(team.memberCount === undefined
                      ? {}
                      : {
                          hint:
                            team.memberCount === 1
                              ? '1 member'
                              : `${team.memberCount} members`,
                        }),
                  })),
                },
              ]}
              onValueChange={onChoose}
            />
          )}
        </div>
      </SettingsPanelRow>
    </SettingsPanel>
  );
}
