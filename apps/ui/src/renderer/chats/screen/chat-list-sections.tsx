import { ScanSearch } from 'lucide-react';

import { InboxStack } from '../../command-center/inbox-stack';
import {
  UserItemsSection,
  WaitingSectionLabel,
} from '../../command-center/user-items-section';
import { CREATE_PILL_ROOM } from '../../components/create-pill';
import { useListRest } from '../../components/list-rest';
import { LoadFailed, LoadingState } from '../../components/load-state';
import { ShowAllButton } from '../../components/show-all';
import { cn } from '../../components/ui/utils';
import { useLatestCallback } from '../../components/use-latest-callback';
import { GroupHeader } from '../group-header';
import { OlderMessagesControl } from '../older-messages-control';
import { runGroupSummary } from '../run-group';
import { SectionToggle } from '../section-toggle';
import type { ChatsScreen } from './chats-screen';
import { EmptyChatList } from './empty-chat-list';
import type { ChatCommandsPart } from './use-chat-commands';
import type { ChatSectionsPart } from './use-chat-sections';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { RunGroupsPart } from './use-run-groups';
import type { ThreadNoticesPart } from './use-thread-notices';

/** The rows of the chat list, by section. */
export function ChatListSections({
  screen,
  choices,
  openRun,
  runGroups,
  threadNotices,
  chatSections,
  commands,
}: {
  screen: ChatsScreen;
  choices: NewChatChoicesPart;
  openRun: OpenRunPart;
  runGroups: RunGroupsPart;
  threadNotices: ThreadNoticesPart;
  chatSections: ChatSectionsPart;
  commands: ChatCommandsPart;
}): React.JSX.Element {
  const { inbox, onManagerOpenChange, split } = screen;
  const { teams } = choices;
  const {
    managerShown,
    runsLoaded,
    runs,
    chatScope,
    listFailure,
    refreshRuns,
    activityWindow,
    setActivityPreset,
    showActivityWindow,
    hasOlderRuns,
    loadingOlderRuns,
    loadOlderRuns,
  } = openRun;
  const {
    dragRef,
    drag,
    dropSectionId,
    handleSectionDragOver,
    handleGroupDragOver,
    handleDropInSection,
    groups,
    namingGroupId,
    clearNamingGroup,
    handleToggleGroup,
    handleRenameGroup,
    handleGroupCommand,
    handleGroupDragStart,
    handleDragEnd,
  } = runGroups;
  const { sidebarRunStatus, unseen } = threadNotices;
  const {
    listRef,
    listFilter,
    cardsHidden,
    sectionLayouts,
    chatRow,
    narrowed,
    listNarrowed,
    moveToGroupOptions,
    toggleFiltered,
    setSystemOpen,
    setUngroupedOpen,
    newReplies,
    showAllChats,
  } = chatSections;
  const { handleToggleSectionAll } = commands;
  const scroller = useLatestCallback(() => listRef.current, []);
  const listRest = useListRest(scroller);
  return (
    <ul
      ref={listRef}
      className={cn(
        'relative m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-0 pb-[10px] sm:has-[>[data-pinned]]:pb-0',
        CREATE_PILL_ROOM,
      )}
      onDragOver={(event) => {
        if (dragRef.current !== null) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }
      }}
      onDrop={(event) => {
        if (dragRef.current !== null) {
          event.preventDefault();
        }
      }}>
      {inbox === null ? null : (
        <InboxStack
          store={inbox}
          filter={listFilter}
          hidden={cardsHidden}
          managerActive={
            split === null || split.state.manager === null
              ? managerShown
              : split.state.manager === split.state.active
          }
          managerBeside={
            split !== null &&
            split.state.manager !== null &&
            split.state.manager !== split.state.active
          }
          onOpenManager={() => onManagerOpenChange?.(true)}
        />
      )}
      {!runsLoaded && runs.length === 0 ? (
        <li>
          <LoadingState className="h-auto justify-start p-[8px]">
            Loading chats…
          </LoadingState>
        </li>
      ) : (
        <>
          {sectionLayouts.map(
            ({
              group,
              system,
              runs: sectionRuns,
              sectionKey,
              pinned,
              drawn,
              folded,
              showingAll,
              ungroupedLabel,
              sectionCollapsed,
            }) => {
              // From the statuses the ROWS are showing, never from
              // the daemon column: a header computed from the row
              // would contradict its own children in exactly the
              // cases that matter (a live turn under a stale
              // `completed`, a parked question).
              const summary = runGroupSummary(
                sectionRuns.map(sidebarRunStatus),
              );
              const sectionId = group?.id ?? null;
              const isDropTarget =
                !system && drag?.kind === 'run' && dropSectionId === sectionId;
              const rows = drawn.map((run) =>
                chatRow(
                  run,
                  listRest,
                  run.pinnedPosition === null || narrowed ? undefined : pinned,
                ),
              );
              // Only when the fold is actually holding something
              // back — a short section shows every row and needs no
              // control saying so. It rides INSIDE the row list so
              // it sits against the group's rail, where it reads as
              // the end of these chats rather than as a stray
              // sidebar action.
              const foldRow =
                folded.hidden > 0 ? (
                  <li key="fold" className="list-none">
                    <ShowAllButton
                      row
                      total={folded.hidden}
                      limit={0}
                      expanded={showingAll}
                      noun="chats"
                      label={
                        showingAll ? 'Show fewer' : `Show ${folded.hidden} more`
                      }
                      slot="section-fold"
                      className="gap-[9px] px-[16px] max-sm:gap-[13px]"
                      onToggle={() => handleToggleSectionAll(sectionKey)}
                    />
                  </li>
                ) : null;
              return (
                // The WHOLE section is the drop zone — its header, its
                // rail, its rows and the space between them. Hanging
                // the target off the header alone left the body of an
                // expanded group inert: a chat dragged into it lit
                // nothing up and landed nowhere, which is the reported
                // "gets selected, but doesn't drag". `dragover`
                // bubbles, so one handler here covers every child and
                // the rows need none of their own.
                <li
                  key={group?.id ?? sectionKey}
                  data-slot="group-section"
                  data-section-id={group?.id ?? sectionKey}
                  data-pinned={system ? '' : undefined}
                  className={cn(
                    // The bottom padding is PERMANENT, not part of
                    // the highlight: it is what keeps the colour rail
                    // from running flush into the edge below it, and
                    // adding it only while a drag hovers would shift
                    // every row down at the moment the user is aiming
                    // at one.
                    'list-none',
                    system &&
                      'sticky bottom-0 mt-auto border-t border-border bg-sidebar max-sm:static',
                    // Soft and NEUTRAL: `muted` rather than `accent`,
                    // which is the palette's warm caramel and read as
                    // a coloured state rather than as a destination —
                    // and a hairline rather than a 2px ring, since a
                    // heavy outline on a block this size in a 260px
                    // sidebar reads as an error.
                    isDropTarget && 'bg-muted/70 ring-1 ring-border',
                  )}
                  onDragOver={(event) => {
                    // A system chat belongs to no group, so its
                    // section takes no drop.
                    if (system) {
                      event.stopPropagation();
                      return;
                    }
                    // Without preventDefault this is not a drop
                    // target at all, and the cursor shows the
                    // no-entry glyph over the whole list.
                    event.preventDefault();
                    if (dragRef.current?.kind === 'run') {
                      event.dataTransfer.dropEffect = 'move';
                      handleSectionDragOver(sectionId);
                    } else if (group !== null) {
                      handleGroupDragOver(group.id);
                    }
                  }}
                  onDrop={(event) => {
                    if (system) {
                      return;
                    }
                    event.preventDefault();
                    handleDropInSection(sectionId);
                  }}>
                  {group ? (
                    <GroupHeader
                      group={group}
                      summary={summary}
                      unseen={sectionRuns.some((run) => unseen.has(run.id))}
                      dragging={drag?.kind === 'group' && drag.id === group.id}
                      canMoveUp={
                        !listNarrowed &&
                        groups.length > 1 &&
                        moveToGroupOptions[0]?.id !== group.id
                      }
                      canMoveDown={
                        !listNarrowed &&
                        groups.length > 1 &&
                        moveToGroupOptions.at(-1)?.id !== group.id
                      }
                      autoFocusName={namingGroupId === group.id}
                      onNameFocused={clearNamingGroup}
                      onToggle={narrowed ? toggleFiltered : handleToggleGroup}
                      onRename={handleRenameGroup}
                      onCommand={handleGroupCommand}
                      teams={teams}
                      onDragStart={handleGroupDragStart}
                      onDragEnd={handleDragEnd}
                    />
                  ) : system ? (
                    <SectionToggle
                      slot="system-label"
                      open={!sectionCollapsed}
                      onToggle={() =>
                        narrowed
                          ? toggleFiltered(sectionKey)
                          : setSystemOpen((open) => !open)
                      }
                      icon={
                        <ScanSearch
                          aria-hidden="true"
                          className="size-[14px] shrink-0 text-hint"
                        />
                      }
                      label="System"
                      count={sectionRuns.length}
                      className="mt-0 h-[38px]"
                    />
                  ) : ungroupedLabel ? (
                    // Only once a group exists: with none, this label
                    // would restate the panel heading directly above
                    // it. The loose runs need a name of their own the
                    // moment anything sits above them.
                    <SectionToggle
                      slot="ungrouped-label"
                      open={!sectionCollapsed}
                      onToggle={() =>
                        narrowed
                          ? toggleFiltered(sectionKey)
                          : setUngroupedOpen((open) => !open)
                      }
                      label="Ungrouped"
                      count={sectionRuns.length}
                    />
                  ) : null}
                  {group === null ? (
                    <ul className="m-0 flex list-none flex-col gap-[2px] p-0">
                      {sectionCollapsed ? null : rows}
                      {sectionCollapsed ? null : foldRow}
                    </ul>
                  ) : // An EMPTY group draws no rail: the container
                  // exists to enclose rows, and with none it rendered
                  // as a 4px orphan tick under the header. The
                  // section is the drop target either way, so an
                  // empty group can still be dropped into.
                  sectionCollapsed || rows.length === 0 ? null : (
                    // The group's chats are ENCLOSED: indented, and
                    // hung off a rail in the group's own colour, so
                    // where one group's threads end and the next
                    // begins is visible without counting. Without it
                    // an expanded group ran straight into the one
                    // below and the whole list read as flat.
                    <ul
                      data-slot="group-runs"
                      className="m-0 flex list-none flex-col gap-[2px] p-0">
                      {rows}
                      {foldRow}
                    </ul>
                  )}
                </li>
              );
            },
          )}
          {listFilter === 'waiting' &&
          runs.length > 0 &&
          sectionLayouts.length === 0 &&
          newReplies.length === 0 ? (
            <EmptyChatList
              message="Nothing needs you"
              reset={{
                label: 'Show all chats',
                onPress: showAllChats,
              }}
            />
          ) : null}
          {inbox !== null &&
          listFilter === 'waiting' &&
          chatScope !== 'archived' ? (
            <UserItemsSection store={inbox} />
          ) : null}
          {newReplies.length === 0 ? null : (
            <li data-slot="new-replies" className="list-none">
              <WaitingSectionLabel
                label="New replies"
                count={newReplies.length}
              />
              <ul className="m-0 flex list-none flex-col gap-[2px] p-0">
                {newReplies.map((run) => chatRow(run, listRest))}
              </ul>
            </li>
          )}
          {runs.length === 0 ? (
            listFailure !== null ? (
              <li>
                <LoadFailed
                  className="h-auto"
                  what="your chats"
                  message={listFailure.reason}
                  onRetry={refreshRuns}
                />
              </li>
            ) : (
              <EmptyChatList
                message={
                  activityWindow === null
                    ? chatScope === 'archived'
                      ? 'Nothing archived yet'
                      : 'No chats yet'
                    : chatScope === 'archived'
                      ? 'No archived chats active in these dates'
                      : 'No chats active in these dates'
                }
                reset={
                  activityWindow === null
                    ? null
                    : {
                        label: 'Show any time',
                        onPress: () => {
                          setActivityPreset('any');
                          showActivityWindow(null);
                        },
                      }
                }
              />
            )
          ) : sectionLayouts.length === 0 && listFilter === 'working' ? (
            <EmptyChatList
              message="No chats are working"
              reset={{
                label: 'Show all chats',
                onPress: showAllChats,
              }}
            />
          ) : null}
          {hasOlderRuns ? (
            <li>
              <OlderMessagesControl
                slot="older-runs"
                className="px-1"
                loading={loadingOlderRuns}
                onLoad={loadOlderRuns}
                label="Load older chats"
                loadingLabel="Loading older chats…"
              />
            </li>
          ) : null}
        </>
      )}
    </ul>
  );
}
