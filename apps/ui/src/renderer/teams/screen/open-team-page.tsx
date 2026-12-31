import { Plus } from 'lucide-react';

import { agentShortName } from '../../agent-identity';
import { ExportDialog } from '../../agents/export-dialog';
import { AnalyzeThreadDialog } from '../../chats/analyze-thread-dialog';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { FloatingStatusCard } from '../../components/floating-status';
import { useLiveValueFact } from '../../components/live-value';
import { SideSheetHost } from '../../components/side-sheet';
import { Button } from '../../components/ui/button';
import { DialogTakesBackContext } from '../../components/ui/dialog';
import { useReadNow } from '../../components/use-read-now';
import { currentRunSettings } from '../../run-settings';
import { PeriodControl } from '../../stats/period-control';
import {
  dayRangeTitle,
  dayStart,
  formatPeriodDates,
} from '../../stats/stats-format';
import type { StatsPeriodId } from '../../stats/use-stats';
import { baseReturnsWithout } from '../library-bands';
import { isUnreadable } from '../library-order';
import { LiveTeamPart, memberNamesOf } from '../live-team-part';
import { StagePreviewDialog } from '../stage-preview-dialog';
import { TeamAnalysisChooser } from '../team-analysis-chooser';
import {
  AvailableInDialog,
  MakeIndependentDialog,
  SetUpForProjectDialog,
  type TeamSetUp,
} from '../team-based';
import { defaultMemberAgent } from '../team-doc';
import { withLead } from '../team-file';
import { AddTeamDocument } from '../team-knowledge';
import { TeamMetaDialog } from '../team-meta-dialog';
import { TeamPage } from '../team-page';
import { PeriodReadTrouble } from '../team-period-read';
import { teamTitleOf } from '../team-title';
import { TeamVersionsDialog } from '../team-versions-dialog';
import type { TeamsScreen } from './teams-screen';
import { TeamSaveState } from './teams-shared';
import type { MemberSettingsPart } from './use-member-settings';
import type { OpenTeamFilePart } from './use-open-team-file';
import { useProjectFace } from './use-project-face';
import type { TeamBackEntriesPart } from './use-team-back-entries';
import { useTeamBanner } from './use-team-banner';
import type { TeamChatsPart } from './use-team-chats';
import type { TeamDialogsPart } from './use-team-dialogs';
import type { TeamEditsPart } from './use-team-edits';
import { useTeamFace } from './use-team-face';
import type { TeamFactsPart } from './use-team-facts';
import type { TeamFitPart } from './use-team-fit';
import { useTeamHeader } from './use-team-header';
import { useTeamIssues } from './use-team-issues';
import type { TeamLeavingPart } from './use-team-leaving';
import type { TeamLibraryActionsPart } from './use-team-library-actions';
import type { TeamLoadingPart } from './use-team-loading';
import { useTeamOutline } from './use-team-outline';
import type { TeamPageStatePart } from './use-team-page-state';
import type { TeamReadBackPart } from './use-team-read-back';
import type { TeamSavingPart } from './use-team-saving';
import { useTeamSheet } from './use-team-sheet';

/** Weeks are drawn, so a period shorter than a month says nothing. */
const IMPROVEMENTS_PERIODS: readonly StatsPeriodId[] = ['30d', '90d', 'all'];

function periodDatesOf(
  { from, to }: { from: string; to: string },
  sinceStart: boolean,
): { words: string; title: string } {
  const first = dayStart(from);
  const last = dayStart(to);
  return {
    words: formatPeriodDates(first, last, sinceStart),
    title: dayRangeTitle(first, last),
  };
}

