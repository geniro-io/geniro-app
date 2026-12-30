import { useRef, useState } from 'react';

import { agentShortName } from '../../agent-identity';
import { useLatestCallback } from '../../components/use-latest-callback';
import {
  type FitAttempt,
  type FitTeam,
  folderWorkerOf,
  newAttempt,
  projectIn,
  startFitting,
  takenFolderText,
  wholeFolder,
} from '../fit-team';
import { FitTeamDialog, type FolderNote } from '../fit-team-dialog';
import { isUnreadable } from '../library-order';
import type { TeamsScreen } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamFactsPart } from './use-team-facts';

const BECOMES_A_PROJECT: FolderNote = {
  text: 'It becomes a project that works with this team.',
  blocked: false,
};

/** The step a team made from the example is followed by: an agent reads the user's code and proposes what the team should know of it. */
export function useTeamFit({
  screen,
  teamFile,
  teamFacts,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  teamFacts: TeamFactsPart;
}) {
  const { onOpenThread } = screen;
  const { apis, activeSlug, capabilities, library } = teamFile;
  const { projects, savedAgents } = teamFacts;
  const [fitting, setFitting] = useState<FitTeam | null>(null);
  const attemptRef = useRef<FitAttempt | null>(null);

  const folderOf = (typed: string): string =>
    wholeFolder(typed, capabilities?.homeFolder ?? null);

  const offerFit = useLatestCallback((team: FitTeam): void => {
    attemptRef.current = null;
    setFitting(team);
  }, []);

  const read = useLatestCallback(
    async (typed: string): Promise<void> => {
      if (fitting === null) {
        return;
      }
      if (apis === null) {
        throw new Error('Geniro is not connected.');
      }
      const folder = folderOf(typed);
      if (attemptRef.current?.folder !== folder) {
        attemptRef.current = newAttempt(folder);
      }
      const runId = await startFitting(apis, fitting, attemptRef.current);
      onOpenThread?.(runId);
      setFitting(null);
    },
    [apis, capabilities, fitting, onOpenThread],
  );

  const noteOf = (typed: string): FolderNote => {
    const project = projectIn(projects, folderOf(typed));
    if (project === null || fitting === null) {
      return BECOMES_A_PROJECT;
    }
    const teams = (library.get() ?? []).flatMap((entry) =>
      isUnreadable(entry) ? [] : [entry],
    );
    const worker = folderWorkerOf(
      project,
      fitting.slug,
      (slug) => teams.find((entry) => entry.slug === slug)?.basedOn ?? null,
    );
    switch (worker) {
      case 'nobody':
        return {
          text: `It is the project ${project.name}, which will work with this team.`,
          blocked: false,
        };
      case 'this-team':
        return {
          text: `It is the project ${project.name}, which works with this team.`,
          blocked: false,
        };
      case 'another':
        return {
          text: takenFolderText(
            project.teamSlug
              ? (teams.find((entry) => entry.slug === project.teamSlug)?.name ??
                  'another team')
              : (savedAgents.agents.find(
                  (agent) => agent.id === project.agentId,
                )?.agent.name ?? 'an agent'),
          ),
          blocked: true,
        };
    }
  };

  const fitDialog =
    fitting === null || fitting.slug !== activeSlug ? null : (
      <FitTeamDialog
        teamName={fitting.name}
        agentName={
          capabilities === null
            ? null
            : agentShortName(capabilities.agents, fitting.agent)
        }
        noteOf={noteOf}
        onRead={read}
        onClose={() => setFitting(null)}
      />
    );

  return { offerFit, fitDialog };
}

export type TeamFitPart = ReturnType<typeof useTeamFit>;
