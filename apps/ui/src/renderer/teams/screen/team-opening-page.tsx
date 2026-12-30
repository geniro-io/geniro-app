import { useReadNow } from '../../components/use-read-now';
import { TeamDeleteMenu } from '../team-delete';
import { TeamOpening } from '../team-page';
import { teamTitleOf } from '../team-title';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamBackEntriesPart } from './use-team-back-entries';
import type { TeamDialogsPart } from './use-team-dialogs';
import type { TeamFactsPart } from './use-team-facts';
import type { TeamLeavingPart } from './use-team-leaving';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';

/** A team that is being read, or that could not be. */
export function TeamOpeningPage({
  teamFile,
  pageState,
  teamFacts,
  loadingParts,
  leavingParts,
  backParts,
  dialogParts,
  opening,
}: {
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  teamFacts: TeamFactsPart;
  loadingParts: TeamLoadingPart;
  leavingParts: TeamLeavingPart;
  backParts: TeamBackEntriesPart;
  dialogParts: TeamDialogsPart;
  opening: NonNullable<TeamPageStatePart['opening']>;
}): React.JSX.Element {
  const { library } = teamFile;
  const { teamDelete } = pageState;
  const { projects, projectColors } = teamFacts;
  const {
    broken,
    changeChat,
    setError,
    refreshList,
    openTeam,
    narrow,
    wayBack,
  } = loadingParts;
  const { goBack, goUp } = leavingParts;
  const { leaveForPhone } = backParts;
  const { deleteDialog } = dialogParts;
  const entries = useReadNow(() => library.get());
  const entry = entries?.find(({ slug }) => slug === opening.slug);
  const base = entries?.find(({ slug }) => slug === entry?.basedOn);
  const project =
    entry === undefined
      ? undefined
      : projects.find(({ id }) => id === entry.projectId);
  return (
    <>
      <TeamOpening
        {...teamTitleOf({
          name: broken?.name ?? entry?.name ?? opening.slug,
          baseName: base?.name ?? null,
          project: project ?? null,
          color: projectColors.get(project?.id ?? ''),
          onOpenBase: () => {
            if (base !== undefined) {
              void openTeam(base.slug);
            }
          },
        })}
        error={opening.error}
        repair={
          broken === undefined
            ? null
            : {
                path: broken.path,
                reason: broken.reason,
                onFixWithChat: broken.nameUsable
                  ? () => void changeChat.open()
                  : null,
                opening: changeChat.opening,
              }
        }
        headerActions={
          broken === undefined ? undefined : (
            <TeamDeleteMenu
              label="Team actions"
              follows={broken.basedOn !== null}
              asking={teamDelete.asking !== null}
              onDelete={() => {
                setError(null);
                void teamDelete.ask({
                  slug: broken.slug,
                  name: broken.name,
                  nameUsable: broken.nameUsable,
                  basedOn:
                    broken.basedOn === null
                      ? null
                      : (base?.name ?? broken.basedOn),
                  project: project?.name ?? null,
                });
              }}
              onDropped={teamDelete.drop}
            />
          )
        }
        onRetry={() => {
          void refreshList();
          void openTeam(opening.slug);
        }}
        onBack={narrow ? leaveForPhone : goBack}
        onUp={goUp}
        cameFrom={wayBack}
      />
      {changeChat.dialogs}
      {deleteDialog}
    </>
  );
}