/** The page of one team. */
export function OpenTeamPage({
  screen,
  teamFile,
  pageState,
  teamFacts,
  loadingParts,
  savingParts,
  readBackParts,
  leavingParts,
  chatParts,
  fitParts,
  libraryParts,
  editParts,
  memberParts,
  backParts,
  dialogParts,
  team,
  opened,
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  teamFacts: TeamFactsPart;
  loadingParts: TeamLoadingPart;
  savingParts: TeamSavingPart;
  readBackParts: TeamReadBackPart;
  leavingParts: TeamLeavingPart;
  chatParts: TeamChatsPart;
  fitParts: TeamFitPart;
  libraryParts: TeamLibraryActionsPart;
  editParts: TeamEditsPart;
  memberParts: MemberSettingsPart;
  backParts: TeamBackEntriesPart;
  dialogParts: TeamDialogsPart;
  team: NonNullable<OpenTeamFilePart['team']>;
  opened: NonNullable<TeamPageStatePart['opened']>;
}): React.JSX.Element {
  const issueParts = useTeamIssues({
    screen,
    teamFile,
    pageState,
    teamFacts,
    savingParts,
    editParts,
    memberParts,
    team,
  });
  const headerParts = useTeamHeader({
    teamFile,
    pageState,
    loadingParts,
    chatParts,
    libraryParts,
    projectName:
      teamFacts.projects.find(({ id }) => id === opened.projectId)?.name ??
      null,
    baseReturns: () =>
      baseReturnsWithout(
        opened.slug,
        teamFacts.projects,
        teamFile.library.get() ?? [],
      ),
    backParts,
    team,
  });
  const bannerParts = useTeamBanner({
    screen,
    teamFile,
    pageState,
    loadingParts,
    savingParts,
    readBackParts,
    editParts,
    issueParts,
    team,
    opened,
  });
  const outlineParts = useTeamOutline({
    pageState,
    teamFacts,
    savingParts,
    editParts,
    issueParts,
    opened,
  });
  const { projectFace, shownBlockId } = useProjectFace({
    teamFile,
    pageState,
    teamFacts,
    loadingParts,
    savingParts,
    libraryParts,
    editParts,
    memberParts,
    backParts,
    issueParts,
    headerParts,
    outlineParts,
    opened,
  });
  const faceParts = useTeamFace({
    screen,
    teamFile,
    pageState,
    teamFacts,
    loadingParts,
    savingParts,
    libraryParts,
    editParts,
    memberParts,
    backParts,
    issueParts,
    headerParts,
    outlineParts,
    shownBlockId,
    chatParts,
    team,
    opened,
  });
  const sheetParts = useTeamSheet({
    screen,
    teamFile,
    pageState,
    teamFacts,
    loadingParts,
    savingParts,
    editParts,
    memberParts,
    backParts,
    issueParts,
    bannerParts,
    outlineParts,
    opened,
  });
  const { client, onOpenKnowledge, onOpenAgent, onOpenThread } = screen;
  const { apis, teamStore, activeSlug, api, capabilities, library } = teamFile;
  const setupAgent = useReadNow(() =>
    defaultMemberAgent(capabilities?.agents ?? []),
  );
  const {
    section,
    linkedSection,
    setBasedDialog,
    homeSlug,
    renameOpen,
    renaming,
    staleCopy,
    chatWorking,
    basedOn,
    previewOpen,
    setPreviewOpen,
    setSelection,
    versionsOpen,
    setVersionsOpen,
    versions,
    basedDialog,
    basing,
    independentAsked,
    placeAsked,
    setPlaceAsked,
    baseName,
    setIndependentAsked,
    exporting,
    setExporting,
    analysisChoice,
    setAnalysisChoice,
    setAnalyzeOpen,
    analyzeOpen,
    hasAnalysis,
    cliDetections,
    teamAnalysis,
  } = pageState;
  const {
    inResults,
    resultsPeriod,
    setResultsPeriod,
    teamResults,
    teamStats,
    teamImprovements,
    improvementsPeriod,
    setImprovementsPeriod,
    projects,
    projectsRead,
    projectColors,
    teamPlaces,
    leadAsked,
    setLeadAsked,
    removing,
    setRemoving,
  } = teamFacts;
  const {
    narrow,
    wayBack,
    error,
    changeChat,
    leavePrompt,
    openAfterLeaveRef,
    returningRef,
    setLeavePrompt,
    backToLibrary,
    refreshList,
  } = loadingParts;
  const { stagesHeld, flushTeam, invalid } = savingParts;
  const { restoreVersion, readRestoreReach } = readBackParts;
  const { goBack, goUp, closeRename, renameTeam, openRequested } = leavingParts;
  const { openPickedAnalysis } = chatParts;
  const { createBased, makeIndependent, moveTeam, goToTeam } = libraryParts;
  const { addBlock, addStage, editFile, removeMember, addAgent } = editParts;
  const { memberFixes, recentConfigDirs, configProfiles } = memberParts;
  const {
    leaveForPhone,
    closeSectionForPhone,
    closeSection,
    closeSubsectionForPhone,
    closeSubsection,
  } = backParts;
  const { newAgentDialog, importDialog, deleteDialog } = dialogParts;
  const {
    stages,
    handlerKnown,
    warningStageIds,
    stageProblems,
    leadAskedName,
    leaderless,
    removingName,
    removeWarningOf,
  } = issueParts;
  const { headerActions } = headerParts;
  const {
    teamSaveStateProps,
    compactSaveState,
    statuses,
    banner,
    writeHeldReason,
    elsewhereNotice,
    savingNewTeam,
    savedMeta,
  } = bannerParts;
  const { stageMembers, home, added, kids, placeName } = outlineParts;
  /** The files that follow this team and do not load, as JSON; null until the library is read. */
  const brokenKids = useLiveValueFact(library, (entries) =>
    entries === null
      ? null
      : JSON.stringify(
          entries
            .filter(isUnreadable)
            .filter((entry) => entry.basedOn === activeSlug)
            .map(({ name, projectId }): TeamSetUp => ({ name, projectId })),
        ),
  );
  const setUpRead =
    teamPlaces.failed ||
    (projectsRead.projects === null && projectsRead.error !== null) ||
    (brokenKids === null && error !== null)
      ? 'failed'
      : teamPlaces.places === null ||
          projectsRead.projects === null ||
          brokenKids === null
        ? 'reading'
        : 'ready';
  const { teamFace, sectionContent } = faceParts;
  const leavesOut =
    baseName !== null && removing !== null && !added.has(removing);
  const { sheet } = sheetParts;
  const inImprovements = section === 'improvements';
  /** The pages that cover a period; what agents read first is as it is now. */
  const periodic = inImprovements || (inResults && section !== 'first-read');
  /** The one read the page on screen draws, so its dates and its trouble are those of its figures. */
  const shownRead = inImprovements
    ? teamImprovements
    : section === 'tools'
      ? teamStats
      : teamResults;
  const covered =
    periodic && shownRead.data?.period !== null ? shownRead.data : null;
  const shownDates =
    covered === null
      ? null
      : periodDatesOf(covered.figures, covered.period === 'all');

  return (
    <>
      {memberFixes.dialogs}
      <TeamPage
        {...teamTitleOf({
          name: team.name,
          baseName,
          project: home ?? null,
          color: projectColors.get(home?.id ?? ''),
          onOpenBase: () => {
            if (basedOn !== null) {
              void goToTeam(basedOn);
            }
          },
        })}
        saveState={
          inResults || inImprovements ? (
            <>
              {shownDates === null ? null : (
                <span
                  data-slot="stats-dates"
                  title={shownDates.title}
                  className="type-description whitespace-nowrap text-hint max-sm:hidden">
                  {shownDates.words}
                </span>
              )}
              <TeamSaveState {...teamSaveStateProps} onlyTrouble />
            </>
          ) : compactSaveState === null ? (
            <TeamSaveState {...teamSaveStateProps} />
          ) : (
            <>
              <span className="flex min-w-0 @max-[640px]/page-header:hidden">
                <TeamSaveState {...teamSaveStateProps} />
              </span>
              <span className="hidden min-w-0 @max-[640px]/page-header:flex">
                {compactSaveState}
              </span>
            </>
          )
        }
        statuses={
          <>
            {statuses}
            {periodic ? (
              <FloatingStatusCard>
                <PeriodReadTrouble
                  read={shownRead}
                  period={inImprovements ? improvementsPeriod : resultsPeriod}
                  what={inImprovements ? 'improvements' : 'results'}
                />
              </FloatingStatusCard>
            ) : null}
          </>
        }
        onBack={narrow ? leaveForPhone : goBack}
        onUp={goUp}
        cameFrom={wayBack}
        headerActions={
          section === null ? (
            headerActions
          ) : periodic ? (
            inImprovements ? (
              <PeriodControl
                period={improvementsPeriod}
                onSelect={setImprovementsPeriod}
                periods={IMPROVEMENTS_PERIODS}
              />
            ) : (
              <PeriodControl
                period={resultsPeriod}
                onSelect={setResultsPeriod}
                compact={sheet !== null}
              />
            )
          ) : section === 'instructions' ? (
            <Button type="button" variant="ghost" onClick={addBlock}>
              <Plus aria-hidden="true" />
              <span className="max-sm:sr-only">Add block</span>
            </Button>
          ) : section === 'knowledge' && apis !== null && homeSlug !== null ? (
            <AddTeamDocument
              apis={apis}
              client={client}
              slug={homeSlug}
              onNew={(place) => onOpenKnowledge?.({ place, create: true })}
            />
          ) : null
        }
        section={section}
        sectionLinked={
          !narrow &&
          wayBack !== null &&
          section !== null &&
          section === linkedSection
        }
        onCloseSection={narrow ? closeSectionForPhone : closeSection}
        onCloseSubsection={narrow ? closeSubsectionForPhone : closeSubsection}
        banner={banner}
        sheet={sheet === null ? null : <SideSheetHost>{sheet}</SideSheetHost>}>
        {section !== null
          ? sectionContent(section)
          : basedOn === null
            ? teamFace
            : projectFace}
      </TeamPage>

      <TeamMetaDialog
        open={renameOpen}
        busy={renaming}
        error={renameOpen ? error : null}
        heldReason={writeHeldReason}
        {...(staleCopy && !chatWorking
          ? {
              heldAction: {
                label: elsewhereNotice.action ?? 'Reload',
                busy: savingNewTeam,
                onPress: elsewhereNotice.onReload,
              },
            }
          : {})}
        title={basedOn === null ? 'Edit team' : 'Rename'}
        submitLabel="Save"
        nameOnly={basedOn !== null}
        initial={{
          name: savedMeta.name,
          ...(savedMeta.description?.trim()
            ? { description: savedMeta.description }
            : {}),
        }}
        onClose={closeRename}
        onSubmit={(meta) => void renameTeam(meta)}
      />

      <LiveTeamPart store={teamStore} read={memberNamesOf}>
        {(open) => (
          <StagePreviewDialog
            open={previewOpen}
            stages={stages}
            members={stageMembers(open)}
            triggerMemberId={handlerKnown}
            warningStageIds={warningStageIds}
            errorStageIds={new Set(stageProblems.keys())}
            onOpenStage={(stageId) => {
              setPreviewOpen(false);
              setSelection({ kind: 'stage', id: stageId });
            }}
            onAddStage={() => {
              setPreviewOpen(false);
              addStage();
            }}
            onClose={() => setPreviewOpen(false)}
          />
        )}
      </LiveTeamPart>

      <TeamVersionsDialog
        open={versionsOpen && activeSlug !== null}
        onClose={() => setVersionsOpen(false)}
        teamName={team.name}
        data={versions.data}
        loading={versions.loading}
        error={versions.error}
        onRetry={versions.reload}
        onRestore={restoreVersion}
        readReach={readRestoreReach}
        restoreBlockedReason={
          writeHeldReason ??
          (stagesHeld ? 'A stage is not saved yet. Finish it first.' : null)
        }
      />

      <SetUpForProjectDialog
        open={basedDialog}
        baseName={team.name}
        projects={projects.filter(
          ({ id }) => opened.projectId === null || opened.projectId === id,
        )}
        everyProject={opened.projectId === null}
        setUps={[
          ...kids,
          ...(JSON.parse(brokenKids ?? '[]') as readonly TeamSetUp[]),
        ]}
        read={setUpRead}
        onRetry={() => {
          projectsRead.reload();
          teamPlaces.retry();
          void refreshList();
        }}
        busy={basing}
        error={basedDialog ? error : null}
        onClose={() => setBasedDialog(false)}
        onCreate={(name, projectId) => void createBased(name, projectId)}
      />
      <AvailableInDialog
        open={placeAsked}
        projectId={opened.projectId}
        projects={projects}
        onClose={() => setPlaceAsked(false)}
        onMove={(projectId) => {
          setPlaceAsked(false);
          void moveTeam(projectId);
        }}
      />
      <MakeIndependentDialog
        open={independentAsked}
        name={
          placeName === team.name ? team.name : `${baseName} in ${placeName}`
        }
        baseName={baseName ?? ''}
        projectName={home?.name ?? null}
        busy={basing}
        error={independentAsked ? error : null}
        onCancel={() => setIndependentAsked(false)}
        onConfirm={() => void makeIndependent()}
      />
      <ConfirmDialog
        open={leadAsked !== null}
        title={`Make ${leadAskedName} the lead?`}
        confirmLabel="Make the lead"
        busyLabel="Making the lead…"
        confirmVariant="default"
        onCancel={() => setLeadAsked(null)}
        onConfirm={() => {
          if (leadAsked !== null) {
            editFile((current) => withLead(current, leadAsked));
          }
          setLeadAsked(null);
        }}>
        <p>
          {`${leadAskedName} is not in ${leaderless.join(', ')}. ${
            leaderless.length === 1
              ? 'That team will have no lead and will not start until you pick one on its page.'
              : 'Those teams will have no lead and will not start until you pick one on their pages.'
          }`}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={removing !== null}
        title={
          leavesOut
            ? `Leave ${removingName} out in ${placeName}?`
            : `Take ${removingName} out of the team?`
        }
        confirmLabel={leavesOut ? 'Leave out' : 'Take out'}
        busyLabel={leavesOut ? 'Leaving out…' : 'Taking out…'}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing !== null) {
            removeMember(removing);
          }
          setRemoving(null);
        }}>
        <p>
          {leavesOut
            ? `${baseName} keeps it everywhere else.`
            : 'The agent itself stays in your list.'}
          {removing === null ? '' : ` ${removeWarningOf(removing) ?? ''}`}
        </p>
      </ConfirmDialog>
      {!exporting || apis === null || activeSlug === null ? null : (
        <ExportDialog
          api={apis.libraryExchange}
          teams={apis.teams}
          target={{ kind: 'team', id: activeSlug, name: team.name }}
          onClose={() => setExporting(false)}
        />
      )}
      {newAgentDialog((wire) => {
        addAgent(wire);
        const agentId = wire.id;
        void flushTeam().then((written) => {
          if (written) {
            onOpenAgent?.(agentId);
          }
        });
      })}
      {importDialog}

      {changeChat.dialogs}
      {activeSlug === null || apis === null ? null : (
        <>
          <TeamAnalysisChooser
            teamName={team.name}
            analyses={analysisChoice}
            onClose={() => setAnalysisChoice(null)}
            onOpen={(summary) => void openPickedAnalysis(summary)}
            onNew={() => {
              setAnalysisChoice(null);
              setAnalyzeOpen(true);
            }}
          />
          <AnalyzeThreadDialog
            subject={
              analyzeOpen && api !== null
                ? { kind: 'team', slug: activeSlug, name: team.name, api }
                : null
            }
            replaces={hasAnalysis}
            agentLabelOf={(kind) =>
              agentShortName(capabilities?.agents ?? [], kind)
            }
            sourceLabel={team.name}
            chatApi={apis.chats}
            agentsApi={apis.agents}
            cliDetections={cliDetections}
            composerSetup={{
              agent: setupAgent,
              configDir: null,
              model: null,
              effort: null,
              contextWindow: null,
              autoCompactPercent: null,
              modelParameters: {},
              approval: null,
            }}
            recentConfigDirsFor={(kind) => recentConfigDirs[kind] ?? []}
            configProfilesFor={(kind) =>
              configProfiles.filter((profile) => profile.agent === kind)
            }
            configDirReasonFor={(kind) =>
              capabilities
                ? capabilities.configDirs.find((row) => row.agent === kind)
                    ?.unavailableReason
                : undefined
            }
            approvalCapabilityFor={(kind) =>
              capabilities?.approvals.find((row) => row.agent === kind)
            }
            runSettings={currentRunSettings}
            onClose={() => setAnalyzeOpen(false)}
            onStarted={(run) => {
              setAnalyzeOpen(false);
              teamAnalysis.refresh();
              onOpenThread?.(run.id);
            }}
          />
        </>
      )}

      {deleteDialog}
      {fitParts.fitDialog}

      <DialogTakesBackContext.Provider value={false}>
        <ConfirmDialog
          open={leavePrompt}
          error={leavePrompt ? error : null}
          title="Leave without saving?"
          confirmLabel="Discard changes"
          busyLabel="Leaving…"
          onCancel={() => {
            openAfterLeaveRef.current = null;
            returningRef.current = false;
            setLeavePrompt(false);
          }}
          onConfirm={() => {
            backToLibrary();
            const asked = openAfterLeaveRef.current;
            openAfterLeaveRef.current = null;
            if (asked !== null) {
              void openRequested(asked);
            }
          }}>
          <p>
            {chatWorking
              ? 'The chat agent is still editing this team, so your changes are held back until its turn ends.'
              : stagesHeld
                ? 'A stage cannot be saved yet, so the team keeps working with the last saved stages.'
                : invalid
                  ? 'This team has problems the save would refuse, so your latest changes are held back until they are fixed.'
                  : 'Your latest changes could not be saved.'}{' '}
            Leaving now discards them.
          </p>
        </ConfirmDialog>
      </DialogTakesBackContext.Provider>
    </>
  );
}
