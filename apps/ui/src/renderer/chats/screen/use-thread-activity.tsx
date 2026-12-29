import { useMemo } from 'react';

import {
  CHAT_AGENT_KEY,
  computeAgentActivity,
  membersWorkingOnlyInCalls,
  withDurableNodeStatus,
} from '../agent-activity';
import {
  conversationTaskLists,
  type InstanceTaskList,
} from '../agent-instances';
import { memberCallWaits } from '../call-waits';
import { anySubagentRunning } from '../durable-transcript';
import { CHAT_LIVE_KEY } from '../live-text';
import { withDaemonCallEndings } from '../run-state-readouts';
import {
  displayRunStatus,
  endedOnStoppedMonitor,
  isSettledRunStatus,
  waitsOnScript,
} from '../run-status';
import { settleMomentOf } from '../settled-status';
import { subagentIdOf } from '../subagent-payload';
import { taskListsByThread } from '../task-payload';
import { resolveCallChains, runningCallCallees } from '../transcript-groups';
import { agentWaitKeys, anyCallOut, workingRowKeys } from '../working-agents';
import type { OpenRunPart } from './use-open-run';
import type { RequestCardsPart } from './use-request-cards';
import type { RunGroupsPart } from './use-run-groups';
import type { ThreadOpeningPart } from './use-thread-opening';
import type { ThreadSearchPart } from './use-thread-search';
import type { ThreadVocabularyPart } from './use-thread-vocabulary';

