import { Zap } from 'lucide-react';

import { ErrorBanner } from '../../components/error-banner';
import { SideColumnToggle } from '../../components/side-column';
import { Button } from '../../components/ui/button';
import { MenuAnchorContext } from '../../components/ui/menu-anchor';
import {
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from '../../components/ui/touch-reach';
import { cn } from '../../components/ui/utils';
import { stripMessageOf } from '../../strip-failure';
import { ComposerAddButton } from '../composer-add-button';
import { isComposerSendKey } from '../composer-keys';
import { GitNoticeOffers } from '../git-notice-offers';
import { MessageComposer } from '../message-composer';
import { NewChatSetup } from '../new-chat-setup';
import { SavedSetups } from '../saved-setups';
import { SendButton } from '../send-button';
import { SkillMenu } from '../skill-menu';
import { halfPropsOf } from '../split-pane';
import { ActiveHalfBar, HalfHead } from '../split-parts';
import { savedAgentName } from '../target-options';
import { UnsentMessages } from '../unsent-messages';
import type { ChatsScreen } from './chats-screen';
import { SENDING_LABEL } from './chats-shared';
import type { ChatCommandsPart } from './use-chat-commands';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerFolderPart } from './use-composer-folder';
import type { ComposerRecipientPart } from './use-composer-recipient';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { NewChatSetupsPart } from './use-new-chat-setups';
import type { NewTurnPart } from './use-new-turn';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { SkillMenuPart } from './use-skill-menu';
import type { ThreadChipsPart } from './use-thread-chips';
import type { ThreadComposerPart } from './use-thread-composer';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { UnsentMessagesPart } from './use-unsent-messages';

