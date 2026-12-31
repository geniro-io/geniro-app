import { useRef, useState } from 'react';

import { useWayBackOf } from '../components/came-from';
import { type AppView, navItem } from '../components/nav-rail';
import { useLatestCallback } from '../components/use-latest-callback';
import { usePhoneBackEntry } from '../components/use-phone-back-entry';
import { useWrittenRef } from '../components/use-written-ref';
import type { ProjectPart } from '../projects/project-detail';
import type { SettingsSection } from '../settings/Settings';
import { SETTINGS_PAGE_BACK_OWNER } from '../settings/settings-sections';
import type { ShownCard } from '../tasks/Tasks';
import type { TeamSection } from '../teams/team-page';
import { useCameFrom } from '../use-came-from';
import type { AppPagesPart } from './use-app-pages';
import type { WindowStatePart } from './use-window-state';

/** What a back arrow calls the item it returns to. */
const ITEM_WORDS: Partial<Record<AppView, string>> = {
  chats: 'the chat',
  agents: 'the agent',
  teams: 'the team',
  projects: 'the project',
  scheduled: 'the schedule',
  knowledge: 'the document',
};

const SETTINGS_BACK_OWNERS = [SETTINGS_PAGE_BACK_OWNER];

/** Going back to where a link was pressed. */
export function useWayAround({
  appPages,
  windowState,
}: {
  appPages: AppPagesPart;
  windowState: WindowStatePart;
}) {
  const {
    view,
    setProjectRequest,
    setBoardProjectRequest,
    openRunId,
    setThreadRequest,
    shownAgentId,
    setAgentRequest,
    setTeamRequest,
    setScheduleRequest,
    setKnowledgeRequest,
    setSettingsSection,
    setView,
    shownProjectId,
    shownScheduleId,
    shownDocumentId,
    settingsSection,
  } = appPages;
  const {
    narrowViewport,
    settingsSectionOpen,
    setSettingsSectionOpen,
    settingsWayBackRef,
  } = windowState;

  /** Leaves the section for the list, or for the screen a link was pressed on — see `usePhoneBackEntry`. */
  const settingsBack = usePhoneBackEntry(
    'settings',
    narrowViewport && view === 'settings' && settingsSectionOpen,
    () => {
      setSettingsSectionOpen(false);
      settingsWayBackRef.current?.go();
    },
    { stackedOwners: SETTINGS_BACK_OWNERS },
  );
  const projectPartRef = useRef<ProjectPart | null>(null);
  const noteProjectPart = useLatestCallback(
    (part: ProjectPart | null): void => {
      projectPartRef.current = part;
    },
    [],
  );
  const teamSectionRef = useRef<TeamSection | null>(null);
  const noteTeamSection = useLatestCallback(
    (section: TeamSection | null): void => {
      teamSectionRef.current = section;
    },
    [],
  );
  const [shownTeamSlug, setShownTeamSlug] = useState<string | null>(null);
  const shownCardRef = useRef<ShownCard | null>(null);
  const noteShownCard = useLatestCallback((card: ShownCard | null): void => {
    shownCardRef.current = card;
  }, []);
  /** Shows again the screen a link was pressed on; an item a page still shows is not opened a second time. */
  const showAgain = useLatestCallback(
    (at: {
      view: AppView;
      id: string | null;
      part: ProjectPart | null;
      teamSection: TeamSection | null;
      card: ShownCard | null;
    }): void => {
      if (at.view === 'projects') {
        setProjectRequest({ projectId: at.id, section: at.part });
      }
      if (at.card !== null && at.card.taskId !== shownCardRef.current?.taskId) {
        const { projectId, taskId, within } = at.card;
        setBoardProjectRequest({ projectId, taskId, within });
      }
      if (at.id !== null) {
        if (at.view === 'chats' && at.id !== openRunId) {
          setThreadRequest(at.id);
        } else if (at.view === 'agents' && at.id !== shownAgentId) {
          setAgentRequest(at.id);
        } else if (at.view === 'teams' && at.id !== shownTeamSlug) {
          setTeamRequest({ slug: at.id, section: at.teamSection });
        } else if (at.view === 'scheduled') {
          setScheduleRequest({ scheduleId: at.id });
        } else if (at.view === 'knowledge') {
          setKnowledgeRequest({ documentId: at.id });
        } else if (at.view === 'settings') {
          setSettingsSection(at.id as SettingsSection);
          setSettingsSectionOpen(true);
        }
      }
      setView(at.view);
    },
    [],
  );
  const {
    cameFrom,
    note: noteJump,
    reset: forgetJumps,
    returnTo,
  } = useCameFrom(() => {
    const shown: Partial<Record<AppView, string | null>> = {
      chats: openRunId,
      agents: shownAgentId,
      teams: shownTeamSlug,
      projects: shownProjectId,
      scheduled: shownScheduleId,
      knowledge: shownDocumentId,
      settings: settingsSectionOpen ? settingsSection : null,
    };
    const card =
      view === 'tasks' || view === 'initiatives' ? shownCardRef.current : null;
    const id = card?.taskId ?? shown[view] ?? null;
    const part = projectPartRef.current;
    const teamSection = teamSectionRef.current;
    const page = navItem(view).label;
    return {
      view,
      id,
      projectId: card?.projectId,
      label:
        card?.label ?? (id === null ? undefined : ITEM_WORDS[view]) ?? page,
      page: card?.name ?? page,
      go: () => showAgain({ view, id, part, teamSection, card }),
    };
  });
  useWrittenRef(
    settingsWayBackRef,
    useWayBackOf(
      cameFrom,
      'settings',
      view === 'settings' && settingsSectionOpen ? settingsSection : null,
    ),
  );

  return {
    forgetJumps,
    noteJump,
    returnTo,
    cameFrom,
    setShownTeamSlug,
    noteShownCard,
    noteProjectPart,
    noteTeamSection,
    projectPartRef,
    settingsBack,
  };
}

export type WayAroundPart = ReturnType<typeof useWayAround>;
