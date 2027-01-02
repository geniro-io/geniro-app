import { Fragment, useEffect, useLayoutEffect } from 'react';

import { Spinner } from '../../components/ui/spinner';
import { cn } from '../../components/ui/utils';
import { EpicThreadAsk } from '../../tasks/epic-thread-ask';
import { ComposerPicturesContext } from '../approval-card';
import {
  DOCK_COLUMN_GUTTER,
  FLOAT_COLUMN_GUTTER,
  TRANSCRIPT_COLUMN_GUTTER,
} from '../chat-column';
import { TranscriptContexts } from '../chat-providers';
import { DecisionStrip } from '../decision-strip';
import { jumpAnchorProps } from '../jump-target';
import { JumpToLatest } from '../jump-to-latest';
import { NewMessagesMark } from '../new-messages-divider';
import { OlderMessagesControl } from '../older-messages-control';
import { PendingAgentCalls } from '../pending-agent-calls';
import { PinnedRequests } from '../pinned-requests';
import { PromptCacheNotice } from '../prompt-cache-notice';
import { isOwnMessageRow } from '../read-marks';
import { readReadingPlace } from '../reading-anchor';
import { formatClockTime } from '../relative-time';
import { drawInBlocks } from '../row-blocks';
import { SenderRow } from '../sender-row';
import { SettingsNoticesScope } from '../settings-notices-scope';
import { StartedWorksScope } from '../started-works-scope';
import { keepReaderSteady } from '../steady-transcript';
import { CallActivityUnit, TranscriptEntryView } from '../transcript-entry';
import {
  entryStartSeq,
  groupCallActivity,
  transcriptEntryKey,
} from '../transcript-groups';
import { payloadString } from '../transcript-item';
import {
  JUMP_MARK_CLASS,
  TRANSCRIPT_SCROLL_CLASS,
  TranscriptRow,
} from '../transcript-row';
import { useDockFade } from '../use-dock-fade';
import {
  PANELS_NO_ROOM_CLASS,
  TRANSCRIPT_NO_ROOM_CLASS,
} from '../use-room-over-keyboard';
import { WaitingConversation } from '../waiting-conversation';
import { WaitingMessagesStrip } from '../waiting-messages-strip';
import { AnsweringContext } from '../work-asks';
import type { ChatsScreen } from './chats-screen';
import type { CallRevealPart } from './use-call-reveal';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerShelfPart } from './use-composer-shelf';
import type { InspectorPanelPart } from './use-inspector-panel';
import { useManagerDock } from './use-manager-dock';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { RequestCardsPart } from './use-request-cards';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadChangesPart } from './use-thread-changes';
import type { ThreadComposerPart } from './use-thread-composer';
import type { ThreadLoadersPart } from './use-thread-loaders';
import type { ThreadNoticesPart } from './use-thread-notices';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { ThreadProcessesPart } from './use-thread-processes';
import type { ThreadProgressPart } from './use-thread-progress';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadSignInsPart } from './use-thread-sign-ins';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { ThreadWorkPart } from './use-thread-work';
import type { TranscriptEntriesPart } from './use-transcript-entries';
import type { TranscriptScrollPart } from './use-transcript-scroll';

