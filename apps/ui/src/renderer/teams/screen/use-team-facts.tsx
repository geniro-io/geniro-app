import { useEffect, useMemo, useState } from 'react';

import { useSavedAgents } from '../../agents/use-saved-agents';
import { SEARCH_DEBOUNCE_MS } from '../../chats/use-chat-search';
import { useProjectColors } from '../../command-center/project-colors';
import {
  useOwnLiveValue,
  useSettledLiveValue,
} from '../../components/live-value';
import { useAppCommitAttribution } from '../../components/use-app-commit-attribution';
import { useAppLessonsMode } from '../../components/use-app-lessons-mode';
import {
  type ProjectTargetRef,
  useProjectRefs,
} from '../../projects/use-projects';
import type { StatsPeriodId } from '../../stats/use-stats';
import type { MemberView } from '../member-sheet';
import { useBasedTeams } from '../team-based';
import { useTeamKnowledge } from '../team-knowledge';
import { parentSectionOf } from '../team-page';
import { useTeamMemories } from '../use-team-memories';
import { useTeamPlaces } from '../use-team-places';
import {
  useTeamFigures,
  useTeamResults,
  useTeamStats,
} from '../use-team-stats';
import { useTeamTriggers } from '../use-team-triggers';
import type { TeamsScreen } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamPageStatePart } from './use-team-page-state';

const NO_PROJECTS: readonly ProjectTargetRef[] = [];

/** What Results opens on. */
const RESULTS_PERIOD: StatsPeriodId = '30d';

/** Figures, documents, places and settings read for the open team. */
export function useTeamFacts({
  screen,
  teamFile,
  pageState,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
}) {
  const { client, active } = screen;
  const { apis, activeSlug, api, started } = teamFile;
  const { selection, section, homeSlug } = pageState;

  const memorySearch = useOwnLiveValue('');
  const memoryQuery = useSettledLiveValue(memorySearch, SEARCH_DEBOUNCE_MS);
  const sheetMemberId = selection?.kind === 'member' ? selection.id : null;
  const [resultsShownFor, setResultsShownFor] = useState<string | null>(null);
  const teamFigures = useTeamFigures(apis, activeSlug, client, active);
  const inResults =
    section === 'stats' ||
    (section !== null && parentSectionOf(section) === 'stats');
  const [pickedPeriod, setPickedPeriod] = useState<{
    slug: string | null;
    period: StatsPeriodId;
  } | null>(null);
  const resultsPeriod =
    pickedPeriod !== null && pickedPeriod.slug === activeSlug
      ? pickedPeriod.period
      : RESULTS_PERIOD;
  const setResultsPeriod = (period: StatsPeriodId): void =>
    setPickedPeriod({ slug: activeSlug, period });
  const teamResults = useTeamResults(
    apis,
    inResults && section !== 'first-read' ? activeSlug : null,
    resultsPeriod,
    client,
    active,
  );
  // The full read holds the daemon for long on a big ledger, so it waits for
  // something on screen that draws it, and is kept once read. An agent's panel
  // on the team's page covers its whole history.
  const wholeShown =
    sheetMemberId !== null && resultsShownFor === sheetMemberId;
  const statsShown =
    wholeShown || section === 'tools' || selection?.kind === 'results';
  const [statsAsked, setStatsAsked] = useState<{
    slug: string | null;
    period: StatsPeriodId | null;
  }>({ slug: null, period: null });
  const statsSlug =
    statsShown || statsAsked.slug === activeSlug ? activeSlug : null;
  const statsPeriod = !statsShown
    ? statsAsked.period
    : wholeShown
      ? null
      : resultsPeriod;
  if (statsAsked.slug !== statsSlug || statsAsked.period !== statsPeriod) {
    setStatsAsked({ slug: statsSlug, period: statsPeriod });
  }
  const teamStats = useTeamStats(
    apis,
    statsSlug,
    statsPeriod,
    client,
    active && statsShown,
  );
  const teamMemories = useTeamMemories(apis, homeSlug, memoryQuery, client);
  const teamKnowledge = useTeamKnowledge(apis, client, homeSlug);
  const teamPlaces = useTeamPlaces(api, activeSlug, active);
  const teamTriggers = useTeamTriggers(
    activeSlug === null ? null : apis,
    client,
  );
  const basedTeams = useBasedTeams(started ? api : null, teamPlaces);
  const savedAgents = useSavedAgents(apis?.agentLibrary ?? null);
  const projects = useProjectRefs(apis, client) ?? NO_PROJECTS;
  const projectColors = useProjectColors(projects);
  useEffect(() => {
    if (section !== 'memory') {
      memorySearch.set('');
    }
  }, [section, memorySearch]);
  const appLessonsMode = useAppLessonsMode();
  const appCommitMarking = useAppCommitAttribution();
  /** The member whose taking out of the team is asked about. */
  const [removing, setRemoving] = useState<string | null>(null);
  const [leadAsked, setLeadAsked] = useState<string | null>(null);
  const memberSelection = selection?.kind === 'member' ? selection : null;
  const backupIndex = memberSelection?.backup?.index;
  const toolsOpen = memberSelection?.mcpOpen === true;
  const sheetView = useMemo(
    (): MemberView | null =>
      backupIndex !== undefined
        ? { name: 'backup', index: backupIndex }
        : toolsOpen
          ? { name: 'tools' }
          : null,
    [backupIndex, toolsOpen],
  );

  return {
    basedTeams,
    setLeadAsked,
    savedAgents,
    projects,
    leadAsked,
    removing,
    teamPlaces,
    teamTriggers,
    teamMemories,
    memoryQuery,
    teamStats,
    teamResults,
    resultsPeriod,
    setResultsPeriod,
    teamFigures,
    projectColors,
    appCommitMarking,
    teamKnowledge,
    memorySearch,
    appLessonsMode,
    memberSelection,
    setResultsShownFor,
    sheetView,
    setRemoving,
    inResults,
  };
}

export type TeamFactsPart = ReturnType<typeof useTeamFacts>;
