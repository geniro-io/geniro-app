import { MessagesSquare, MoreHorizontal, Pencil, Sparkles } from 'lucide-react';

import { ActionMenu } from '../../components/action-menu';
import { Button } from '../../components/ui/button';
import { cn } from '../../components/ui/utils';
import type { OpenTeamFilePart } from './use-open-team-file';
import type { TeamBackEntriesPart } from './use-team-back-entries';
import type { TeamChatsPart } from './use-team-chats';
import type { TeamLibraryActionsPart } from './use-team-library-actions';
import type { TeamLoadingPart } from './use-team-loading';
import type { TeamPageStatePart } from './use-team-page-state';

/** The actions in the header. */
export function useTeamHeader({
  teamFile,
  pageState,
  loadingParts,
  chatParts,
  libraryParts,
  projectName,
  baseReturns,
  backParts,
  team,
}: {
  teamFile: OpenTeamFilePart;
  pageState: TeamPageStatePart;
  loadingParts: TeamLoadingPart;
  chatParts: TeamChatsPart;
  libraryParts: TeamLibraryActionsPart;
  /** The one project the team runs in. */
  projectName: string | null;
  /** Whether that project goes back to the team it follows once it is deleted. */
  baseReturns: () => boolean;
  backParts: TeamBackEntriesPart;
  team: NonNullable<OpenTeamFilePart['team']>;
}) {
  const { activeSlug } = teamFile;
  const {
    basedOn,
    baseName,
    chatAwaiting,
    moreRef,
    moreOpen,
    teamDelete,
    setMoreOpen,
    setBasedDialog,
    setPlaceAsked,
    setIndependentAsked,
    setPreviewOpen,
    setRenameOpen,
  } = pageState;
  const { changeChat, narrow, setError } = loadingParts;
  const { builderActions } = chatParts;
  const { openOwnOrBase, exportTeam, goToTeam } = libraryParts;
  const { openSection } = backParts;

  const improveLabel =
    baseName === null
      ? 'Improve from past chats'
      : `Improve ${baseName} from past chats`;
  /** In the header, or 44px in the body of a phone's page. */
  const improveButton = (touch: boolean): React.JSX.Element => (
    <Button
      type="button"
      variant="secondary"
      size={touch ? 'touch' : 'default'}
      aria-label={improveLabel}
      title={improveLabel}
      className={cn(
        'gap-1.5 px-2.5',
        touch ? 'w-auto flex-auto text-[13px]' : 'rounded-control',
      )}
      onClick={() => {
        if (basedOn === null) {
          openSection('improvements');
        } else {
          void goToTeam(basedOn, 'improvements');
        }
      }}>
      <Sparkles className="shrink-0" />
      <span className={touch ? undefined : '@max-[720px]/page-header:sr-only'}>
        Improve from past chats
      </span>
    </Button>
  );
  const chatButton = (touch: boolean): React.JSX.Element => (
    <Button
      type="button"
      variant="secondary"
      size={touch ? 'touch' : 'default'}
      aria-label={
        chatAwaiting !== null
          ? 'Edit by chatting — the agent is waiting for your answer'
          : 'Edit by chatting'
      }
      title={
        chatAwaiting !== null
          ? 'The agent is waiting for your answer'
          : 'Describe a change and let an agent make it — the chat opens in Chats'
      }
      className={cn(
        'relative gap-1.5 px-2.5',
        touch ? 'w-auto flex-auto text-[13px]' : 'rounded-control',
      )}
      busy={changeChat.opening}
      disabled={!changeChat.ready}
      onClick={() => void changeChat.open()}>
      <MessagesSquare className="shrink-0" />
      <span className={touch ? undefined : '@max-[640px]/page-header:sr-only'}>
        Edit by chatting
      </span>
      {chatAwaiting !== null ? (
        <span
          data-slot="chat-awaiting-mark"
          aria-hidden="true"
          className="absolute top-1 right-1 size-2 rounded-pill bg-warning"
        />
      ) : null}
    </Button>
  );
  /** Beside the name on the page; in the header on a phone, whose header names the team. */
  const editButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Edit name and description"
      title="Edit name and description"
      className="shrink-0"
      onClick={() => setRenameOpen(true)}>
      <Pencil aria-hidden className="size-[14px] max-sm:size-[18px]" />
    </Button>
  );
  const headerActions = (
    <>
      {activeSlug && !narrow ? (
        <>
          {improveButton(false)}
          {chatButton(false)}
        </>
      ) : null}
      {activeSlug && narrow && basedOn === null ? editButton : null}
      {builderActions.length > 0 ? (
        <span className="relative inline-flex">
          <Button
            ref={moreRef}
            type="button"
            variant="ghost"
            size="icon"
            data-menu-trigger
            aria-haspopup="listbox"
            aria-expanded={moreOpen || teamDelete.asking !== null}
            aria-label="Team actions"
            title="Team actions"
            className="rounded-control"
            onClick={() => {
              if (teamDelete.asking === null) {
                setMoreOpen((wasOpen) => !wasOpen);
              } else {
                teamDelete.drop();
              }
            }}>
            <MoreHorizontal className="shrink-0" />
          </Button>
          <ActionMenu
            open={moreOpen || teamDelete.asking !== null}
            title="Team actions"
            triggerRef={moreRef}
            groups={builderActions}
            onSelect={(value) => {
              setMoreOpen(false);
              teamDelete.drop();
              if (value === 'export') {
                void exportTeam();
              } else if (value === 'based') {
                setError(null);
                setBasedDialog(true);
              } else if (value === 'rename') {
                setRenameOpen(true);
              } else if (value === 'place') {
                setError(null);
                setPlaceAsked(true);
              } else if (value === 'independent') {
                setError(null);
                setIndependentAsked(true);
              } else if (value === 'preview') {
                setPreviewOpen(true);
              } else if (value === 'versions') {
                openOwnOrBase('versions');
              } else if (value === 'delete' && activeSlug !== null) {
                setError(null);
                void teamDelete.ask({
                  slug: activeSlug,
                  name: team.name,
                  basedOn: baseName,
                  project: basedOn === null ? null : projectName,
                  baseReturns: baseReturns(),
                });
              }
            }}
            onClose={() => {
              setMoreOpen(false);
              // The close that follows the pick itself still reads null here.
              if (teamDelete.asking !== null) {
                teamDelete.drop();
              }
            }}
          />
        </span>
      ) : null}
    </>
  );

  return { improveButton, chatButton, editButton, headerActions };
}

export type TeamHeaderPart = ReturnType<typeof useTeamHeader>;
