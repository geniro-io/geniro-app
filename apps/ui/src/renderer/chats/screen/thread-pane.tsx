import { useRef } from 'react';

import { cn } from '../../components/ui/utils';
import { WaitingChatHeader } from '../chat-header';
import { proofCount } from '../goal-state';
import { awaitingKindOf } from '../pinned-requests';
import { lastActivityOf } from '../run-order';
import { threadWaitsOf } from '../run-status';
import { halfPropsOf } from '../split-pane';
import { ActiveHalfBar, HalfHead } from '../split-parts';
import { ThreadFindBar } from '../thread-find-bar';
import { useRoomOverKeyboard } from '../use-room-over-keyboard';
import { BrowserAwareHeader } from './browser-aware-header';
import type { ChatsScreen } from './chats-screen';
import { ThreadDock } from './thread-dock';
import { ThreadTranscript } from './thread-transcript';
import type { AgentFactsPart } from './use-agent-facts';
import type { CallRevealPart } from './use-call-reveal';
import type { ChatCommandsPart } from './use-chat-commands';
import type { ChatsShellPart } from './use-chats-shell';
import type { ComposerDraftsPart } from './use-composer-drafts';
import type { ComposerShelfPart } from './use-composer-shelf';
import type { FollowUpsPart } from './use-follow-ups';
import type { InspectorPanelPart } from './use-inspector-panel';
import type { NewChatChoicesPart } from './use-new-chat-choices';
import type { OpenRunPart } from './use-open-run';
import type { ReaderPlacePart } from './use-reader-place';
import type { RequestCardsPart } from './use-request-cards';
import type { RunGroupsPart } from './use-run-groups';
import type { RunSettingsPart } from './use-run-settings';
import type { SkillMenuPart } from './use-skill-menu';
import type { TeamSnapshotPart } from './use-team-snapshot';
import type { ThreadActivityPart } from './use-thread-activity';
import type { ThreadChangesPart } from './use-thread-changes';
import type { ThreadChipsPart } from './use-thread-chips';
import type { ThreadComposerPart } from './use-thread-composer';
import type { ThreadGoalsPart } from './use-thread-goals';
import type { ThreadLifecyclePart } from './use-thread-lifecycle';
import type { ThreadLoadersPart } from './use-thread-loaders';
import type { ThreadNoticesPart } from './use-thread-notices';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { ThreadPagesPart } from './use-thread-pages';
import type { ThreadProcessesPart } from './use-thread-processes';
import type { ThreadProgressPart } from './use-thread-progress';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadSignInsPart } from './use-thread-sign-ins';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';
import type { ThreadWorkPart } from './use-thread-work';
import type { TranscriptEntriesPart } from './use-transcript-entries';
import type { TranscriptScrollPart } from './use-transcript-scroll';

