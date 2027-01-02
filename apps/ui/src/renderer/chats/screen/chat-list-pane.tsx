import { Search } from 'lucide-react';

import { primaryKeys } from '../../../shared/shortcuts';
import { CreatePill } from '../../components/create-pill';
import { ErrorBanner } from '../../components/error-banner';
import { PanelResizeHandle } from '../../components/panel-resize';
import { SideColumnToggle } from '../../components/side-column';
import { Button } from '../../components/ui/button';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../../components/ui/touch-reach';
import { cn } from '../../components/ui/utils';
import { isRemoteRuntime } from '../../remote/remote-session';
import { stripMessageOf } from '../../strip-failure';
import { ChatListHeader } from '../chat-list-header';
import { ChatListMenu, chatListShowOf } from '../chat-list-menu';
import {
  NewChatButton,
  pickSavedConfiguration,
  type SavedConfigurationActions,
  savedConfigurationGroups,
} from '../new-chat-button';
import { isSplitLayout, PANE_PLACE } from '../split-pane';
import { ChatListSections } from './chat-list-sections';
import type { ChatsScreen } from './chats-screen';
import type { ChatCommandsPart } from './use-chat-commands';
import type { ChatSectionsPart } from './use-chat-sections';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { NewChatSetupsPart } from './use-new-chat-setups';
import type { OpenRunPart } from './use-open-run';
import type { RunGroupsPart } from './use-run-groups';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadNoticesPart } from './use-thread-notices';
import type { ThreadSearchPart } from './use-thread-search';

/** The column of chats. */
export function ChatListPane({
  screen,
  shell,
  composerDrafts,
  choices,
  openRun,
  runGroups,
  threadSearch,
  lifecycle,
  newChatSetups,
  inspector,
  threadNotices,
  chatSections,
  commands,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  openRun: OpenRunPart;
  runGroups: RunGroupsPart;
  threadSearch: ThreadSearchPart;
  lifecycle: ThreadLifecyclePart;
  newChatSetups: NewChatSetupsPart;
  inspector: InspectorPanelPart;
  threadNotices: ThreadNoticesPart;
  chatSections: ChatSectionsPart;
  commands: ChatCommandsPart;
}): React.JSX.Element {
  const { inbox, split } = screen;
  const { narrowViewport } = shell;
  const alone = split === null || !isSplitLayout(split.state);
  const { setMobileComposeOpen } = composerDrafts;
  const { runConfigs } = choices;
  const {
    phoneListPage,
    chatScope,
    activityPreset,
    activityWindow,
    error,
    listShowsItsFailure,
  } = openRun;
  const { handleNewGroup, identities } = runGroups;
  const { setGlobalSearchOpen } = threadSearch;
  const { handleActivityWindow, newChat } = lifecycle;
  const { setupLibrary, dismissError } = newChatSetups;
  // A saved setup fills the new chat of the half it opens in.
  const savedConfigurationActions: SavedConfigurationActions = alone
    ? newChatSetups.savedConfigurationActions
    : {
        ...newChatSetups.savedConfigurationActions,
        onApply: (config) =>
          split.split.open({ kind: 'new' }, (surface) =>
            surface.savedSetups().onApply(config),
          ),
      };
  const { listCollapsed, hideList } = inspector;
  const { needsYou, needsYouFailed } = threadNotices;
  const {
    listRef,
    listFilter,
    pickListShow,
    workingCount,
    listedProjects,
    projectShown,
    pickProject,
    showAllChats,
    cardsHidden,
    setCardsHidden,
  } = chatSections;
  const {
    startListResize,
    listWidth,
    listMinWidth,
    listMaxWidth,
    resizeListTo,
  } = commands;
  const continueSession = alone
    ? commands.continueSession
    : () => split.split.inActive((surface) => surface.continueSession());
  return (
    <aside
      data-slot="chat-list"
      style={
        split !== null && isSplitLayout(split.state)
          ? PANE_PLACE.list
          : undefined
      }
      className={cn(
        'relative flex min-h-0 flex-col border-r border-border bg-sidebar',
        narrowViewport && (phoneListPage ? 'border-r-0' : 'hidden'),
        listCollapsed && 'hidden',
      )}>
      {/* `relative` on the aside above is what this needs: the
                      handle is absolutely positioned inside it, exactly as the
                      agents panel's is. On the RIGHT edge, because that is the
                      edge this column shares with the transcript — and the
                      hook's sign convention then makes dragging away from the
                      list grow it. Omitted at phone width, where the list is a
                      full-width page with nothing beside it to trade width
                      with. */}
      {narrowViewport ? null : (
        <PanelResizeHandle
          edge="right"
          label="Resize chat list"
          onMouseDown={startListResize}
          value={listWidth}
          min={listMinWidth}
          max={listMaxWidth}
          onResize={resizeListTo}
        />
      )}
      <ChatListHeader
        list={listRef}
        leading={
          isRemoteRuntime() ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={PHONE_TOUCH_REACH_TALL_CLASS}
              aria-label="Search all chats"
              title={`Search all chats (${primaryKeys('chat-search')})`}
              onClick={() => setGlobalSearchOpen(true)}>
              <Search className="shrink-0 max-sm:size-[18px]" />
            </Button>
          ) : null
        }
        menu={
          <ChatListMenu
            show={chatListShowOf(listFilter, chatScope)}
            onShow={pickListShow}
            waitingCount={needsYou}
            waitingFailed={needsYouFailed}
            workingCount={workingCount}
            preset={activityPreset}
            onWindowChange={handleActivityWindow}
            projects={listedProjects}
            projectId={projectShown?.id ?? null}
            onProjectChange={pickProject}
            onReset={showAllChats}
            card={
              inbox === null
                ? null
                : {
                    shown: !cardsHidden,
                    onChange: (shown) => setCardsHidden(!shown),
                  }
            }
            onNewGroup={() => {
              showAllChats();
              handleNewGroup();
            }}
            onContinueSession={continueSession}
            savedSetups={{
              groups: savedConfigurationGroups(
                runConfigs,
                setupLibrary,
                identities,
              ),
              onPick: (value) =>
                pickSavedConfiguration(
                  value,
                  runConfigs,
                  savedConfigurationActions,
                ),
            }}
          />
        }
        crowded={
          [
            listFilter !== 'all' || chatScope !== 'active',
            activityWindow !== null,
            projectShown !== undefined,
          ].filter(Boolean).length > 1
        }
        hideControl={
          narrowViewport ? null : (
            <SideColumnToggle
              column="chats"
              hidden={false}
              onChange={hideList}
            />
          )
        }
        newChat={
          narrowViewport ? null : (
            <NewChatButton
              configs={runConfigs}
              library={setupLibrary}
              onNewChat={newChat}
              {...savedConfigurationActions}
            />
          )
        }
      />
      {/* The list's own actions (listing, groups, pins) report
                      through the shared error, whose strip lives on the
                      composer and thread pages — off screen while a phone
                      shows this page, where a failed listing would otherwise
                      read as "No chats yet". */}
      {phoneListPage && error !== null && !listShowsItsFailure ? (
        <ErrorBanner
          className="mx-3 mb-2"
          message={stripMessageOf(error).message}
          detail={stripMessageOf(error).detail}
          onDismiss={dismissError}
        />
      ) : null}
      <ChatListSections
        screen={screen}
        choices={choices}
        openRun={openRun}
        runGroups={runGroups}
        threadNotices={threadNotices}
        chatSections={chatSections}
        commands={commands}
      />
      <CreatePill
        label="New chat"
        onPress={() => {
          newChat();
          setMobileComposeOpen(true);
        }}
      />
    </aside>
  );
}
