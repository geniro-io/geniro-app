import { useHomeSignal } from '../../components/use-home-signal';
import { usePhoneBackEntry } from '../../components/use-phone-back-entry';
import { MEMBER_VIEW_BACK_OWNERS } from '../member-sheet';
import { parentSectionOf, type TeamSection } from '../team-page';
import type { TeamsScreen } from './teams-screen';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamEditsPart } from './use-team-edits';
import type { TeamLeavingPart } from './use-team-leaving';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';

/** The history entries a phone holds for the panel over the page. */
const PANEL_BACK_OWNERS = ['team-member', ...MEMBER_VIEW_BACK_OWNERS] as const;

/** The way back through sections and sheets on a phone. */
export function useTeamBackEntries({
  screen,
  teamFile,
  pageState,
  loadingParts,
  leavingParts,
  editParts,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  leavingParts: TeamLeavingPart;
  editParts: TeamEditsPart;
}) {
  const { active, homeSignal } = screen;
  const { team } = teamFile;
  const {
    opening,
    setSelection,
    setSection,
    setLinkedSection,
    section,
    selection,
  } = pageState;
  const { narrow, leavePrompt } = loadingParts;
  const { goBack, goUp } = leavingParts;
  const { selected, selectedStage } = editParts;

  const leaveForPhone = usePhoneBackEntry(
    'team',
    narrow && active && (team !== null || opening !== null) && !leavePrompt,
    goBack,
    {
      stackedOwners: ['team-section', 'team-subsection', ...PANEL_BACK_OWNERS],
    },
  );
  const openSection = (next: TeamSection | null): void => {
    setSelection(null);
    setSection(next);
    setLinkedSection(null);
  };
  const closeSection = (): void => openSection(null);
  const closeSectionForPhone = usePhoneBackEntry(
    'team-section',
    narrow && active && team !== null && section !== null,
    closeSection,
    { stackedOwners: ['team-subsection', ...PANEL_BACK_OWNERS] },
  );
  const outerSection = section === null ? null : parentSectionOf(section);
  const closeSubsection = (): void => openSection(outerSection);
  const closeSubsectionForPhone = usePhoneBackEntry(
    'team-subsection',
    narrow && active && team !== null && outerSection !== null,
    closeSubsection,
  );
  const closeSheetForPhone = usePhoneBackEntry(
    'team-member',
    narrow &&
      active &&
      (selected !== null ||
        selectedStage !== null ||
        selection?.kind === 'results'),
    () => setSelection(null),
    { stackedOwners: MEMBER_VIEW_BACK_OWNERS },
  );
  useHomeSignal(homeSignal, () => {
    if (team === null && opening === null) {
      return;
    }
    if (narrow) {
      leaveForPhone();
    } else {
      goUp();
    }
  });

  return {
    openSection,
    closeSheetForPhone,
    leaveForPhone,
    closeSectionForPhone,
    closeSection,
    closeSubsectionForPhone,
    closeSubsection,
  };
}

export type TeamBackEntriesPart = ReturnType<typeof useTeamBackEntries>;
