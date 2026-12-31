import { Injectable, Optional } from '@nestjs/common';
import { filter, map, type Observable, Subject } from 'rxjs';

import { MachineRuns } from '../../machines/services/machine-runs.registry';
import type {
  CopiedRows,
  PullRequestsCapturedEvent,
  ReplyCreditSpent,
  ReviewCommentsChange,
  RowsMissed,
  RunCreatedEvent,
  RunDeltaEvent,
  RunItemEvent,
  RunStatusEvent,
  RunWire,
  SideSpend,
  SuggestedReplyClosed,
  ThreadMessagesChange,
  ThreadMessageSent,
  UsageSignal,
} from '../chat.types';
import { RunContextRegistry } from './run-context.registry';

/** The shortest gap between two `activityAt` announces of one run. */
export const ACTIVITY_AT_EVERY_MS = 1_000;

/**
 * Who a stream is for. A chat that runs on another machine is only copied here,
 * and what happens in it was counted, named and followed there. So nobody hears
 * of it unless they ask to, as the windows, the board and the schedules do.
 */
export interface Hearing {
  copies?: boolean;
}

/** One run's open `activityAt` window: the newest row time not announced yet. */
interface ActivityAtWindow {
  pending: string | null;
}

/**
 * In-process pub-sub for persisted run items — the `session_stream`-style bus.
 * The chat service publishes each item AFTER it is persisted (persist-then-emit)
 * so the durable transcript is always the source of truth; the notifications
 * gateway subscribes and fans events out to per-run Socket.IO rooms. RxJS only
 * (no `@nestjs/event-emitter`), since `rxjs` is already a daemon dependency.
 */
@Injectable()
export class AgentEventBus {
  /**
   * `@Optional()` so a bare `new AgentEventBus()` still works — a dozen specs
   * build one to assert what a subscriber receives, and none of them is about
   * the stamp. A bus without the registry publishes exactly what it is handed,
   * which is the pre-existing behaviour rather than a degraded one.
   */
  constructor(
    @Optional() private readonly contexts?: RunContextRegistry,
    @Optional() private readonly machineRuns?: MachineRuns,
  ) {}

  private readonly subject = new Subject<RunItemEvent>();
  private readonly deltas = new Subject<RunDeltaEvent>();
  private readonly missedRows = new Subject<RowsMissed>();
  private readonly statuses = new Subject<RunStatusEvent>();
  private readonly activityTimes = new Subject<RunStatusEvent>();
  private readonly activityAtWindows = new Map<string, ActivityAtWindow>();
  /** Each run's standing activity phrase — see {@link activityOf}. */
  private readonly activities = new Map<string, string>();
  private readonly deleted = new Subject<string>();
  private readonly threadMessageChanges = new Subject<ThreadMessagesChange>();
  private readonly reviewCommentChanges = new Subject<ReviewCommentsChange>();
  private readonly threadMessagesSent = new Subject<ThreadMessageSent>();
  private readonly copiedRows = new Subject<CopiedRows>();
  private readonly replyCreditsSpent = new Subject<ReplyCreditSpent>();
  private readonly suggestedRepliesClosed = new Subject<SuggestedReplyClosed>();
  private readonly sideSpends = new Subject<SideSpend>();
  private readonly changed = new Subject<RunWire[]>();
  private readonly groupsChanged = new Subject<void>();
  private readonly runCreated = new Subject<RunCreatedEvent>();
  private readonly pullRequestsCaptured =
    new Subject<PullRequestsCapturedEvent>();
  private readonly usageSignals = new Subject<UsageSignal>();

  publish(event: RunItemEvent): void {
    this.subject.next(event);
  }

  /** All run-item events, for a single fan-out subscriber (the gateway). */
  all(hearing: Hearing = {}): Observable<RunItemEvent> {
    return this.heard(this.subject, hearing);
  }

  /** Rows of a copied run that no {@link publish} told of, for the windows that show it. */
  publishRowsMissed(missed: RowsMissed): void {
    this.missedRows.next(missed);
  }

  allRowsMissed(hearing: Hearing = {}): Observable<RowsMissed> {
    return this.heard(this.missedRows, hearing);
  }

