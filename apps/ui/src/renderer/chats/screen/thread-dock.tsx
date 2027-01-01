import { ArrowUp } from 'lucide-react';
import { useContext } from 'react';

import { AgentIdentityContext, agentShortName } from '../../agent-identity';
import { Button } from '../../components/ui/button';
import { hasEscapeLayer } from '../../components/ui/escape-layers';
import { PHONE_TOUCH_REACH_CLASS } from '../../components/ui/touch-reach';
import { CHAT_LEAD_ID } from '../agent-activity';
import { ArchivedBar } from '../archived-bar';
import { DOCK_COLUMN_GUTTER } from '../chat-column';
import { ComposerAddButton } from '../composer-add-button';
import { isComposerSendKey, isComposerStopKey } from '../composer-keys';
import { ModelSlot } from '../composer-model-slot';
import {
  followUpPlaceholder,
  questionWaitingPlaceholder,
} from '../composer-placeholder';
import { AutoCompactHint } from '../context-meter';
import { MessageComposer } from '../message-composer';
import { withModelParameter } from '../model-parameters';
import { awaitingKindOf } from '../pinned-requests';
import { RunMemberChip } from '../run-member-chip';
import {
  QueueButton,
  SendButton,
  STOP_BUTTON_CLASS,
  StopGlyph,
} from '../send-button';
import { SkillMenu } from '../skill-menu';
import { isSavedTeamThread } from '../thread-row-parts';
import { WhoChip } from '../who-chip';
import type { ChatsScreen } from './chats-screen';
import { SENDING_LABEL } from './chats-shared';
import type { AgentFactsPart } from './use-agent-facts';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerShelfPart } from './use-composer-shelf';
import type { FollowUpsPart } from './use-follow-ups';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { RequestCardsPart } from './use-request-cards';
import type { RunSettingsPart } from './use-run-settings';
import type { SkillMenuPart } from './use-skill-menu';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadChangesPart } from './use-thread-changes';
import type { ThreadChipsPart } from './use-thread-chips';
import type { ThreadComposerPart } from './use-thread-composer';
import type { ThreadGoalsPart } from './use-thread-goals';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadProcessesPart } from './use-thread-processes';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadSignInsPart } from './use-thread-sign-ins';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { ThreadWorkPart } from './use-thread-work';
import type { TranscriptEntriesPart } from './use-transcript-entries';

/**
 * One frozen empty list for "this CLI has no recent config directories",
 * shared by every render.
 *
 * A `?? []` at the prop would mint a fresh array each time and defeat the
 * settings panel's memo on exactly the threads that have no recents — the
 * common case — so the memo would only ever hit once a directory was stored.
 */
const EMPTY_RECENT_CONFIG_DIRS: readonly string[] = [];

