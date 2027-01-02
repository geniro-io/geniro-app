import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { ItemKind } from '../../runs/runs.types';
import {
  type AnswerMarkOutcome,
  type AnswerMarkPayload,
  type AnswerMessage,
  COMPACTION_RECORDS_NOTHING,
  type ItemWire,
  type PullRequestOutcome,
  type RowOrigin,
  type RunGoal,
  type RunOutcomeInput,
  type RunOutcomePayload,
  type RunOutcomeWriteOutcome,
  type ThreadOutcomeInput,
  type ThreadOutcomePayload,
  type ThreadOutcomeWriteOutcome,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { unprovenGoals } from '../utils/goal-check-rules';
import { parseJsonColumn } from '../utils/json-util';
import { KeyedChain } from '../utils/keyed-chain';
import { managerReplyKeyOf } from '../utils/manager-reply';
import {
  pullRequestLabel,
  pullRequestOutcomeKey,
} from '../utils/pull-request-ref';
import { originFields } from '../utils/row-origin';
import {
  openGoalsRefusal,
  readRunGoals,
  readThreadOutcome,
  threadOutcomeOf,
  unprovenGoalsRefusal,
  unprovenReason,
  writeThreadOutcome,
} from '../utils/run-goals';
import { librarySlugOf } from '../utils/run-kind';
import {
  parsePullRequestUrl,
  type PullRequestIdentity,
  readRunOutcomes,
  withRunOutcome,
} from '../utils/run-outcomes';
import { AgentEventBus } from './agent-events.bus';
import { ChatArtifactsService } from './chat-artifacts.service';
import { GoalProofService } from './goal-proof.service';
import { GoalWritersBroker } from './goal-writers.broker';
import { GoalsService } from './goals.service';
import { HostSinkBroker, type HostSinkUnavailable } from './host-sink.broker';
import { PullRequestCaptureService } from './pull-request-capture.service';
import { RunOutcomeHistoryService } from './run-outcome-history.service';

/** How many of the user's newest messages are looked at for the one an answer names. */
const REPLIES_READ = 200;

/** The conversation behind a `record_outcome` call. */
export interface RunOutcomeRecorder {
  memberId: string;
  /** Null for the member's own conversation. */
  conversationId: string | null;
  /** The call that conversation is answering right now, if any. */
  callId: string | null;
}

/**
 * One agent's end of `record_outcome`, installed by whatever runs it — a
 * team pass for each member, a chat for each turn: the run's seq-allocating
 * write, and which conversation a caller key is.
 */
export interface RunOutcomeSink {
  persistItem(
    memberId: string | null,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
  ): Promise<ItemWire>;
  recorder(caller: string): RunOutcomeRecorder;
  /** Whether this caller's turn is a compaction geniro asked for, which answers nothing. */
  compacting?(caller: string): boolean;
}

/**
 * `record_outcome`: an agent records how its thread ended (a `thread_outcome`
 * row, the newest kept in `Run.threadOutcome`), or where one pull request of
 * its run ended up. The `run_outcome` row is the record; the run's `runOutcomes`
 * column keeps the newest per pull request for the run's wire projection, and
 * the stats module copies each row into its ledger (`RunOutcomeLedgerService`
 * there), which outlives the run.
 *
 * `questionsAsked` is counted by {@link RunOutcomeHistoryService} over every
 * question card of the run, never taken from the agent: a remembered number
 * drifts, the rows do not.
 */
@Injectable()
export class RunOutcomeBroker extends HostSinkBroker<RunOutcomeSink> {
  private readonly log = new Logger(RunOutcomeBroker.name);
  /** Per run, the tail of its write chain. */
  private readonly writes = new KeyedChain();
  /** Per run, why its last success was refused, while no outcome came since. */
  private readonly refused = new Map<string, string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly history: RunOutcomeHistoryService,
    private readonly captures: PullRequestCaptureService,
    private readonly bus: AgentEventBus,
    private readonly artifacts: ChatArtifactsService,
    private readonly goalWriters: GoalWritersBroker,
    /** The goals as they stand and the code their checks ran on. Optional for the positional specs. */
    @Optional() private readonly goals?: GoalsService,
    @Optional() private readonly proofs?: GoalProofService,
    @Optional() private readonly itemDao?: ItemDao,
  ) {
    super();
  }

  /** Whether this member is offered `record_outcome`. */
  canUse(runId: string, memberId: string): boolean {
    return this.has(runId, memberId);
  }

  async record(
    runId: string,
    memberId: string,
    caller: string,
    input: RunOutcomeInput,
    origin?: RowOrigin,
  ): Promise<RunOutcomeWriteOutcome | HostSinkUnavailable> {
    return this.deliver(
      runId,
      memberId,
      'no team pass is running that could record it',
      'record a pull request outcome',
      (sink) =>
        this.writes.run(runId, () =>
          this.recordNow(runId, memberId, caller, input, sink, origin),
        ),
    );
  }

  async recordThread(
    runId: string,
    memberId: string,
    caller: string,
    input: ThreadOutcomeInput,
    origin?: RowOrigin,
  ): Promise<ThreadOutcomeWriteOutcome | HostSinkUnavailable> {
    return this.deliver(
      runId,
      memberId,
      'no pass is running that could record it',
      'record how the thread ended',
      async (sink) => {
        if (sink.compacting?.(caller) === true) {
          return { status: 'refused', reason: COMPACTION_RECORDS_NOTHING };
        }
        if (input.kind === 'success') {
          // Read before the chain: it asks the Mac's window which code is there.
          await this.proofs?.refresh(runId);
        }
        return this.writes.run(runId, () =>
          this.recordThreadNow(runId, memberId, caller, input, sink, origin),
        );
      },
    );
  }

  /**
   * Mark one message of the thread as the answer the user asked for. Only the
   * thread's own flow has one: an agent answering a call replies to its caller.
   * `replyTo` names the user's message from the manager's chat it answers, which
   * is what carries it there.
   */
  async markAnswer(
    runId: string,
    memberId: string,
    caller: string,
    message: AnswerMessage,
    origin?: RowOrigin,
    replyTo: string | null = null,
  ): Promise<AnswerMarkOutcome | HostSinkUnavailable> {
    return this.deliver(
      runId,
      memberId,
      'no pass is running that could record it',
      'mark the answer',
      (sink) =>
        this.writes.run(runId, async () => {
          if (sink.compacting?.(caller) === true) {
            return { status: 'compacting' };
          }
          const recorder = sink.recorder(caller);
          if (recorder.callId !== null || recorder.conversationId !== null) {
            return { status: 'in-call' };
          }
          if (replyTo !== null && !(await this.isReply(runId, replyTo))) {
            return { status: 'unknown-reply' };
          }
          const payload: AnswerMarkPayload = {
            message,
            nodeId: recorder.memberId,
            ...originFields(origin),
            ...(replyTo === null ? {} : { replyTo }),
          };
          const item = await sink.persistItem(
            memberId,
            'answer_mark',
            null,
            payload,
          );
          return { status: 'recorded', seq: item.seq };
        }),
    );
  }

  private async isReply(runId: string, key: string): Promise<boolean> {
    const rows = await this.itemDao?.newestUserMessages(
      runId,
      REPLIES_READ,
      this.em.fork(),
    );
    return (
      rows?.some(
        (row) => managerReplyKeyOf(parseJsonColumn(row.payload)) === key,
      ) === true
    );
  }

  /** Every pull request of the thread is merged, so what outcome `seq` asked for is done. */
  async closeMerged(runId: string, seq: number): Promise<void> {
    await this.writes.run(runId, async () => {
      const em = this.em.fork();
      const run = await this.runDao.getById(runId, em);
      const standing = readThreadOutcome(run?.threadOutcome ?? null);
      if (
        run === null ||
        standing?.seq !== seq ||
        standing.mergedAt !== undefined
      ) {
        return;
      }
      const outcome = { ...standing, mergedAt: new Date().toISOString() };
      await this.runDao.updateWithoutActivity(
        runId,
        { threadOutcome: writeThreadOutcome(outcome) },
        em,
      );
      this.bus.publishRunStatus({
        runId,
        status: null,
        outcome: threadOutcomeOf(outcome, readRunGoals(run.goals)),
      });
    });
  }

  forgetRun(runId: string): void {
    this.refused.delete(runId);
  }

  /** One feed line per refusal; the same one again in a row says nothing new. */
  private async noteRefusal(
    runId: string,
    unproven: readonly RunGoal[],
    goals: readonly RunGoal[],
  ): Promise<void> {
    const why = unproven
      .map((goal) => `${goal.id}: ${unprovenReason(goal)}`)
      .join('; ');
    if (this.refused.get(runId) === why) {
      return;
    }
    this.refused.set(runId, why);
    const counted = goals.filter((goal) => goal.status !== 'dropped').length;
    await this.goals?.note(runId, {
      kind: 'success_refused',
      goalIds: unproven.map((goal) => goal.id),
      title: 'Success not recorded',
      detail: `${unproven.length} of ${counted} goals ${unproven.length === 1 ? 'is' : 'are'} not proven`,
    });
  }

  private async recordThreadNow(
    runId: string,
    memberId: string,
    caller: string,
    input: ThreadOutcomeInput,
    sink: RunOutcomeSink,
    origin: RowOrigin | undefined,
  ): Promise<ThreadOutcomeWriteOutcome> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      return { status: 'refused', reason: 'this run no longer exists' };
    }
    const recorder = sink.recorder(caller);
    const goals =
      (await this.goals?.settledList(runId)) ?? readRunGoals(run.goals);
    if (input.kind === 'success') {
      const unproven = unprovenGoals(goals);
      const open = this.goalWriters.canWrite(
        runId,
        memberId,
        recorder.conversationId,
      )
        ? goals.filter(
            (goal) => goal.status === 'open' && goal.check === undefined,
          )
        : [];
      if (unproven.length > 0) {
        await this.noteRefusal(runId, unproven, goals);
        return {
          status: 'refused',
          reason: unprovenGoalsRefusal(unproven, open),
        };
      }
      if (open.length > 0) {
        return { status: 'refused', reason: openGoalsRefusal(open) };
      }
    }
    this.refused.delete(runId);
    let published: boolean;
    try {
      published =
        input.mainPage !== null &&
        (await this.artifacts.read(runId)).artifacts.some(
          (page) => page.artifactId === input.mainPage,
        );
    } catch (err) {
      if (err instanceof NotFoundException) {
        return { status: 'refused', reason: 'this run no longer exists' };
      }
      throw err;
    }
    const mainPage = published ? input.mainPage : null;
    const standing = readThreadOutcome(run.threadOutcome);
    const action = input.needsYou ? (input.action ?? null) : null;
    if (
      standing?.seq !== null &&
      standing?.seq !== undefined &&
      standing.kind === input.kind &&
      standing.summary === input.summary &&
      (standing.needsYou ?? null) === input.needsYou &&
      (standing.action ?? null) === action &&
      standing.mergedAt === undefined &&
      (standing.mainPage ?? null) === mainPage &&
      !(await this.history.repeatIsNews(
        runId,
        standing.seq,
        input.needsYou !== null,
        em,
      ))
    ) {
      return { status: 'unchanged', seq: standing.seq };
    }
    const asked = {
      ...(input.needsYou === null ? {} : { needsYou: input.needsYou }),
      ...(mainPage === null ? {} : { mainPage }),
    };
    const payload: ThreadOutcomePayload = {
      kind: input.kind,
      summary: input.summary,
      teamSlug: librarySlugOf(run.teamId),
      nodeId: recorder.memberId,
      conversationId: recorder.conversationId,
      ...(recorder.callId === null ? {} : { callId: recorder.callId }),
      ...asked,
      ...(input.kind === 'success' ? proofsOf(goals) : {}),
      ...originFields(origin),
    };
    const item = await sink.persistItem(
      memberId,
      'thread_outcome',
      null,
      payload,
    );
    const outcome = {
      kind: input.kind,
      summary: input.summary,
      source: 'recorded' as const,
      seq: item.seq,
      at: item.createdAt,
      ...asked,
      ...(action === null ? {} : { action }),
    };
    try {
      await this.runDao.updateWithoutActivity(
        runId,
        { threadOutcome: writeThreadOutcome(outcome) },
        em,
      );
    } catch (err) {
      this.log.warn(
        `run ${runId} recorded thread outcome ${item.seq} but could not update its column: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.bus.publishRunStatus({
      runId,
      status: null,
      outcome: threadOutcomeOf(outcome, goals),
    });
    return input.mainPage === null || mainPage !== null
      ? { status: 'recorded', seq: item.seq }
      : { status: 'recorded', seq: item.seq, droppedMainPage: input.mainPage };
  }

  private async recordNow(
    runId: string,
    memberId: string,
    caller: string,
    input: RunOutcomeInput,
    sink: RunOutcomeSink,
    origin: RowOrigin | undefined,
  ): Promise<RunOutcomeWriteOutcome> {
    const pullRequest = parsePullRequestUrl(input.prUrl);
    if (pullRequest === null) {
      return {
        status: 'refused',
        reason:
          'pr_url is not a GitHub pull request or GitLab merge request URL (https://github.com/<owner>/<repo>/pull/<number> or https://<host>/<path>/-/merge_requests/<number>)',
      };
    }
    if (pullRequest.number !== input.prNumber) {
      return {
        status: 'refused',
        reason: `pr_number ${input.prNumber} does not match pr_url, which names ${pullRequestLabel(pullRequest)}`,
      };
    }
    const em = this.em.fork();
    const run = await this.runDao.outcomeContextOf(runId, em);
    if (run === null) {
      return { status: 'refused', reason: 'this run no longer exists' };
    }
    const key = pullRequestOutcomeKey(pullRequest);
    const history = await this.history.read(runId, undefined, em);
    const newest = history.pullRequests.find(
      (entry) => pullRequestOutcomeKey(entry) === key,
    )?.outcomes[0];
    // A column write that failed earlier is caught up by the next call, for
    // whichever pull request it records.
    const column = readRunOutcomes(run.runOutcomes);
    const lagging = history.pullRequests.flatMap((entry) => {
      const outcome = entry.outcomes[0];
      return outcome !== undefined &&
        column.get(pullRequestOutcomeKey(entry))?.seq !== outcome.seq
        ? [{ pullRequest: entry, outcome }]
        : [];
    });
    const reviewRounds = input.reviewRounds ?? newest?.reviewRounds ?? null;
    if (
      newest !== undefined &&
      newest.draft === input.draft &&
      newest.reviewRounds === reviewRounds &&
      newest.acceptance === input.acceptance
    ) {
      if (lagging.length > 0) {
        await this.writeColumn(runId, run.runOutcomes, lagging, em);
      }
      return { status: 'unchanged', seq: newest.seq, reviewRounds };
    }
    const questionsAsked = history.questionsAsked;
    const recorder = sink.recorder(caller);
    const payload: RunOutcomePayload = {
      prOwner: pullRequest.owner,
      prRepo: pullRequest.repo,
      prNumber: pullRequest.number,
      prUrl: pullRequest.url ?? input.prUrl,
      draft: input.draft,
      reviewRounds,
      acceptance: input.acceptance,
      questionsAsked,
      ...(input.summary === null ? {} : { summary: input.summary }),
      teamSlug: librarySlugOf(run.teamId),
      nodeId: recorder.memberId,
      conversationId: recorder.conversationId,
      ...(recorder.callId === null ? {} : { callId: recorder.callId }),
      ...originFields(origin),
    };
    const item = await sink.persistItem(memberId, 'run_outcome', null, payload);
    await this.writeColumn(
      runId,
      run.runOutcomes,
      [
        ...lagging.filter(
          (entry) => pullRequestOutcomeKey(entry.pullRequest) !== key,
        ),
        { pullRequest, outcome: { seq: item.seq, ...payload } },
      ],
      em,
    );
    return {
      status: 'recorded',
      seq: item.seq,
      questionsAsked,
      reviewRounds,
    };
  }

  /**
   * Keep the run's newest outcome per pull request in its column and
   * announce the list. The row is the record; the column only feeds the
   * run's wire projection, so a failure here is logged and never refuses the
   * call, which would have the agent record the same outcome again.
   */
  private async writeColumn(
    runId: string,
    column: string | null,
    outcomes: readonly {
      pullRequest: PullRequestIdentity;
      outcome: PullRequestOutcome;
    }[],
    em: EntityManager,
  ): Promise<void> {
    try {
      let runOutcomes = column;
      for (const { pullRequest, outcome } of outcomes) {
        runOutcomes = withRunOutcome(runOutcomes, pullRequest, {
          seq: outcome.seq,
          draft: outcome.draft,
          reviewRounds: outcome.reviewRounds,
          acceptance: outcome.acceptance,
          questionsAsked: outcome.questionsAsked,
        });
      }
      await this.runDao.updateWithoutActivity(runId, { runOutcomes }, em);
      // Through the capture pass's per-run order: it announces the same list,
      // and two independent announces could each re-send a list the other had
      // already moved. Queued, not awaited — the order is fixed at the call,
      // and a rescan in flight can take seconds the agent need not wait.
      for (const { pullRequest } of outcomes) {
        void this.captures
          .announceOutcome(runId, pullRequestOutcomeKey(pullRequest))
          .catch((err: unknown) => {
            this.log.warn(
              `run ${runId} could not announce its pull requests: ${err instanceof Error ? err.message : String(err)}`,
            );
          });
      }
    } catch (err) {
      this.log.warn(
        `run ${runId} recorded outcome rows ${outcomes.map(({ outcome }) => outcome.seq).join(', ')} but could not update its pull-request list: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

/** What the goals' checks said when a success was recorded, so it is never judged by a later state. */
function proofsOf(
  goals: readonly RunGoal[],
): Pick<ThreadOutcomePayload, 'proofs'> {
  const counted = goals.filter(({ status }) => status !== 'dropped');
  if (counted.every(({ check }) => check === undefined)) {
    return {};
  }
  return {
    proofs: counted.map((goal) => ({
      goalId: goal.id,
      sha: goal.check?.stamp?.sha ?? null,
      dirty: goal.check?.stamp?.dirty ?? false,
      state: proofStateOf(goal),
    })),
  };
}

function proofStateOf({
  status,
  closedBy,
  check,
}: RunGoal): NonNullable<ThreadOutcomePayload['proofs']>[number]['state'] {
  if (check === undefined) {
    return status !== 'achieved'
      ? 'not_proven'
      : closedBy === 'user'
        ? 'confirmed'
        : 'on_word';
  }
  if (closedBy === 'user' && check.result !== 'passed') {
    return 'confirmed';
  }
  if (check.proof === 'unidentified') {
    return 'unidentified';
  }
  if (check.neverStale) {
    return 'never_stale';
  }
  return check.stampNote === null ? 'proven' : 'not_compared';
}