/** Who works, waits or is stopped in the open chat. */
export function useThreadActivity({
  openRun,
  runGroups,
  threadSearch,
  requestCards,
  threadOpen,
  vocabulary,
}: {
  openRun: OpenRunPart;
  runGroups: RunGroupsPart;
  threadSearch: ThreadSearchPart;
  requestCards: RequestCardsPart;
  threadOpen: ThreadOpeningPart;
  vocabulary: ThreadVocabularyPart;
}) {
  const {
    awayFromTail,
    streaming,
    holding,
    delegatesOut,
    items,
    rootsIdle,
    shellsOut,
  } = openRun;
  const { heldRunIds } = runGroups;
  const { activeRun } = threadSearch;
  const { runState, transcriptRows, awaitingAnswer } = requestCards;
  const { foldItems, callStarts, nodeReadings, durableEntries } = threadOpen;
  const { wfNodes, runLead } = vocabulary;

  // Live per-agent state for the agents panel, derived purely from the
  // transcript (status items count parallel turns; call items list threads;
  // turn_complete usage carries context/spend).
  const stateCalls = useMemo(
    () => new Map(runState.calls.map((call) => [call.callId, call] as const)),
    [runState.calls],
  );
  const { throughSeq } = runState;
  const windowActivity = useMemo(
    () =>
      computeAgentActivity(
        withDaemonCallEndings(foldItems, stateCalls, { throughSeq }),
        callStarts,
      ),
    [foldItems, callStarts, stateCalls, throughSeq],
  );
  // A node whose status rows are above the loaded page takes its status from
  // the daemon's own `node_state` — see `withDurableNodeStatus`. The run ROW
  // gates a `running` reading, so a daemon that died mid-turn cannot leave a
  // `Working…` row under a finished run.
  const runRowSettled =
    activeRun !== null && isSettledRunStatus(activeRun.status);
  // The team's agents, whose cards the panel draws whatever the window
  // holds — a settled durable row may fill their status in.
  const wfAgentIds = useMemo(
    () => new Set(wfNodes.agents.map((node) => node.id)),
    [wfNodes.agents],
  );
  const activity = useMemo(
    () =>
      withDurableNodeStatus(
        windowActivity,
        nodeReadings,
        runRowSettled,
        !awayFromTail,
        wfAgentIds,
      ),
    [windowActivity, nodeReadings, runRowSettled, awayFromTail, wfAgentIds],
  );
  // Which calls are one CONVERSATION — the rule the transcript's call blocks
  // and the activity fold already apply, read here for the two panel feeds that
  // are keyed by a row's call id (task lists, and the shelf's shell names).
  // The daemon's list of calls names every call's `thread`, where the readings
  // behind `callStarts` are capped — so a conversation older than both the
  // window and that cap still reads as one.
  const callChains = useMemo(() => {
    const starts = new Map<string, { thread: string | null }>(callStarts);
    for (const call of runState.calls) {
      if (!starts.has(call.callId)) {
        starts.set(call.callId, { thread: call.thread });
      }
    }
    return resolveCallChains(foldItems, starts);
  }, [foldItems, callStarts, runState.calls]);
  /**
   * Each agent's OWN task list as it stands now, for the side panel.
   *
   * The panel and not the composer: it is the same kind of derived, per-agent
   * state as the delegate list beside it, and it belongs where a reader already
   * looks for "what is this agent doing". The transcript cards stay as the
   * history of the list moving, exactly as a sub-agent has both a block in the
   * flow and a row in the panel.
   *
   * Keyed by node id (`null` for a 1:1 chat), and a delegate's rows are excluded
   * — its list lives in its own block, whose header carries its count.
   */
  const tasksByAgent = useMemo(() => {
    // Re-keyed to the PANEL's agent ids here rather than in the fold: a 1:1
    // chat's rows carry `nodeId: null` while its agent card is keyed by
    // `CHAT_AGENT_KEY`, and that mapping is this screen's own — the fold has no
    // business knowing it.
    //
    // A LIST per agent, one entry per CONVERSATION it kept a checklist in: a
    // node called several times runs one conversation per call, each numbering
    // its tasks from 1, so the panel draws each under its own instance — and a
    // call that CONTINUED an earlier one's thread is that same conversation, so
    // its list is combined into it (`conversationTaskLists`).
    const raw = new Map<
      string,
      {
        callId: string | null;
        tasks: InstanceTaskList['tasks'];
        snapshot: boolean;
      }[]
    >();
    const add = (
      memberId: string | null,
      callId: string | null,
      tasks: InstanceTaskList['tasks'],
      snapshot: boolean,
    ): void => {
      const key = memberId ?? CHAT_AGENT_KEY;
      const lists = raw.get(key) ?? [];
      lists.push({ callId, tasks, snapshot });
      raw.set(key, lists);
    };
    const byConversation = (): Map<string, InstanceTaskList[]> =>
      new Map(
        [...raw].map(([key, lists]) => [
          key,
          conversationTaskLists(lists, callChains),
        ]),
      );
    // The DAEMON's fold wins, and that is the whole of the fix: it folded every
    // announcement the run has ever written, while the fold below can only see
    // the transcript WINDOW this client loaded. Neither shipped CLI re-states
    // the list — measured, claude sends one-row patches and no snapshot at all —
    // so past `HISTORY_PAGE` items the opening announcement falls out and the
    // local fold reports a total that has shrunk (`3/3` for a list of six).
    //
    // The local fold stays as the fallback rather than being deleted: a run row
    // written before this column existed carries an empty list until its agent
    // announces again, and the transcript can still answer for it meanwhile.
    const folded = activeRun?.taskList ?? [];
    if (folded.length > 0) {
      for (const group of folded) {
        // The group's own `snapshot` flag, which means what the transcript
        // fold's does — so a later call's full restatement replaces the
        // earlier list here exactly as it does on the call's card.
        add(group.memberId, group.callId, group.tasks, group.snapshot);
      }
      return byConversation();
    }
    for (const list of taskListsByThread(transcriptRows, subagentIdOf)) {
      add(list.memberId, list.callId, list.tasks, list.snapshot);
    }
    return byConversation();
  }, [transcriptRows, activeRun?.taskList, callChains]);
  /**
   * The agents whose turn is in flight — the transcript draws each of them a
   * row even when they have nothing to say yet, so the flow never goes silent
   * between a tool batch and the next words.
   *
   * A chat's one agent is running when the run is; a team node is running
   * when it has an unsettled turn. Both are read from state the transcript
   * already derives, so nothing new has to be tracked to answer it.
   */
  const {
    keys: workingAgents,
    waiting: agentWaiting,
    inCalls: agentsInCalls,
  } = useMemo(() => {
    // A window from the MIDDLE of the conversation is history: whatever turn
    // it shows open ended somewhere below it, and what is working now belongs
    // under the tail, which is not on screen. Drawing the row here put a live
    // "Tuning… 224h 12m" under the first message of an archived thread.
    // Nobody works in a run that waits for the user to continue it either.
    if (!activeRun || awayFromTail || heldRunIds.has(activeRun.id)) {
      return {
        keys: new Set<string>(),
        waiting: new Set<string>(),
        inCalls: new Set<string>(),
      };
    }
    const facts = {
      team: Boolean(activeRun.teamId),
      streaming,
      running: activeRun.status === 'running',
      backgroundWork:
        holding.has(activeRun.id) || delegatesOut.has(activeRun.id),
      membersInTurn: [...activity]
        .filter(
          ([memberId, nodeActivity]) =>
            memberId !== CHAT_AGENT_KEY && nodeActivity.activeTurns > 0,
        )
        .map(([memberId]) => memberId),
      lead: runLead,
      callees: new Set(runningCallCallees(runState.calls).values()),
      inCalls: membersWorkingOnlyInCalls(activity, runLead),
      callsOut: anyCallOut(runState.calls),
      awaitingAnswer,
    };
    const keys = workingRowKeys(facts, CHAT_LIVE_KEY);
    return {
      keys,
      waiting: agentWaitKeys(facts, keys),
      inCalls: facts.inCalls,
    };
  }, [
    activeRun,
    activity,
    awaitingAnswer,
    awayFromTail,
    streaming,
    holding,
    delegatesOut,
    runLead,
    runState.calls,
    heldRunIds,
  ]);
  /**
   * The badge for the run currently on screen.
   *
   * Only the ACTIVE run gets this treatment, and that is a limit of what is
   * knowable rather than an oversight: `streaming` and `awaitingAnswer` are both
   * derived from the open transcript's items, and the renderer holds no items
   * for a chat it is not looking at. A background row keeps the daemon's own
   * status, which the client-wide `run_status` broadcast already keeps honest.
   */
  /**
   * The run's row has SETTLED — whatever it settled as.
   *
   * `completed` is included, and it did not used to be. The reasoning against
   * it was that a `completed` row is the stale value this signal exists to
   * override, so treating it as a stop would let the badge suppress itself —
   * true only while the override was the FACT of a delegate being unreturned.
   * It is not: `subagentBlockStatus` reads the moment, so a delegate that has
   * produced rows since the settle is still working and still overrides the
   * row, which is the case the signal was written for (a run row reading
   * `completed` while delegates were visibly working — and the daemon flips
   * that row back to `running` for it besides).
   *
   * What excluding `completed` cost is the opposite failure, with no way out of
   * it: a turn whose delegate never reported left the badge reading `running`
   * for good — no process, no rows, no settle the notification rules could see.
   * That is the reported "the sub-agent is done and the status never changed",
   * and the reported "I get no notification when a chat finishes".
   */
  const runRowStopped =
    activeRun !== null && isSettledRunStatus(activeRun.status);
  /**
   * WHEN it stopped, which is what a delegate's status is actually read
   * against — see {@link subagentBlockStatus}. The run row's own `updatedAt` is
   * the settle moment and not merely the newest thing about the run: items do
   * not touch that row, so it stands still while a delegate keeps writing
   * (measured — run `d8cb70c0` carries an `updatedAt` 149s BEFORE its own last
   * item), which is exactly the gap that makes "has this delegate spoken
   * since?" answerable.
   */
  const runStoppedAt = useMemo(
    () => (runRowStopped ? settleMomentOf(activeRun, items) : null),
    [runRowStopped, activeRun, items],
  );
  /**
   * A delegate of this run that is AUDIBLE — still writing rows.
   *
   * Narrowed from "is any delegate out" for the turn-end notification: the
   * reading it fires on leaves out a delegate the CLI only declared out, which
   * the run ROW counts (`subagentsOut`, see below). Cursor's background
   * delegates are permanently that second kind, since their steps never reach
   * this wire, so folding them in here would keep a finished cursor run from
   * ever announcing its end. The badge reads both kinds as `running`.
   */
  const subagentRunning = useMemo(
    () => anySubagentRunning(durableEntries, runStoppedAt),
    [durableEntries, runStoppedAt],
  );
  /**
   * The badge reading WITHOUT the background-command clause — what the run
   * would say if the only question were whether its agent is working.
   *
   * It exists because the two readings are owed to different consumers. The
   * notification and the unseen mark fire on the transition INTO a settled
   * status, and both mean "your agent has stopped, come and look" — which a
   * `pnpm dev` running on in the background does not change. Feeding them the
   * badge below would have suppressed the turn-end banner and the unread dot
   * for every chat that left a command running, which is most of them.
   *
   * So the divergence is deliberate and narrow, against the rule those hooks
   * are documented with ("the SAME status the sidebar badge shows"): the
   * banner reports the TURN ending, the badge reports what is still out. Two
   * facts, not one fact spelled two ways.
   */
  const asksUser =
    awaitingAnswer.size > 0 || (activeRun?.awaiting ?? null) !== null;
  const agentRunStatus = useMemo(
    () =>
      activeRun
        ? displayRunStatus({
            status: activeRun.status,
            streaming,
            awaitingAnswer: asksUser || heldRunIds.has(activeRun.id),
            subagentRunning,
            heldForBackgroundWork: holding.has(activeRun.id),
            teamLeadsDone: rootsIdle.has(activeRun.id),
          })
        : 'pending',
    [
      activeRun,
      streaming,
      asksUser,
      subagentRunning,
      holding,
      rootsIdle,
      heldRunIds,
    ],
  );
  const activeRunStatus = useMemo(
    () =>
      activeRun
        ? displayRunStatus({
            status: activeRun.status,
            streaming,
            awaitingAnswer: asksUser || heldRunIds.has(activeRun.id),
            subagentRunning,
            heldForBackgroundWork: holding.has(activeRun.id),
            // The RUN ROW's count, not this thread's transcript — the same
            // fact the unfocused rows read, which is the whole of the
            // blinking fix. See {@link rowRunStatus}.
            shellsRunning: shellsOut.has(activeRun.id),
            // Row-carried like the shells beside it, and for the identical
            // reason: derived from THIS thread's transcript it would be
            // knowable for the open chat and no other, so the badge would
            // change when the user looked away.
            subagentsOut: delegatesOut.has(activeRun.id),
            monitorsRunning: activeRun.monitorsOpen > 0,
            monitorStopped: endedOnStoppedMonitor(activeRun),
            callsWaiting: activeRun.callsWaiting,
            scriptWaiting: waitsOnScript(activeRun),
          })
        : 'pending',
    [
      activeRun,
      streaming,
      asksUser,
      subagentRunning,
      holding,
      shellsOut,
      delegatesOut,
      heldRunIds,
    ],
  );
  /**
   * The settle moment the transcript reads — WHEN this run stopped, or null
   * while it has not.
   *
   * Broader than {@link runStoppedAt} on purpose, and the two must not be
   * merged: that one answers "did the run stop for a reason that outranks a
   * delegate still being out", so it deliberately excludes `completed`; this
   * one drives the blocks themselves, where a completed run genuinely does end
   * a tool call that never returned. What both now share is that a settle is a
   * MOMENT — a delegate that has produced rows since is working, whichever
   * predicate said the run was over.
   */
  const activeRunSettledAt = useMemo(
    () =>
      isSettledRunStatus(activeRunStatus)
        ? settleMomentOf(activeRun, items)
        : null,
    [activeRun, activeRunStatus, items],
  );
  const daemonOpenCalls = useMemo(
    () => runningCallCallees(runState.calls),
    [runState.calls],
  );
  const memberWaits = useMemo(
    () => memberCallWaits(items, runState.calls, activeRun?.callsWaiting),
    [items, runState.calls, activeRun?.callsWaiting],
  );

  return {
    workingAgents,
    daemonOpenCalls,
    memberWaits,
    agentWaiting,
    agentsInCalls,
    stateCalls,
    windowActivity,
    activeRunStatus,
    activity,
    callChains,
    tasksByAgent,
    agentRunStatus,
    activeRunSettledAt,
  };
}

export type ThreadActivityPart = ReturnType<typeof useThreadActivity>;
