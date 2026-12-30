import { ErrorText } from '../../components/error-text';
import { FloatingStatusCard } from '../../components/floating-status';
import { SaveState } from '../../components/save-state';
import { Select } from '../../components/ui/select';
import { useReadNow } from '../../components/use-read-now';
import { ChangedElsewhereNotice } from '../changed-elsewhere-notice';
import { HeldProblems } from '../held-problems';
import { memberLabels } from '../member-pick';
import { stagesApart } from '../stage-doc';
import { StagesChangedNotice } from '../stages-changed-notice';
import type { TeamsScreen } from './teams-screen';
import {
  CHANGED_ELSEWHERE,
  stagesOf,
  TeamSaveState,
  withStages,
} from './teams-shared';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamEditsPart } from './use-team-edits';
import type { TeamIssuesPart } from './use-team-issues';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';
import type { TeamReadBackPart } from './use-team-read-back';
import type { TeamSavingPart } from './use-team-saving';

const ELSEWHERE_LABEL = 'Changed elsewhere — your edits are not saved';

const DELETED_LABEL = 'Deleted elsewhere — your edits are not saved';

const SAVE_AS_NEW = 'Save as new team';

/** Save state and the notices over the page. */
export function useTeamBanner({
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
}: {
  screen: TeamsScreen;
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  savingParts: TeamSavingPart;
  readBackParts: TeamReadBackPart;
  editParts: TeamEditsPart;
  issueParts: TeamIssuesPart;
  team: NonNullable<OpenTeamFilePart['team']>;
  opened: NonNullable<TeamPageStatePart['opened']>;
}) {
  const { onOpenThread } = screen;
  const { activeSlug, onDiskRef, metaBeforeRenameRef } = teamFile;
  const {
    stagesAsked,
    deletedCopy,
    staleCopy,
    chatWorking,
    builderChat,
    baseName,
    renameOpen,
  } = pageState;
  const { openTeam, newTeamSave, openGenerationRef, error, notice } =
    loadingParts;
  const { stagesUnsaved, autosave, invalid, stagesHeld, flushTeam, members } =
    savingParts;
  const { readBack, unsavedBesideStages, saveAsNewTeam, settleStages } =
    readBackParts;
  const { editFile, selectedStage, pickLead } = editParts;
  const { noLead, teamWideProblems } = issueParts;

  /** Takes the file as it is now; stages edited here are still asked about. */
  const reloadTeam = (): void => {
    if (activeSlug === null) {
      return;
    }
    const read = onDiskRef.current;
    if (read === null || !stagesUnsaved()) {
      void openTeam(activeSlug);
      return;
    }
    editFile((current) => withStages(read, stagesOf(current)));
    void readBack(CHANGED_ELSEWHERE);
  };
  /** What Edit team compares its fields with: never the values its own refused Save left in the editor. */
  const metaBeforeRename = useReadNow(() => metaBeforeRenameRef.current);
  const savedMeta = metaBeforeRename ?? team;
  const besideStages = useReadNow(
    () => stagesAsked !== null && unsavedBesideStages(),
  );
  const stagesConflict = besideStages ? null : stagesAsked;
  const openGeneration = useReadNow(() => openGenerationRef.current);
  const savingNewTeam = deletedCopy && newTeamSave === openGeneration;
  const teamSaveStateProps: React.ComponentProps<typeof TeamSaveState> = {
    status: autosave.status,
    held:
      staleCopy && activeSlug !== null
        ? stagesConflict === null
          ? 'changed-elsewhere'
          : 'error'
        : chatWorking
          ? 'chat-working'
          : invalid || stagesHeld
            ? 'error'
            : null,
    chatWorkingLabel: 'The builder chat is changing this team',
    elsewhereLabel: deletedCopy ? DELETED_LABEL : ELSEWHERE_LABEL,
    ...(deletedCopy ? { reloadLabel: SAVE_AS_NEW } : {}),
    ...(builderChat.reading === null
      ? {}
      : { onOpenChat: () => onOpenThread?.(builderChat.reading!.id) }),
    onReload: deletedCopy ? () => void saveAsNewTeam() : reloadTeam,
    reloading: savingNewTeam,
    ...(invalid || stagesHeld || stagesConflict !== null
      ? {}
      : { onRetry: () => void flushTeam() }),
  };

  const stale = teamSaveStateProps.held === 'changed-elsewhere';
  const elsewhereNotice: React.ComponentProps<typeof ChangedElsewhereNotice> = {
    label: teamSaveStateProps.elsewhereLabel ?? ELSEWHERE_LABEL,
    onReload: teamSaveStateProps.onReload ?? reloadTeam,
    busy: savingNewTeam,
    ...(deletedCopy ? { action: SAVE_AS_NEW } : {}),
  };
  /** The held state in the words a header under 640px has room for. */
  const compactSaveState = stale ? (
    <SaveState state="error" />
  ) : teamSaveStateProps.held === 'chat-working' ? (
    <TeamSaveState {...teamSaveStateProps} chatWorkingLabel="Chat is working" />
  ) : null;

  const writeHeldReason = chatWorking
    ? 'The chat’s agent is working on this team.'
    : deletedCopy
      ? 'This team was deleted — save it as a new team first.'
      : staleCopy
        ? 'This copy of the team is out of date — reload it first.'
        : invalid
          ? 'This team has problems to fix first.'
          : null;

  const stagesNotice =
    stagesConflict === null ? null : (
      <StagesChangedNotice
        clashes={stagesApart(
          stagesOf(opened),
          stagesOf(stagesConflict.loaded),
          (id) => memberLabels(members).get(id) ?? id,
        )}
        onSaveMine={() => settleStages('mine')}
        onUseTheirs={() => settleStages('theirs')}
      />
    );

  const statuses = (
    <>
      {error && !renameOpen ? (
        <FloatingStatusCard>
          <ErrorText>{error}</ErrorText>
        </FloatingStatusCard>
      ) : null}
      {notice !== null ? (
        <FloatingStatusCard>
          <p
            role="status"
            data-slot="team-notice"
            className="m-0 type-meta break-words text-muted-foreground">
            {notice}
          </p>
        </FloatingStatusCard>
      ) : null}
      {stagesNotice === null || selectedStage !== null ? null : (
        <FloatingStatusCard>{stagesNotice}</FloatingStatusCard>
      )}
      {stale ? (
        <FloatingStatusCard className="@min-[640px]:hidden">
          <ChangedElsewhereNotice {...elsewhereNotice} />
        </FloatingStatusCard>
      ) : null}
    </>
  );
  const banner = (
    <div className="flex flex-col gap-3 empty:hidden">
      {noLead ? (
        <HeldProblems
          heading="This team has no lead"
          problems={[
            {
              key: 'no-lead',
              message: `The lead of ${baseName} is not in this team. It will not start, and nothing here is saved, until someone takes the first message.`,
              level: 'error',
              control: (
                <Select
                  aria-label="Pick the lead"
                  placeholder="Pick the lead"
                  value={null}
                  side="bottom"
                  align="end"
                  groups={[
                    {
                      items: [...memberLabels(members)].map(
                        ([value, label]) => ({ value, label }),
                      ),
                    },
                  ]}
                  onValueChange={pickLead}
                />
              ),
            },
          ]}
          slot="team-no-lead"
          className="rounded-card p-4"
        />
      ) : null}
      <HeldProblems
        problems={teamWideProblems}
        slot="team-problems"
        className="rounded-card p-4"
      />
    </div>
  );

  return {
    teamSaveStateProps,
    stagesNotice,
    stale,
    elsewhereNotice,
    compactSaveState,
    statuses,
    banner,
    writeHeldReason,
    savingNewTeam,
    savedMeta,
  };
}

export type TeamBannerPart = ReturnType<typeof useTeamBanner>;
