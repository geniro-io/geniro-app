import { useReadNow } from '../../components/use-read-now';
import { TeamDeleteMenu } from '../team-delete';
import { TeamOpening } from '../team-page';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamBackEntriesPart } from './use-team-back-entries';
import type { TeamDialogsPart } from './use-team-dialogs';
import type { TeamLeavingPart } from './use-team-leaving';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';

/** A team that is being read, or that could not be. */
export function TeamOpeningPage({
  teamFile,
  pageState,
  loadingParts,
  leavingParts,
  backParts,
  dialogParts,
  opening,
}: {
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  leavingParts: TeamLeavingPart;
  backParts: TeamBackEntriesPart;
  dialogParts: TeamDialogsPart;
  opening: NonNullable<TeamPageStatePart['opening']>;
}): React.JSX.Element {
  const { library } = teamFile;
  const { teamDelete } = pageState;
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
  return (
    <>
      <TeamOpening
        title={
          broken?.name ??
          entries?.find((entry) => entry.slug === opening.slug)?.name ??
          opening.slug
        }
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
              asking={teamDelete.asking !== null}
              onDelete={() => {
                setError(null);
                void teamDelete.ask({
                  slug: broken.slug,
                  name: broken.name,
                  nameUsable: broken.nameUsable,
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