/** The open chat: header, transcript and composer. */
export function ThreadPane({
  screen,
  shell,
  composerDrafts,
  choices,
  place,
  openRun,
  runGroups,
  agentFacts,
  transcriptScroll,
  threadSearch,
  runSettings,
  loaders,
  lifecycle,
  followUps,
  requestCards,
  threadOpen,
  threadChanges,
  vocabulary,
  skillMenu,
  teamSnapshot,
  threadActivity,
  entries,
  callReveal,
  inspector,
  progress,
  processes,
  goalParts,
  threadWork,
  threadPages,
  signInParts,
  threadNotices,
  commands,
  shelf,
  threadComposer,
  chips,
  activeRunId,
}: {
  screen: ChatsScreen;
  shell: ChatsShellPart;
  composerDrafts: ComposerDraftsPart;
  choices: NewChatChoicesPart;
  place: ReaderPlacePart;
  openRun: OpenRunPart;
  runGroups: RunGroupsPart;
  agentFacts: AgentFactsPart;
  transcriptScroll: TranscriptScrollPart;
  threadSearch: ThreadSearchPart;
  runSettings: RunSettingsPart;
  loaders: ThreadLoadersPart;
  lifecycle: ThreadLifecyclePart;
  followUps: FollowUpsPart;
  requestCards: RequestCardsPart;
  threadOpen: ThreadOpeningPart;
  threadChanges: ThreadChangesPart;
  vocabulary: ThreadVocabularyPart;
  skillMenu: SkillMenuPart;
  teamSnapshot: TeamSnapshotPart;
  threadActivity: ThreadActivityPart;
  entries: TranscriptEntriesPart;
  callReveal: CallRevealPart;
  inspector: InspectorPanelPart;
  progress: ThreadProgressPart;
  processes: ThreadProcessesPart;
  goalParts: ThreadGoalsPart;
  threadWork: ThreadWorkPart;
  threadPages: ThreadPagesPart;
  signInParts: ThreadSignInsPart;
  threadNotices: ThreadNoticesPart;
  commands: ChatCommandsPart;
  shelf: ComposerShelfPart;
  threadComposer: ThreadComposerPart;
  chips: ThreadChipsPart;
  activeRunId: string;
}): React.JSX.Element {
  const { hosted, awaitingReplyRunIds, terminalSlotRef, split } = screen;
  const { phoneViewport, narrowViewport, pane } = shell;
  const { phoneDetailPage } = openRun;
  const { heldRunIds } = runGroups;
  const {
    activeRun,
    searchOpen,
    chatSearch,
    closeChatSearch,
    jumpToSeq,
    machineSilentSince,
  } = threadSearch;
  const { handleUnarchiveOpenRun } = lifecycle;
  const { activeRunStatus } = threadActivity;
  const { awaitingRequests } = entries;
  const {
    inspectorOpen,
    openInspector,
    toggleInspector,
    listCollapsed,
    showList,
  } = inspector;
  const { activeActivity } = processes;
  const { runGoals, openGoalsView } = goalParts;
  const { browserEnabled } = threadPages;
  const { decidingRuns } = threadNotices;
  const { phoneBack, wayBackToPage, wayBack } = commands;
  const { openThreadLabel, hostedChrome, phoneNeedsYou } = threadComposer;
  const { chatActionsOf } = chips;
  const paneRef = useRef<HTMLElement>(null);
  useRoomOverKeyboard(paneRef);
  const half =
    split === null || !pane.pair
      ? null
      : {
          active: pane.focused,
          onClose: () => split.split.close(split.id),
        };
  return (
    <section
      ref={paneRef}
      data-chat-page=""
      {...halfPropsOf(
        split,
        split?.id ?? 'main',
        activeRun === null ? 'Chat' : openThreadLabel(activeRun),
      )}
      className={
        (phoneViewport && inspectorOpen) || pane.hidden
          ? 'hidden'
          : cn(
              'flex min-h-0 flex-col',
              half !== null && 'relative min-w-0',
              pane.half === 'right' && 'border-l border-border',
              // What finds no room over a phone's keyboard even so (`use-room-over-keyboard.ts`) scrolls under the header.
              'max-sm:scroll-pt-[56px] max-sm:overflow-x-hidden max-sm:overflow-y-auto max-sm:overscroll-none max-sm:data-searching:overflow-hidden max-sm:[&>[data-slot=chat-header]]:sticky max-sm:[&>[data-slot=chat-header]]:top-0 max-sm:[&>[data-slot=chat-header]]:z-20 max-sm:[&>[data-slot=chat-header]]:bg-background',
            )
      }>
      {half?.active === true ? <ActiveHalfBar /> : null}
      {activeRun === null && half !== null ? (
        <HalfHead
          title="Opening the chat…"
          half={half}
          onShowList={listCollapsed && pane.leftmost ? showList : undefined}
        />
      ) : null}
      {activeRun && hosted?.hideHeader !== true ? (
        <BrowserAwareHeader
          browserEnabled={browserEnabled}
          label={openThreadLabel(activeRun)}
          {...chatActionsOf(activeRun)}
          status={activeRunStatus}
          awaiting={
            heldRunIds.has(activeRun.id)
              ? 'continue'
              : (activeRun.awaiting ?? awaitingKindOf(awaitingRequests))
          }
          lastActivityAt={lastActivityOf(activeRun)}
          detailsOpen={inspectorOpen}
          onToggleDetails={() =>
            narrowViewport
              ? openInspector('list')
              : toggleInspector(
                  split?.split.justActivated() === true || !inspectorOpen,
                )
          }
          half={half ?? hostedChrome.half}
          waits={threadWaitsOf(activeRun, machineSilentSince)}
          activity={activeActivity}
          deciding={decidingRuns.has(activeRun.id)}
          awaitingReply={awaitingReplyRunIds.has(activeRun.id)}
          startedFrom={activeRun.startedFrom}
          onUnarchive={() => handleUnarchiveOpenRun(activeRun.id)}
          onBack={
            narrowViewport && phoneDetailPage
              ? phoneBack
              : (hostedChrome.onBack ?? wayBackToPage?.go)
          }
          backLabel={narrowViewport ? wayBack?.label : wayBackToPage?.label}
          waiting={
            narrowViewport && phoneDetailPage
              ? phoneNeedsYou
              : hostedChrome.waiting
          }
          onShowList={
            listCollapsed && pane.leftmost
              ? showList
              : (hostedChrome.onShowList ?? undefined)
          }
          proof={proofCount(runGoals?.goals ?? [])}
          onOpenGoals={openGoalsView}
        />
      ) : threadOpen.threadOpening && phoneViewport && !hosted?.hideHeader ? (
        <WaitingChatHeader
          title={hosted?.title}
          onBack={narrowViewport ? phoneBack : hostedChrome.onBack}
          backLabel={wayBack?.label}
          waiting={narrowViewport ? phoneNeedsYou : hostedChrome.waiting}
        />
      ) : null}
      {activeRunId === null || !searchOpen ? null : (
        <ThreadFindBar
          search={chatSearch}
          onClose={closeChatSearch}
          onJump={jumpToSeq}
        />
      )}

      {/* Stating the x axis is NOT redundant beside `overflow-y-auto`.
                  CSS resolves a `visible` axis to `auto` whenever the other
                  axis scrolls, so this box was a horizontal scroller by
                  omission — measured at 1100px wide: scrollWidth 759 against
                  clientWidth 620, and the whole conversation could be dragged
                  sideways off its own pane.

                  `hidden` and not `clip`, which was tried: CSS computes a
                  `clip` axis back to `hidden` as soon as its neighbour
                  scrolls, so the two are the same declaration here and only
                  one of them says what the browser will do.

                  Nothing reachable is lost: every genuinely wide thing in a
                  transcript (a fenced code block, a GFM table) is its OWN
                  `overflow-x-auto` box and still scrolls inside itself, and
                  the sources that overflowed as TEXT (long URLs, inline code
                  holding a path) are fixed where they render, in
                  `markdown-content.tsx`.

                  Below ~1000px `scrollWidth` still reads wider than
                  `clientWidth` — Chromium counts layout overflow those inner
                  scroll containers have already clipped. Verified in the
                  browser that it is inert: at 900px a horizontal wheel gesture
                  and a `scrollIntoView` on the widest descendant both leave
                  `scrollLeft` at 0. */}
      {/* `overflow-anchor: none` is what keeps the tail FOLLOWING,
                  and it is the fix for a reported defect rather than a
                  precaution: "я делаю latest… он какое-то время работает, я
                  отхожу, и он перестаёт это делать", with the reporter's own
                  guess that it happens around a task list.

                  Chromium's scroll anchoring adjusts `scrollTop` on its own
                  whenever content ABOVE the viewport changes height, to keep
                  what you are looking at still. A superseded task card
                  collapsing eight rows to one is exactly that, and the
                  adjustment is indistinguishable from a scroll: it reaches
                  `nextFollowState` as `scrollTop` moving UP, which is the one
                  thing that means "the user is reading something back there" —
                  so the follow switched itself off, permanently, while nobody
                  was touching anything.

                  MEASURED in the running app on this scroller: insert a 600px
                  block above the viewport and remove it again, and the tail
                  stopped following (a later 500px growth left the viewport
                  442px short); with anchoring off, both the removal and the
                  growth left it at 0.

                  Fixed HERE rather than in `nextFollowState`, and the
                  alternative is worth recording because it looks reasonable:
                  ignoring any position change that came with a height change
                  would also silence anchoring — and would silence the USER at
                  the same time, since a streaming transcript grows on almost
                  every frame, so scrolling up mid-turn to read something would
                  no longer register at all. That is the original complaint,
                  reintroduced to fix its sequel.

                  It also de-conflicts the paging path below, which preserves
                  the reader's place itself (`scrollTop += ` the height that
                  arrived) — with anchoring on, that adjustment was applied on
                  top of the browser's own. */}
      {/* `[&>*:first-child]:mt-auto` bottom-anchors a SHORT
                    conversation: the free space goes above the first row, so a
                    two-message thread sits just over the composer instead of
                    hanging from the top of the pane with the gap below it —
                    measured at 490px of an empty 672px transcript. Once the
                    content is taller than the pane the auto margin resolves to
                    zero and this does nothing at all, which is why it needs no
                    branch on item count.

                    An auto MARGIN on the first child, not `justify-end` on the
                    container: in a scrolling flex box, end-justification pushes
                    overflow past the scroll origin, where it cannot be reached
                    by scrolling up. The margin has no such failure mode. */}
      <ThreadTranscript
        screen={screen}
        shell={shell}
        composerDrafts={composerDrafts}
        place={place}
        openRun={openRun}
        transcriptScroll={transcriptScroll}
        threadSearch={threadSearch}
        loaders={loaders}
        requestCards={requestCards}
        threadOpen={threadOpen}
        threadChanges={threadChanges}
        vocabulary={vocabulary}
        teamSnapshot={teamSnapshot}
        entries={entries}
        callReveal={callReveal}
        inspector={inspector}
        progress={progress}
        processes={processes}
        threadWork={threadWork}
        signInParts={signInParts}
        threadNotices={threadNotices}
        shelf={shelf}
        threadComposer={threadComposer}
        activeRunId={activeRunId}
      />

      {/* No rule above the composer. The card below already has
                        its own border and its own shadow, so the hairline was
                        a second edge a few pixels above the first — it read as
                        a stray line across the pane rather than as the
                        boundary of anything. The transcript's own scroll and
                        the card's elevation are what separate the two. */}
      <ThreadDock
        screen={screen}
        shell={shell}
        composerDrafts={composerDrafts}
        choices={choices}
        place={place}
        openRun={openRun}
        agentFacts={agentFacts}
        threadSearch={threadSearch}
        runSettings={runSettings}
        lifecycle={lifecycle}
        followUps={followUps}
        threadChanges={threadChanges}
        vocabulary={vocabulary}
        skillMenu={skillMenu}
        teamSnapshot={teamSnapshot}
        requestCards={requestCards}
        entries={entries}
        processes={processes}
        goalParts={goalParts}
        threadWork={threadWork}
        signInParts={signInParts}
        shelf={shelf}
        threadComposer={threadComposer}
        chips={chips}
      />
      <div ref={pane.pair ? undefined : terminalSlotRef} className="shrink-0" />
    </section>
  );
}