  /**
   * The EPHEMERAL live-text plane — a deliberately separate stream from
   * {@link publish}.
   *
   * Kept apart rather than widening `RunItemEvent` because that type's whole
   * meaning is "already persisted": one union would make it possible to hand a
   * never-persisted delta to a subscriber that reasonably assumes a durable
   * row exists behind it. Two streams make the invariant unmistakable at every
   * call site, and the gateway simply fans both into the same run room.
   */
  publishDelta(event: RunDeltaEvent): void {
    this.deltas.next(event);
  }

  /** All live-text events, for the same single fan-out subscriber. */
  allDeltas(hearing: Hearing = {}): Observable<RunDeltaEvent> {
    return this.heard(this.deltas, hearing);
  }

  /**
   * A run's status changed.
   *
   * Broadcast to EVERY client rather than to the run's room, because the
   * sidebar shows runs the user is not looking at: live items only reach the
   * room of the run in focus, so a background run's badge went stale the
   * moment it settled and stayed stale until the next refetch. Status is a
   * handful of bytes per settle, so there is no reason to make the user's
   * attention decide whether it is accurate.
   */
  publishRunStatus(event: RunStatusEvent): void {
    this.rememberActivity(event);
    this.statuses.next(this.withContextReading(event));
  }

  /**
   * A transcript row of `runId` was written at `at`: tell every client the
   * run's newest activity time (`RunStatusEvent.activityAt`).
   *
   * A row with a preview line rides the preview's own announce, which goes out
   * at once as before; so does a row that bumps the thread (`bumps`), on the
   * activity stream. Any other row is announced at most once per
   * {@link ACTIVITY_AT_EVERY_MS}: the first at once, the rest of the window as
   * one trailing announce of its newest time. Those go on a stream of their
   * own ({@link allActivityTimes}), so the daemon's status subscribers — the
   * board's re-read among them — never see them.
   */
  announceRowWritten(
    runId: string,
    at: string,
    preview: string | null,
    bumps = false,
  ): void {
    const window = this.activityAtWindows.get(runId);
    const event: RunStatusEvent = {
      runId,
      status: null,
      ...(preview === null ? {} : { preview }),
      activityAt: at,
      ...(bumps ? { bumpedAt: at } : {}),
    };
    if (preview !== null || bumps) {
      if (preview === null) {
        this.activityTimes.next(event);
      } else {
        this.publishRunStatus(event);
      }
      if (
        window !== undefined &&
        window.pending !== null &&
        window.pending <= at
      ) {
        window.pending = null;
      }
      return;
    }
    if (window !== undefined) {
      window.pending =
        window.pending === null || window.pending < at ? at : window.pending;
      return;
    }
    this.activityAtWindows.set(runId, { pending: null });
    this.activityTimes.next({ runId, status: null, activityAt: at });
    this.closeActivityAtWindowLater(runId);
  }

  /** A device read the run up to `lastReadRootSeq`: for every client, never for the daemon's status subscribers. */
  announceRead(runId: string, lastReadRootSeq: number): void {
    this.activityTimes.next({ runId, status: null, lastReadRootSeq });
  }

  /** The announces {@link announceRowWritten} and {@link announceRead} send, for the gateway alone. */
  allActivityTimes(hearing: Hearing = {}): Observable<RunStatusEvent> {
    return this.heard(this.activityTimes, hearing);
  }

  private closeActivityAtWindowLater(runId: string): void {
    setTimeout(() => {
      const window = this.activityAtWindows.get(runId);
      if (window === undefined || window.pending === null) {
        this.activityAtWindows.delete(runId);
        return;
      }
      this.activityTimes.next({
        runId,
        status: null,
        activityAt: window.pending,
      });
      window.pending = null;
      this.closeActivityAtWindowLater(runId);
    }, ACTIVITY_AT_EVERY_MS).unref();
  }

  /**
   * The activity phrase a run's announces left standing, for the snapshot a
   * window reads when it opens or reconnects (`RunWire.activity`). The phrase
   * is announced only as it changes, so a window that joined after the announce
   * read "Working…" over an agent that was only waiting for its sub-agents.
   */
  activityOf(runId: string): string | null {
    return this.activities.get(runId) ?? null;
  }