/** The page a new chat is written on. */
export function NewChatPane({
  screen,
  shell,
  composerDrafts,
  choices,
  place,
  unsentParts,
  openRun,
  recipient,
  composerFolder,
  newTurn,
  vocabulary,
  newChatSetups,
  skillMenu,
  inspector,
  commands,
  threadComposer,
  chips,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  unsentParts: UnsentMessagesPart;
  openRun: OpenRunPart;
  recipient: ComposerRecipientPart;
  composerFolder: ComposerFolderPart;
  newTurn: NewTurnPart;
  vocabulary: ThreadVocabularyPart;
  newChatSetups: NewChatSetupsPart;
  skillMenu: SkillMenuPart;
  inspector: InspectorPanelPart;
  commands: ChatCommandsPart;
  threadComposer: ThreadComposerPart;
  chips: ThreadChipsPart;
}): React.JSX.Element {
  const { onOpenSettings, terminalSlotRef, split } = screen;
  const { narrowViewport, projects, agentsApi, pane } = shell;
  const { attachments, fileAttach, composerText, attachBusy, attachBusyTitle } =
    composerDrafts;
  const {
    settingsRead,
    fastActions,
    teamSlug,
    savedAgent,
    runConfigs,
    savedAgents,
    teams,
    appliedConfig,
    setRunConfigPickerMode,
    setRunConfigPickerOpen,
    folder,
  } = choices;
  const { composerFieldRef } = place;
  const { unsentMessages, pickBranch } = unsentParts;
  const { phoneListPage, managerShown, streaming, error } = openRun;
  const { brokenRecipient } = recipient;
  const { recipientGone, chosenProjectGone, pickChatFolder, trackBranchMove } =
    composerFolder;
  const { send } = newTurn;
  const { insertFastAction, skills, hasContent, git } = vocabulary;
  const {
    sendWaitsFor,
    startFromSetup,
    goneFromPlace,
    openUnsent,
    deleteUnsent,
    composerNotice,
    offeredPrompt,
    noticeUseFolder,
    dismissError,
    takeOfferedPrompt,
    ownNotice,
  } = newChatSetups;
  const {
    skillMenuOpen,
    skillMatches,
    highlightedIndex,
    pickSkill,
    setSkillHighlight,
    writeSkill,
    handleSkillMenuKeys,
  } = skillMenu;
  const { listCollapsed, showList } = inspector;
  const { phoneBack, wherePill, whereProjects, continueSession } = commands;
  const { composerDictation, sendPending, shownSendFailure, retrySend } =
    threadComposer;
  const { whoChip, firstMessageSelect } = chips;
  const half =
    split === null || !pane.pair
      ? null
      : {
          active: pane.focused,
          onClose: () => split.split.close(split.id),
        };
  return (
    <MenuAnchorContext.Provider value="viewport">
      <section
        data-chat-page=""
        {...halfPropsOf(split, split?.id ?? 'main', 'New chat')}
        className={cn(
          'relative flex min-h-0 flex-col',
          half !== null && 'min-w-0',
          pane.half === 'right' && 'border-l border-border',
          (phoneListPage ||
            managerShown ||
            pane.parked ||
            pane.hidden ||
            (!narrowViewport && !settingsRead)) &&
            'hidden',
        )}>
        {half?.active === true ? <ActiveHalfBar /> : null}
        {half !== null ? (
          <HalfHead
            title="New chat"
            half={half}
            onShowList={listCollapsed && pane.leftmost ? showList : undefined}
          />
        ) : listCollapsed ? (
          <SideColumnToggle
            column="chats"
            hidden
            onChange={showList}
            className="absolute top-[9px] left-[8px] z-10"
          />
        ) : null}
        <NewChatSetup
          phone={narrowViewport}
          onBack={narrowViewport ? phoneBack : undefined}
          where={narrowViewport ? wherePill : null}
          who={narrowViewport ? whoChip : null}
          firstMessage={narrowViewport ? firstMessageSelect : null}
          composer={
            <div className="relative">
              {skillMenuOpen ? (
                <SkillMenu
                  skills={skillMatches}
                  highlightIndex={highlightedIndex}
                  onSelect={pickSkill}
                  onHighlight={setSkillHighlight}
                />
              ) : null}
              <MessageComposer
                look={narrowViewport ? 'dock' : 'start'}
                attachments={attachments.attachments}
                onRemoveAttachment={attachments.remove}
                onAttachFiles={fileAttach.attach}
                onPathsPasted={composerDrafts.keepPasted}
                add={
                  <ComposerAddButton
                    onFiles={fileAttach.attach}
                    prompts={fastActions}
                    onPrompt={insertFastAction}
                    onManagePrompts={
                      onOpenSettings
                        ? () => onOpenSettings('fast-actions')
                        : undefined
                    }
                    skills={skills}
                    onSkill={writeSkill}
                  />
                }
                onPasteImages={attachments.addFromClipboard}
                text={composerText}
                dictation={composerDictation}
                textareaProps={{
                  ref: composerFieldRef,
                  rows: narrowViewport ? 1 : 2,
                  'aria-label': 'Task for the new run',
                  placeholder: teamSlug
                    ? 'Describe the task for the team…'
                    : savedAgent === null
                      ? narrowViewport
                        ? 'Describe a task…'
                        : 'Describe a task or ask a question…'
                      : `Message ${savedAgentName(savedAgent)}…`,
                  onKeyDown: (event) => {
                    if (handleSkillMenuKeys(event)) {
                      return;
                    }
                    if (isComposerSendKey(event)) {
                      event.preventDefault();
                      void send();
                    }
                  },
                }}
                actions={
                  <SendButton
                    label={
                      sendPending
                        ? SENDING_LABEL
                        : teamSlug
                          ? 'Start run'
                          : 'Send'
                    }
                    title={
                      sendWaitsFor !== null
                        ? sendWaitsFor
                        : sendPending
                          ? SENDING_LABEL
                          : attachBusy
                            ? attachBusyTitle
                            : teamSlug
                              ? 'Start run'
                              : 'Send'
                    }
                    disabled={
                      (!hasContent && !attachBusy) ||
                      streaming ||
                      recipientGone ||
                      brokenRecipient !== null
                    }
                    busy={attachBusy || sendPending}
                    sending={sendPending}
                    icon={
                      teamSlug ? <Zap className="size-4 shrink-0" /> : undefined
                    }
                    className={cn(
                      narrowViewport && [
                        'size-[36px] rounded-[18px]',
                        PHONE_TOUCH_REACH_CLASS,
                      ],
                    )}
                    onClick={() => void send()}
                  />
                }>
                {narrowViewport ? null : (
                  <>
                    {wherePill}
                    <span aria-hidden="true" className="flex-1" />
                  </>
                )}
                {narrowViewport ? null : (
                  <>
                    {whoChip}
                    {firstMessageSelect}
                  </>
                )}
              </MessageComposer>
            </div>
          }
          setups={
            <SavedSetups
              phone={narrowViewport}
              configs={runConfigs}
              library={{
                agents: savedAgents.agents,
                teams,
                projects,
              }}
              agentsApi={agentsApi}
              appliedId={appliedConfig}
              colorOf={(projectId) =>
                whereProjects.find((project) => project.id === projectId)?.color
              }
              onApply={startFromSetup}
              onManage={() => {
                setRunConfigPickerMode('list');
                setRunConfigPickerOpen(true);
              }}
              onContinueSession={continueSession}
            />
          }
          unsent={
            unsentMessages.length === 0 ? null : (
              <UnsentMessages
                messages={unsentMessages}
                goneFrom={goneFromPlace}
                onOpen={openUnsent}
                onDelete={deleteUnsent}
              />
            )
          }
          notice={
            composerNotice || offeredPrompt !== null ? (
              <div className="flex flex-col gap-[8px]">
                {composerNotice ? (
                  <ErrorBanner
                    message={composerNotice.message}
                    detail={
                      sendWaitsFor !== null
                        ? null
                        : (shownSendFailure?.detail ??
                          (error === null
                            ? null
                            : stripMessageOf(error).detail))
                    }
                    tone={composerNotice.tone}
                    action={
                      sendWaitsFor !== null ? (
                        chosenProjectGone && folder !== null ? (
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className={cn(
                              'h-5 shrink-0 p-0 text-xs',
                              PHONE_TOUCH_REACH_TALL_CLASS,
                            )}
                            title={`Send without the project, in ${folder}`}
                            onClick={() => pickChatFolder(folder)}>
                            Use this folder
                          </Button>
                        ) : null
                      ) : noticeUseFolder !== null ? (
                        // The way out of a branch another worktree
                        // holds: git will never check it out twice, so
                        // the only route to that branch is the folder
                        // that already has it. Same clickable-string
                        // shape as Pull below, and the same reasoning —
                        // it is the rest of the sentence, not a second
                        // control.
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          className="shrink-0 p-0 text-xs text-warning underline decoration-warning/40 underline-offset-4 hover:decoration-warning"
                          title={`Run this chat in ${noticeUseFolder}`}
                          onClick={() => {
                            // Only the folder: the branch is already
                            // checked out there, so there is nothing
                            // left to switch, and `useGitInfo` re-reads
                            // on its own when the directory changes.
                            pickChatFolder(noticeUseFolder);
                            git.clearError();
                          }}>
                          Use that folder
                        </Button>
                      ) : retrySend !== null ? (
                        retrySend
                      ) : (
                        <GitNoticeOffers
                          notice={composerNotice}
                          pulling={git.pulling}
                          carrying={git.carrying}
                          onPull={() => {
                            if (folder !== null) {
                              trackBranchMove(folder, null, git.pull());
                            }
                          }}
                          onCarry={() => {
                            if (folder !== null) {
                              pickBranch();
                              trackBranchMove(
                                folder,
                                composerNotice.carryTo,
                                git.carry(),
                              );
                            }
                          }}
                        />
                      )
                    }
                    onDismiss={
                      sendWaitsFor === null && ownNotice !== null
                        ? dismissError
                        : undefined
                    }
                  />
                ) : null}
                {offeredPrompt !== null ? (
                  <div
                    data-slot="offered-prompt"
                    className="flex flex-wrap items-center gap-[8px] text-[12px] text-muted-foreground max-sm:text-[14px]">
                    Your text stayed.
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className={PHONE_TOUCH_REACH_TALL_CLASS}
                      onClick={takeOfferedPrompt}>
                      Use the prompt of {offeredPrompt.name}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null
          }
        />
        <div
          ref={pane.pair ? undefined : terminalSlotRef}
          className="shrink-0"
        />
      </section>
    </MenuAnchorContext.Provider>
  );
}