/** What stands under the transcript: the composer, or the archived bar. */
export function ThreadDock({
  screen,
  shell,
  composerDrafts,
  choices,
  place,
  openRun,
  agentFacts,
  threadSearch,
  runSettings,
  lifecycle,
  followUps,
  threadChanges,
  vocabulary,
  skillMenu,
  teamSnapshot,
  requestCards,
  entries,
  processes,
  goalParts,
  threadWork,
  signInParts,
  shelf,
  threadComposer,
  chips,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  openRun: OpenRunPart;
  agentFacts: AgentFactsPart;
  threadSearch: ThreadSearchPart;
  runSettings: RunSettingsPart;
  lifecycle: ThreadLifecyclePart;
  followUps: FollowUpsPart;
  threadChanges: ThreadChangesPart;
  vocabulary: ThreadVocabularyPart;
  skillMenu: SkillMenuPart;
  teamSnapshot: TeamSnapshotPart;
  requestCards: RequestCardsPart;
  entries: TranscriptEntriesPart;
  processes: ThreadProcessesPart;
  goalParts: ThreadGoalsPart;
  threadWork: ThreadWorkPart;
  signInParts: ThreadSignInsPart;
  shelf: ComposerShelfPart;
  threadComposer: ThreadComposerPart;
  chips: ThreadChipsPart;
}): React.JSX.Element {
  const { onOpenSettings, hosted } = screen;
  const {
    isHosted,
    phoneViewport,
    openComposerSettings,
    narrowViewport,
    compactComposer,
    composerSettingsRequest,
  } = shell;
  const { attachments, fileAttach, composerText, attachBusy, attachBusyTitle } =
    composerDrafts;
  const { fastActions, configProfiles, recentConfigDirsByAgent } = choices;
  const { composerFieldRef } = place;
  const { streaming } = openRun;
  const { placedApprovalCapabilityFor, configDirReasonFor } = agentFacts;
  const {
    activeRun,
    searchOpen,
    machine,
    machineLine: cannotSend,
  } = threadSearch;
  const { changeRunSettings, changeRunConfigDir, pickRunConfigDir } =
    runSettings;
  const { handleUnarchiveOpenRun } = lifecycle;
  const { sendFollowUp, cancel } = followUps;
  const { activeRunArchived } = threadChanges;
  const {
    insertFastAction,
    skills,
    hasContent,
    agentModels,
    agentModelsLoading,
    modelSettingsLoading,
    agentEfforts,
    agentContextWindows,
    agentModelParameters,
    wfNodes,
  } = vocabulary;
  const {
    skillMenuOpen,
    skillMatches,
    highlightedIndex,
    pickSkill,
    setSkillHighlight,
    writeSkill,
    handleSkillMenuKeys,
  } = skillMenu;
  const { memberSettingsOffer } = teamSnapshot;
  const { cardWaits } = requestCards;
  const { awaitingRequests } = entries;
  const { composerButton, activeRunHeld } = processes;
  const { runGoals, openGoalsView } = goalParts;
  const { chatContext } = threadWork;
  const { composerLook, settingsOffered } = signInParts;
  const { queuedRows } = shelf;
  const {
    suggestedReply,
    composerDictation,
    sendPending,
    queueOffered,
    chatAgent,
  } = threadComposer;
  const { contextRing } = chips;
  const identities = useContext(AgentIdentityContext);
  const lead = wfNodes.triggers[0];
  const ownAgentLeads =
    activeRun?.teamOrigin === 'chat' && lead?.id === CHAT_LEAD_ID;
  const ownAgent = ownAgentLeads
    ? wfNodes.agents.find((member) => member.id === lead?.id)?.agent
    : undefined;
  return (
    <div
      data-slot="composer-dock"
      style={DOCK_COLUMN_GUTTER}
      className="flex flex-col gap-2 pb-3 [&[hidden]]:hidden [[data-slot=pinned-request]+&]:pt-[8px]">
      {activeRunArchived ? (
        <>
          {queuedRows}
          <ArchivedBar
            onUnarchive={() =>
              activeRun === null
                ? undefined
                : handleUnarchiveOpenRun(activeRun.id)
            }
          />
        </>
      ) : (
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
            look={composerLook}
            queued={queuedRows}
            attachments={attachments.attachments}
            onRemoveAttachment={attachments.remove}
            onAttachFiles={fileAttach.attach}
            onPasteImages={attachments.addFromClipboard}
            add={
              <ComposerAddButton
                onFiles={fileAttach.attach}
                prompts={isHosted ? [] : fastActions}
                onPrompt={insertFastAction}
                onManagePrompts={
                  !isHosted && onOpenSettings
                    ? () => onOpenSettings('fast-actions')
                    : undefined
                }
                skills={skills}
                onSkill={writeSkill}
                onSetGoals={
                  runGoals?.actions !== undefined && runGoals.goals.length === 0
                    ? openGoalsView
                    : undefined
                }
                settings={
                  phoneViewport && settingsOffered
                    ? {
                        value: null,
                        onOpen: openComposerSettings,
                      }
                    : undefined
                }
              />
            }
            suggestion={suggestedReply.suggestion}
            text={composerText}
            dictation={composerDictation}
            textareaProps={{
              ref: composerFieldRef,
              rows: composerLook === 'line' ? 1 : 2,
              'aria-label': hosted?.composerLabel ?? 'Message the agent',
              placeholder:
                cardWaits && awaitingRequests.length > 0
                  ? questionWaitingPlaceholder(
                      narrowViewport,
                      awaitingKindOf(awaitingRequests) === 'approval',
                    )
                  : hosted !== null && (!streaming || compactComposer)
                    ? hosted.composerPlaceholder
                    : followUpPlaceholder({
                        archived: false,
                        working: streaming && !activeRunHeld,
                        team:
                          activeRun !== null && isSavedTeamThread(activeRun),
                        narrow: narrowViewport,
                      }),
              onKeyDown: (event) => {
                if (handleSkillMenuKeys(event)) {
                  return;
                }
                if (isComposerSendKey(event)) {
                  event.preventDefault();
                  void sendFollowUp();
                  return;
                }
                if (
                  streaming &&
                  !isHosted &&
                  !searchOpen &&
                  isComposerStopKey(event) &&
                  !hasEscapeLayer()
                ) {
                  event.preventDefault();
                  void cancel();
                }
              },
            }}
            actions={
              sendPending ? (
                <SendButton
                  className={PHONE_TOUCH_REACH_CLASS}
                  label={SENDING_LABEL}
                  title={SENDING_LABEL}
                  disabled={false}
                  busy
                  onClick={() => undefined}
                />
              ) : !streaming || hasContent || attachBusy ? (
                queueOffered && composerButton ? (
                  <QueueButton
                    value="queue"
                    label="Queue"
                    title={cannotSend ?? composerButton.title}
                    menuLabel="More ways to send"
                    disabled={!hasContent || cannotSend !== null}
                    groups={[
                      {
                        items: [
                          {
                            value: 'send-now',
                            label: 'Send now',
                            icon: <ArrowUp />,
                          },
                        ],
                      },
                    ]}
                    onClick={() => void sendFollowUp()}
                    onSelect={() => void sendFollowUp(true)}>
                    Queue
                  </QueueButton>
                ) : (
                  <SendButton
                    className={PHONE_TOUCH_REACH_CLASS}
                    label={composerButton?.label ?? 'Send'}
                    title={
                      attachBusy
                        ? attachBusyTitle
                        : (cannotSend ?? composerButton?.title ?? 'Send')
                    }
                    disabled={
                      (!hasContent && !attachBusy) || cannotSend !== null
                    }
                    busy={attachBusy}
                    onClick={() => void sendFollowUp()}
                  />
                )
              ) : null
            }
            stop={
              streaming ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={STOP_BUTTON_CLASS}
                  aria-label="Stop"
                  title="Stop the current turn"
                  onClick={() => void cancel()}>
                  <StopGlyph />
                </Button>
              ) : null
            }>
            {activeRun && activeRun.teamId === null && activeRun.agentKind ? (
              <>
                {hosted?.hideRunSettings === true ? null : (
                  <ModelSlot tight={queueOffered}>
                    <WhoChip
                      openRequest={composerSettingsRequest}
                      oneLine={compactComposer}
                      who={chatAgent?.name}
                      face={chatAgent?.face}
                      settings={{
                        configProfiles: configProfiles.filter(
                          (profile) => profile.agent === activeRun.agentKind,
                        ),
                        agentKind: activeRun.agentKind,
                        models: agentModels,
                        loading: agentModelsLoading,
                        settingsLoading: modelSettingsLoading,
                        model: activeRun.model,
                        nextTurnOnly: streaming,
                        onModelChange: (model) =>
                          void changeRunSettings({
                            model,
                          }),
                        efforts: agentEfforts.efforts,
                        effort: activeRun.effort,
                        onEffortChange: (effort) =>
                          void changeRunSettings({
                            effort,
                          }),
                        approvalCapability: placedApprovalCapabilityFor(
                          activeRun.agentKind,
                        ),
                        approval: activeRun.approval,
                        onApprovalChange: (approval) =>
                          void changeRunSettings({
                            approval,
                          }),
                        windows: agentContextWindows.windows,
                        contextWindow: activeRun.contextWindow,
                        windowTokens: chatContext.window,
                        onContextWindowChange: (contextWindow) =>
                          void changeRunSettings({
                            contextWindow,
                          }),
                        autoCompactPercent: activeRun.autoCompactPercent,
                        onAutoCompactChange: (percent) =>
                          void changeRunSettings({
                            autoCompactPercent: percent,
                          }),
                        parameters: agentModelParameters.parameters,
                        parameterValues: activeRun.modelParameters,
                        sessionStarted: activeRun.sessionStarted,
                        onParameterChange: (id, next) =>
                          void changeRunSettings({
                            modelParameters: withModelParameter(
                              activeRun.modelParameters,
                              id,
                              next,
                            ),
                          }),
                        configDir: activeRun.configDir,
                        recentConfigDirs:
                          recentConfigDirsByAgent[activeRun.agentKind] ??
                          EMPTY_RECENT_CONFIG_DIRS,
                        configDirUnavailableReason: configDirReasonFor(
                          activeRun.agentKind,
                        ),
                        ...(machine === null
                          ? { onConfigDirChange: changeRunConfigDir }
                          : { accountOn: machine.name }),
                        onBrowseConfigDir: () => void pickRunConfigDir(),
                      }}
                    />
                  </ModelSlot>
                )}
                {contextRing('mx-1.5 shrink-0 max-sm:ml-[24px]')}
              </>
            ) : activeRun?.teamId && lead !== undefined ? (
              <>
                {hosted?.hideRunSettings ===
                true ? null : memberSettingsOffer !== null &&
                  memberSettingsOffer.targetOf(lead.id) !== null ? (
                  <ModelSlot tight={queueOffered}>
                    <RunMemberChip
                      memberId={lead.id}
                      offer={memberSettingsOffer}
                      openRequest={composerSettingsRequest}
                      oneLine={compactComposer}
                      named={!ownAgentLeads}
                    />
                  </ModelSlot>
                ) : (
                  <ModelSlot tight={queueOffered}>
                    <WhoChip
                      who={
                        ownAgent === undefined
                          ? lead.name
                          : agentShortName(identities, ownAgent)
                      }
                    />
                  </ModelSlot>
                )}
                {contextRing('mx-1.5 shrink-0 max-sm:ml-[24px]')}
              </>
            ) : null}
          </MessageComposer>
          {!compactComposer &&
          chatContext.tokens !== null &&
          chatContext.window !== null &&
          chatContext.window > 0 ? (
            <AutoCompactHint
              fraction={chatContext.tokens / chatContext.window}
              autoCompactPercent={
                activeRun?.teamId
                  ? null
                  : (activeRun?.autoCompactPercent ?? null)
              }
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