  /** The renderer's own rule (`activityAfterAnnounce`), kept per run. */
  private rememberActivity(event: RunStatusEvent): void {
    const stopped = event.status !== null && event.status !== 'running';
    if (stopped || event.activity === null || event.activity === '') {
      this.activities.delete(event.runId);
    } else if (event.activity !== undefined) {
      this.activities.set(event.runId, event.activity);
    }
  }

  /**
   * Stamp the run's newest context reading onto a status event that does not
   * already carry one.
   *
   * HERE rather than at the producers, and that is the whole point: there are
   * five announce sites in the chat service alone, three more in the title
   * service, and one shared settle helper both the chat and team paths go
   * through. A fact carried by "whichever of those remembered to add it" is a
   * fact that goes stale at the next call site somebody writes — which is
   * exactly how the ring came to be an hour behind. One seam cannot be
   * forgotten.
   *
   * It is additive and never corrective: an event that states the pair itself
   * is left alone, and a run the registry has never heard of is published
   * exactly as it was, so a producer keeps the last word and nothing invents a
   * figure for a run that has none.
   */
  private withContextReading(event: RunStatusEvent): RunStatusEvent {
    if (event.contextTokens !== undefined) {
      return event;
    }
    const reading = this.contexts?.read(event.runId) ?? null;
    if (reading === null) {
      return event;
    }
    return {
      ...event,
      contextTokens: reading.tokens,
      contextEstimated: reading.estimated,
      contextWindowTokens: reading.window,
    };
  }

  /** A thread's waiting messages changed. Names the thread, never the text. */
  publishThreadMessagesChanged(runId: string): void {
    this.threadMessageChanges.next({ runId });
  }

  allThreadMessageChanges(
    hearing: Hearing = {},
  ): Observable<ThreadMessagesChange> {
    return this.heard(this.threadMessageChanges, hearing);
  }

  /** A run's review comments changed. Names the run, never a comment. */
  publishReviewCommentsChanged(runId: string): void {
    this.reviewCommentChanges.next({ runId });
  }

  allReviewCommentChanges(
    hearing: Hearing = {},
  ): Observable<ReviewCommentsChange> {
    return this.heard(this.reviewCommentChanges, hearing);
  }

  /** Rows of a chat of another machine were written here, and tables beside them put in place. */
  publishCopiedRows(copied: CopiedRows): void {
    this.copiedRows.next(copied);
  }

  allCopiedRows(): Observable<CopiedRows> {
    return this.copiedRows.asObservable();
  }

  /** A message between threads was written. Names both ends, never the text. */
  publishThreadMessageSent(sent: ThreadMessageSent): void {
    this.threadMessagesSent.next(sent);
  }

  allThreadMessagesSent(): Observable<ThreadMessageSent> {
    return this.threadMessagesSent.asObservable();
  }

  publishReplyCreditSpent(spent: ReplyCreditSpent): void {
    this.replyCreditsSpent.next(spent);
  }

  allReplyCreditsSpent(): Observable<ReplyCreditSpent> {
    return this.replyCreditsSpent.asObservable();
  }

  /** A suggested reply was taken or hidden on one device. Names the reply, never its text. */
  publishSuggestedReplyClosed(closed: SuggestedReplyClosed): void {
    this.suggestedRepliesClosed.next(closed);
  }

  allSuggestedRepliesClosed(): Observable<SuggestedReplyClosed> {
    return this.suggestedRepliesClosed.asObservable();
  }

  publishSideSpend(spend: SideSpend): void {
    this.sideSpends.next(spend);
  }

  allSideSpends(): Observable<SideSpend> {
    return this.sideSpends.asObservable();
  }

  /** All run-status changes, for the single fan-out subscriber. */
  allStatuses(hearing: Hearing = {}): Observable<RunStatusEvent> {
    return this.heard(this.statuses, hearing);
  }

  /**
   * A run and everything it owned has been deleted.
   *
   * A third stream rather than a direct call, because the things that must
   * react live in modules ABOVE this one — `TeamsModule` imports
   * `AgentsModule`, so the chat service cannot inject a team-side holder
   * without a module cycle. Announcing the deletion downward inverts that
   * dependency: anything holding per-run state subscribes and cleans up its
   * own, which is also how a second such holder gets added later without
   * touching the deleting code.
   *
   * Fired AFTER the durable rows are gone, so a subscriber can never observe a
   * half-deleted run.
   */
  publishRunDeleted(runId: string): void {
    this.deleted.next(runId);
  }