/** The transcript of the open chat. */
export function ThreadTranscript({
  screen,
  shell,
  composerDrafts,
  place,
  openRun,
  transcriptScroll,
  threadSearch,
  loaders,
  requestCards,
  threadOpen,
  threadChanges,
  vocabulary,
  teamSnapshot,
  entries,
  callReveal,
  inspector,
  progress,
  processes,
  threadWork,
  signInParts,
  threadNotices,
  shelf,
  threadComposer,
  activeRunId,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  place: ReaderPlacePart;
  openRun: OpenRunPart;
  transcriptScroll: TranscriptScrollPart;
  threadSearch: ThreadSearchPart;
  loaders: ThreadLoadersPart;
  requestCards: RequestCardsPart;
  threadOpen: ThreadOpeningPart;
  threadChanges: ThreadChangesPart;
  vocabulary: ThreadVocabularyPart;
  teamSnapshot: TeamSnapshotPart;
  entries: TranscriptEntriesPart;
  callReveal: CallRevealPart;
  inspector: InspectorPanelPart;
  progress: ThreadProgressPart;
  processes: ThreadProcessesPart;
  threadWork: ThreadWorkPart;
  signInParts: ThreadSignInsPart;
  threadNotices: ThreadNoticesPart;
  shelf: ComposerShelfPart;
  threadComposer: ThreadComposerPart;
  activeRunId: string;
}): React.JSX.Element {
  const {
    hosted,
    onOpenMemory,
    onOpenKnowledge,
    client,
    active,
    onDismissDecision,
  } = screen;
  const { isHosted, apis, phoneViewport, pane } = shell;
  const { collapseToolSteps, transcriptEndRef, aboveTail, hidingPlaceRef } =
    place;
  // Undone before the half's own box is, while the transcript still stands as it was read.
  useLayoutEffect(
    () => () => {
      const scroller = transcriptEndRef.current?.parentElement;
      hidingPlaceRef.current =
        scroller && scroller.clientHeight > 0
          ? readReadingPlace(scroller)
          : null;
    },
    [pane.hidden, transcriptEndRef, hidingPlaceRef],
  );
  const { attachments } = composerDrafts;
  const {
    handleActivateRun,
    hasOlder,
    loadingOlder,
    awayFromTail,
    items,
    retryCatchUp,
    streaming,
  } = openRun;
  const { revealCallBlock, pageOlderUntilVisible, steadyReader } =
    transcriptScroll;
  const {
    activeRun,
    mark,
    transcriptFloatsRef,
    latestCoversLanding,
    backToTail,
    jumpToLatest,
  } = threadSearch;
  const { openKnowledge } = loaders;
  const {
    callAnswerPairs,
    threadDoneNewest,
    threadDoneFates,
    threadDoneDismissals,
    shownOnCards,
    startGroups,
    startsLayout,
    claimedFinishes,
    startFailures,
    threadArchived,
    waitingItems,
    managerChat,
    chatAgentName,
    requestWaitsInDock,
    verdicts,
    unsentAnswerOf,
  } = requestCards;
  const { threadOpening, shownCatchUp } = threadOpen;
  const { activeRunOutcomes, markedAnswers, stoppedBills } = threadChanges;
  const { shownLead, insertRequest } = vocabulary;
  const { nodeMeta } = teamSnapshot;
  const {
    dockedIds,
    newMessages,
    transcriptEntries,
    approvalRequestBody,
    arrivedBelowCount,
    renderRequestDockCard,
    dockAskerOf,
  } = entries;
  const { turnDurations, revealCall, callStandings } = callReveal;
  const { openTeamNote, dockReveal, dockRevealed } = inspector;
  const { pluginProjects } = progress;
  const { stoppedMonitors, activeActivity, soloAgent, waitingMessages } =
    processes;
  const { openSubagentDetail } = threadWork;
  const { docked, renderSignInsCard } = signInParts;
  const { own, others, asks, answeringInDock } = useManagerDock({
    composerDrafts,
    requestCards,
    entries,
    signInParts,
  });
  const oldRowsLive = managerChat || startsLayout.blocks.size > 0;
  useEffect(
    () => (oldRowsLive ? keepReaderSteady(steadyReader) : undefined),
    [oldRowsLive, steadyReader, activeRunId],
  );
  const dockLeft = useDockFade(docked, activeRunId);
  const { standingFlag, activeDecision, activeStill, decisionShown } =
    threadNotices;
  const { pluginStrip, composerLine, composerShelf } = shelf;
  const { composerAlert } = threadComposer;
  const firstScreen =
    threadOpening || streaming || items.some(isOwnMessageRow)
      ? null
      : (hosted?.firstScreen?.(insertRequest) ?? null);
  return (
    <TranscriptContexts
      pluginProjects={pluginProjects}
      dockedCards={dockedIds}
      callAnswerPairs={callAnswerPairs}
      runOutcomes={activeRunOutcomes}
      markedAnswers={markedAnswers}
      stoppedBills={stoppedBills}
      standingFlag={standingFlag}
      runStages={activeRun?.stages ?? null}
      openTeamNote={
        activeRun?.teamId !== null && activeRun?.teamId !== undefined
          ? openTeamNote
          : null
      }
      openThread={isHosted ? (hosted?.onOpenThread ?? null) : handleActivateRun}
      threadIdentities={hosted?.threadIdentities}
      threadDoneNewest={threadDoneNewest}
      threadDoneFates={threadDoneFates}
      threadDoneDismissals={threadDoneDismissals}
      rowsShownOnCards={shownOnCards}
      startFailures={startFailures}
      stoppedMonitors={stoppedMonitors}
      newMessages={newMessages}
      threadArchived={threadArchived}
      threadReports={hosted?.threadReports ?? null}
      waitingItems={waitingItems}
      openMemory={onOpenMemory ?? null}
      openKnowledge={onOpenKnowledge ? openKnowledge : null}
      collapseToolSteps={collapseToolSteps}
      runActivity={activeActivity}
      turnDurations={turnDurations}
      revealCallBlock={revealCallBlock}
      revealCall={revealCall}
      callStandings={callStandings}
      openSubagentDetail={openSubagentDetail}>
      <SettingsNoticesScope
        enabled={managerChat}
        apis={apis}
        client={client}
        active={active}
        manager={hosted?.managerNotices ?? null}
        onOpenMemoryConflicts={hosted?.onOpenMemoryConflicts ?? null}>
        <StartedWorksScope
          groups={startGroups}
          layout={startsLayout}
          claimed={claimedFinishes}
          asks={asks}>
          <div
            data-slot="transcript"
            style={TRANSCRIPT_COLUMN_GUTTER}
            className={cn(
              TRANSCRIPT_SCROLL_CLASS,
              'flex min-h-[40px] flex-1 flex-col gap-2.5 py-4 [overflow-anchor:none] [&>*:first-child]:mt-auto',
              // Room for Latest, or it covers a field typed in at the foot.
              'max-sm:scroll-pb-[64px]',
              // A search typed over a phone's keyboard keeps the messages and the queue's chips, and the message box goes under it.
              'max-sm:has-[~[data-slot=composer-lines]_[data-slot=queue-pause]]:[--queue-chips:44px] max-sm:[[data-searching]>&]:min-h-[max(40px,calc(var(--visible-viewport-height,0px)-106px-var(--queue-chips,0px)))]',
              TRANSCRIPT_NO_ROOM_CLASS,
              'has-[~[data-slot=pinned-request]>[data-answering]]:min-h-0 has-[~[data-slot=pinned-request]>[data-answering]]:py-0',
              // iOS stops a fling on the docked card when a row here is skipped or drawn again, unless this box is a layer of its own.
              'pointer-coarse:has-[~[data-slot=pinned-request]]:will-change-transform',
            )}>
            {/* A chat opens on its newest 1,000 items, so a long one
                    begins part-way through itself. SAID, rather than left as a
                    conversation that appears to start mid-sentence — and it is
                    the top row precisely because that is where a reader who has
                    scrolled this far is looking. */}
            {/* A BUTTON as well as a caption: scrolling is the only
                    other trigger, and a transcript that does not overflow its
                    pane has no scroll to give. REPORTED as "it cannot load
                    messages" over a team whose newest page folded into ONE
                    call card — "Scroll up" above nothing to scroll. */}
            {threadOpening && phoneViewport ? (
              <WaitingConversation data-slot="thread-loading">
                Loading conversation…
              </WaitingConversation>
            ) : threadOpening ? (
              <div
                data-slot="thread-loading"
                role="status"
                className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
                <Spinner />
                Loading conversation…
              </div>
            ) : null}
            {hosted !== null &&
            firstScreen === null &&
            !threadOpening &&
            transcriptEntries.length === 0 ? (
              <p
                data-slot="hosted-thread-empty"
                className="m-0 text-sm text-muted-foreground">
                {hosted.emptyText}
              </p>
            ) : null}
            {hasOlder && !threadOpening ? (
              <OlderMessagesControl
                slot="older-messages"
                className="justify-center"
                loading={loadingOlder}
                onLoad={() => {
                  const scroller = transcriptEndRef.current?.parentElement;
                  if (scroller) {
                    void pageOlderUntilVisible(scroller);
                  }
                }}
              />
            ) : null}
            {drawInBlocks(groupCallActivity(transcriptEntries), (unit) => {
              if (unit.type === 'call-activity') {
                const callSeq = entryStartSeq(unit.blocks[0]!);
                return (
                  <Fragment key={unit.key}>
                    <NewMessagesMark
                      marks={newMessages}
                      holds={(place) =>
                        unit.blocks.some(
                          (block) => transcriptEntryKey(block) === place.key,
                        )
                      }
                    />
                    <TranscriptRow
                      className={cn(
                        mark?.key === `entry:${callSeq}` && JUMP_MARK_CLASS,
                      )}
                      {...jumpAnchorProps(
                        'transcript',
                        callSeq,
                        `entry:${callSeq}`,
                      )}>
                      <CallActivityUnit
                        blocks={unit.blocks}
                        nodes={nodeMeta}
                        chatAgentName={chatAgentName}
                      />
                    </TranscriptRow>
                  </Fragment>
                );
              }
              const entry = unit.entry;
              const key = transcriptEntryKey(entry);
              const startSeq = entryStartSeq(entry);
              // The seq ANCHOR, which is what makes a search
              // hit reachable: `revealSeq` finds the last
              // anchor at or below the hit's seq and scrolls
              // to it. Here rather than inside
              // `TranscriptEntryView`, because that component
              // returns a different root per entry kind and
              // this is the one place they are all one list.
              //
              // `empty:hidden` is load-bearing twice over. An
              // entry CAN render nothing (`TranscriptItem`
              // answers null for ten kinds), and an empty flex
              // child would still consume the container's
              // `gap-2.5` — a stray 10px wherever one of those
              // rows falls. It is also exactly the condition
              // `revealSeq`'s `:not(:empty)` filters on, so
              // what is skipped and what is invisible cannot
              // drift apart.
              const wrap = (children: React.ReactNode): React.JSX.Element => (
                <Fragment key={key}>
                  <NewMessagesMark
                    marks={newMessages}
                    holds={(place) => place.key === key && !place.inside}
                  />
                  <TranscriptRow
                    // `flex flex-col` is LOAD-BEARING, not
                    // decoration: `align-self` resolves only
                    // against a flex parent, and a bare
                    // `MessageBubble` relies on it — the
                    // `note` variant is `self-center`, which
                    // is how the `✓ done · 21s` row at the
                    // end of every turn is centred. As a plain
                    // block wrapper this displaced every one
                    // of them left; a one-child flex column
                    // hands the alignment back untouched.
                    // `display: contents` would too, and is
                    // wrong — it generates no box, so the mark
                    // below would not paint and `revealSeq`
                    // would have nothing to measure.
                    //
                    // The landing mark is a WASH, and it was a
                    // ring first — reported as not liked, and
                    // the reason is visible the moment a user
                    // message is the hit: this wrapper spans
                    // the transcript's whole width while a
                    // bubble is `self-end`, so an OUTLINE
                    // draws a box around the empty half and
                    // reads as a stray rectangle rather than
                    // as "this row". A fill reads as the row
                    // either way, which is also why the mark
                    // stays on the wrapper rather than moving
                    // onto the bubble: a tool group, a card
                    // and a `note` are not bubbles and have no
                    // one element to tint.
                    //
                    // The ring was chosen because it is a
                    // box-shadow and costs no layout, and that
                    // reasoning was right about padding and
                    // wrong about the conclusion: `-my-1 py-1`
                    // is net ZERO — the padding grows the
                    // painted box, the negative margin takes
                    // the same amount back off the margin box
                    // flex actually lays out — so the wash
                    // breathes without moving a single
                    // neighbouring row. Both are in the marked
                    // arm, so an unmarked row is untouched.
                    // Only the colour transitions; the
                    // geometry is instant, which is the right
                    // way round for a flash.
                    className={cn(
                      mark?.key === `entry:${startSeq}` && JUMP_MARK_CLASS,
                    )}
                    {...jumpAnchorProps(
                      'transcript',
                      startSeq,
                      `entry:${startSeq}`,
                    )}>
                    {children}
                  </TranscriptRow>
                </Fragment>
              );
              if (
                entry.type !== 'item' ||
                entry.item.kind !== 'approval_request'
              ) {
                return wrap(
                  <TranscriptEntryView
                    entry={entry}
                    nodes={nodeMeta}
                    chatAgentName={chatAgentName}
                    soloAgent={soloAgent}
                    soloNodeId={shownLead}
                  />,
                );
              }
              const item = entry.item;
              const body = approvalRequestBody(item);
              if (requestWaitsInDock(item)) {
                return wrap(body);
              }
              if (shownOnCards.has(item.id)) {
                return wrap(null);
              }
              const askerName =
                (item.memberId
                  ? (nodeMeta.get(item.memberId)?.name ?? item.memberId)
                  : chatAgentName) ?? 'agent';
              const requestId = payloadString(item.payload, 'id');
              // An answered card is a line of its own; an open one names its asker, the lead apart.
              const answered =
                requestId !== null &&
                verdicts.has(requestId) &&
                unsentAnswerOf(item) === undefined;
              const asksAsLead = (item.memberId ?? shownLead) === shownLead;
              return wrap(
                soloAgent || answered || asksAsLead ? (
                  body
                ) : (
                  <SenderRow
                    name={askerName}
                    colorKey={item.memberId ?? undefined}
                    time={formatClockTime(item.createdAt)}>
                    {body}
                  </SenderRow>
                ),
              );
            })}
            {activeRun !== null && !threadOpening && !awayFromTail ? (
              <PendingAgentCalls
                calls={activeRun.pendingAgentCalls ?? []}
                items={items}
                onDontStart={(launchId) =>
                  apis.agentLibrary.dropAgentStart({
                    runId: activeRun.id,
                    launchId,
                  })
                }
              />
            ) : null}
            {firstScreen}
            <div ref={transcriptEndRef} />
          </div>

          {/* Between the scroller and the composer, and drawn OVER
                  the transcript from a zero-height row — see
                  `jump-to-latest.tsx` for why it cannot take part in the
                  column's sizing. */}
          {/* Offered whenever the newest message is not what is on
                    screen, which is TWO states rather than one. `aboveTail` is
                    the scroll position; `awayFromTail` is a window fetched
                    around a search hit, whose own bottom is somewhere in the
                    middle of the conversation — there the button is the only way
                    back, and it has to FETCH rather than scroll. */}
          <div
            ref={transcriptFloatsRef}
            data-slot="transcript-floats"
            style={FLOAT_COLUMN_GUTTER}
            className="pointer-events-none relative z-10 h-0 has-[~[data-slot=pinned-request]>[data-answering]]:hidden">
            <JumpToLatest
              endRef={transcriptEndRef}
              visible={(aboveTail || awayFromTail) && !latestCoversLanding}
              count={arrivedBelowCount}
              catchUp={shownCatchUp}
              onRetry={retryCatchUp}
              onJump={awayFromTail ? backToTail : jumpToLatest}
            />
          </div>

          <div
            data-slot="composer-lines"
            style={DOCK_COLUMN_GUTTER}
            className={cn(
              'flex shrink-0 flex-col gap-[6px] pt-[8px] pb-[6px] [&[hidden]]:hidden max-sm:has-[+[data-request-open]]:[&_[data-slot=composer-shelf]:not(:has([data-slot=running-monitors]))]:hidden',
              PANELS_NO_ROOM_CLASS,
            )}>
            {activeRun !== null && activeDecision !== null && decisionShown ? (
              <EpicThreadAsk
                runId={activeRun.id}
                flag={activeRun.flag}
                fallback={
                  <DecisionStrip
                    needsYou={activeDecision.text}
                    still={activeStill}
                    onDismiss={
                      onDismissDecision === undefined
                        ? undefined
                        : () =>
                            onDismissDecision(
                              activeRun.id,
                              activeDecision.finishKey,
                            )
                    }
                  />
                }
              />
            ) : null}
            <WaitingMessagesStrip
              messages={waitingMessages.messages}
              onDeliver={waitingMessages.deliver}
              onRemove={waitingMessages.remove}
            />
            {managerChat ? null : pluginStrip}
            {composerLine}
            {composerShelf}
            {managerChat ? pluginStrip : null}
            {activeRun && !isHosted && !streaming && !activeRun.teamId ? (
              <PromptCacheNotice
                expiresAt={activeRun.promptCacheExpiresAt}
                ttlMs={activeRun.promptCacheTtlMs}
                ttlReason={activeRun.promptCacheTtlReason}
                contextTokens={activeRun.contextTokens}
              />
            ) : null}
            {composerAlert === null ? null : (
              <div data-slot="composer-alert">{composerAlert}</div>
            )}
          </div>

          {/* OUTSIDE the scroller, not `sticky` inside it: a sticky row
                  still belongs to the scrolled content, so it can be scrolled
                  past and it overlaps the messages it floats above. Here the
                  card is a sibling of the transcript and the composer, which
                  makes "always visible while a question is open" a layout
                  fact rather than a scroll-position accident.

                  It sits ABOVE the composer because that is where the answer
                  gets typed — the question and the reply belong on the same
                  edge of the screen. */}
          {docked ? (
            <ComposerPicturesContext.Provider
              value={attachments.attachments.length}>
              <AnsweringContext.Provider value={answeringInDock}>
                <PinnedRequests
                  key={activeRunId ?? undefined}
                  requests={own}
                  others={others}
                  renderCard={(card) =>
                    card.kind === 'sign-ins'
                      ? renderSignInsCard(card.rows)
                      : renderRequestDockCard(card)
                  }
                  askerOf={dockAskerOf}
                  reveal={dockReveal}
                  onRevealed={dockRevealed}
                  onLeave={dockLeft}
                />
              </AnsweringContext.Provider>
            </ComposerPicturesContext.Provider>
          ) : null}
        </StartedWorksScope>
      </SettingsNoticesScope>
    </TranscriptContexts>
  );
}