  /** Run ids whose records have been deleted. */
  allDeleted(): Observable<string> {
    return this.deleted.asObservable();
  }

  /**
   * Runs whose ROW the user re-filed — archived, unarchived, renamed, moved
   * into a group, pinned or reordered — carried whole, as the route answered.
   *
   * The sibling of {@link publishRunDeleted} and needed for its reason: the
   * client that pressed the button re-files its own row from the reply, and
   * every OTHER client — the phone over the LAN gateway, a second window —
   * learned nothing, so a thread archived on one device stayed on the other's
   * desk until the next full re-list. `run_status` cannot carry it: it is an
   * announce about what a run is DOING, and none of these changes it.
   */
  publishRunsChanged(runs: RunWire[]): void {
    if (runs.length > 0) {
      this.changed.next(runs);
    }
  }

  /** Re-filed run rows, for the gateway's fan-out and every module that follows archives. */
  allChanged({ copies = false }: Hearing = {}): Observable<RunWire[]> {
    return copies
      ? this.changed.asObservable()
      : this.changed.pipe(
          map((runs) => runs.filter(({ id }) => !this.isCopy(id))),
          filter((runs) => runs.length > 0),
        );
  }

  private heard<Event extends { runId: string }>(
    stream: Subject<Event>,
    { copies = false }: Hearing,
  ): Observable<Event> {
    return copies
      ? stream.asObservable()
      : stream.pipe(filter(({ runId }) => !this.isCopy(runId)));
  }

  private isCopy(runId: string): boolean {
    return this.machineRuns?.has(runId) === true;
  }

  /**
   * The sidebar's GROUPS changed — one was created, renamed, recoloured,
   * folded, given a rule, reordered or deleted.
   *
   * The third sibling of {@link publishRunsChanged}, for the same reason: the
   * client that made the change re-reads from its own reply, and every OTHER
   * client — the phone over the LAN gateway — learned nothing until its next
   * reconnect, so a group made on one device was missing from the other's
   * sidebar. It carries no payload: groups are few, and the one listing route
   * is the single answer every client already reads them from.
   */
  publishGroupsChanged(): void {
    this.groupsChanged.next();
  }

  /** Group-list changes, for the single fan-out subscriber (the gateway). */
  allGroupsChanged(): Observable<void> {
    return this.groupsChanged.asObservable();
  }

  /**
   * A run row was persisted — a chat or a team run, at its creation. Published
   * AFTER the write (persist-then-emit), so a subscriber never sees a run that does not
   * exist. The Stats ledger counts threads from here, because the module that owns the
   * ledger imports this one and not the reverse.
   */
  publishRunCreated(event: RunCreatedEvent): void {
    this.runCreated.next(event);
  }

  /** Run creations, for the single subscriber that counts threads. */
  allRunCreated(): Observable<RunCreatedEvent> {
    return this.runCreated.asObservable();
  }

  /**
   * Pull requests a thread has just been seen to open: only the new ones, each announced
   * once. They are read from the transcript, so each carries when the agent opened it.
   */
  publishPullRequestsCaptured(event: PullRequestsCapturedEvent): void {
    if (event.pullRequests.length > 0) {
      this.pullRequestsCaptured.next(event);
    }
  }

  /** Captured pull requests, for the single subscriber that counts them. */
  allPullRequestsCaptured(): Observable<PullRequestsCapturedEvent> {
    return this.pullRequestsCaptured.asObservable();
  }

  /**
   * A use the item stream cannot show — a tool list served, a Geniro tool's
   * answer, a capability a service ran. The usage counters observe it from
   * `v1/stats`, which imports this module and not the reverse.
   */
  publishUsageSignal(signal: UsageSignal): void {
    this.usageSignals.next(signal);
  }

  /** Usage signals, for the single subscriber that counts them. */
  allUsageSignals(): Observable<UsageSignal> {
    return this.usageSignals.asObservable();
  }
}
