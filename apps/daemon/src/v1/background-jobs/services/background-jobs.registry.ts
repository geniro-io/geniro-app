import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { BadRequestException } from '@packages/common';
import { type Observable, Subject, type Subscription } from 'rxjs';

import {
  BACKGROUND_FAILED_SHOWN_MS,
  type BackgroundAccount,
  type BackgroundAllowance,
  type BackgroundAllowancesQuery,
  type BackgroundHold,
  type BackgroundHoldGroup,
  type BackgroundJob,
  type BackgroundJobList,
  type BackgroundJobListQuery,
  type BackgroundJobsChangedEvent,
  type BackgroundJobSource,
  type BackgroundJobsRun,
  type RunBackgroundJobs,
} from '../background-jobs.types';
import {
  accountIdOf,
  BackgroundAccountsService,
} from './background-accounts.service';
import {
  BackgroundStandInsService,
  STAND_IN_FALLBACK_MS,
} from './background-stand-ins.service';

/** Extra jobs asked of each source, so jobs sharing the cursor's moment are not lost at a page edge. */
const TIE_SLACK = 20;
const CURSOR_SEPARATOR = '~';

/**
 * The one list of geniro's background work. Each kind registers its own
 * source (lessons do, from `LessonsModule`), so this module imports none of
 * them; the list merges their jobs and every source's change becomes one
 * `background_jobs_changed` broadcast. It also groups what waits by the account
 * it waits for, and runs jobs on the account the user picked instead.
 */
@Injectable()
export class BackgroundJobsRegistry implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackgroundJobsRegistry.name);
  private readonly sources = new Map<string, BackgroundJobSource>();
  private readonly subscriptions: Subscription[] = [];
  private readonly changed = new Subject<BackgroundJobsChangedEvent>();
  private suggestedRepliesHold: () => BackgroundHold | null = () => null;

  constructor(
    private readonly accounts: BackgroundAccountsService,
    private readonly standIns: BackgroundStandInsService,
  ) {}

  onModuleInit(): void {
    const announce = (): void => this.changed.next({ kind: 'accounts' });
    this.accounts.onChanged(announce);
    this.standIns.onChanged(announce);
  }

  /** Suggested replies have no job to list, only an account that holds them. */
  useSuggestedReplies(
    holdOf: () => BackgroundHold | null,
    onChanged: (listener: () => void) => void,
  ): void {
    this.suggestedRepliesHold = holdOf;
    onChanged(() => this.changed.next({ kind: 'accounts' }));
  }

  register(source: BackgroundJobSource): void {
    if (this.sources.has(source.kind)) {
      throw new Error(`background job source ${source.kind} registered twice`);
    }
    this.sources.set(source.kind, source);
    this.subscriptions.push(
      source.changes().subscribe({
        next: () => this.changed.next({ kind: source.kind }),
        error: (err: unknown) =>
          this.logger.error(
            `${source.kind} background jobs errored: ${String(err)}`,
          ),
      }),
    );
  }

  allChanges(): Observable<BackgroundJobsChangedEvent> {
    return this.changed.asObservable();
  }

  async list(query: BackgroundJobListQuery): Promise<BackgroundJobList> {
    const before = parseCursor(query.before);
    const sources = [...this.sources.values()];
    const active = await this.active();
    active.sort(
      (a, b) =>
        Number(b.status === 'running') - Number(a.status === 'running') ||
        newestFirst(a, b),
    );
    const finished = (
      await Promise.all(
        sources.map((source) =>
          source.finished({
            notAfter: before === null ? null : new Date(before.startedAt),
            limit: query.limit + TIE_SLACK,
          }),
        ),
      )
    )
      .flat()
      .filter((job) => before === null || newestFirst(job, before) > 0)
      .sort(newestFirst);
    const page = finished.slice(0, query.limit);
    const last = page[page.length - 1];
    const since = new Date(Date.now() - BACKGROUND_FAILED_SHOWN_MS);
    return {
      active,
      finished: page,
      failed: (
        await Promise.all(sources.map((source) => source.failedSince(since)))
      )
        .flat()
        .sort(newestFirst),
      holds: this.holdsOf(active),
      standIns: this.standIns.list(),
      nextBefore:
        finished.length > query.limit && last !== undefined
          ? `${last.startedAt}${CURSOR_SEPARATOR}${last.id}`
          : null,
      running: active.filter(
        (job) => job.status === 'running' || job.wait === null,
      ).length,
    };
  }

  async run({
    jobIds,
    choice,
    later,
  }: RunBackgroundJobs): Promise<BackgroundJobsRun> {
    if (later !== null) {
      await this.setStandIn(later, choice);
    }
    let queued = 0;
    for (const jobId of new Set(jobIds)) {
      const source = this.sources.get(jobId.split(':', 1)[0] ?? '');
      if (source !== undefined && (await source.run(jobId, choice))) {
        queued += 1;
      }
    }
    return { queued, skipped: new Set(jobIds).size - queued };
  }

  allowances({
    accounts,
    model,
  }: BackgroundAllowancesQuery): BackgroundAllowance[] {
    return accounts.map((account) => this.accounts.allowance(account, model));
  }

  /** An account put in its own place is one only with another model: by what was refused it would wait again. */
  private async setStandIn(
    { account, on }: NonNullable<RunBackgroundJobs['later']>,
    choice: RunBackgroundJobs['choice'],
  ): Promise<void> {
    if (!on) {
      await this.standIns.clear(account);
      return;
    }
    const id = accountIdOf(account);
    const known = this.standIns.of(account);
    const active = await this.active();
    const hold =
      this.holdsOf(active).find(
        (group) => accountIdOf(group.hold.account) === id,
      )?.hold ?? this.accounts.holdOf(account, null);
    if (known === null && hold === null) {
      return;
    }
    const waiting = active.filter(
      ({ wait }) => wait !== null && accountIdOf(wait.account) === id,
    );
    const itself = (entry: BackgroundAccount): boolean =>
      accountIdOf(entry) === id;
    if (
      itself(choice) &&
      (known === null || !itself(known.choice)) &&
      (hold?.cause === 'signed_out' ||
        (waiting.length > 0 &&
          waiting.every(({ model }) => model === choice.model)))
    ) {
      await this.standIns.clear(account);
      return;
    }
    await this.standIns.set({
      account,
      choice,
      until:
        hold === null
          ? (known?.until ?? null)
          : hold.cause === 'signed_out'
            ? null
            : (hold.resetsAt ??
              known?.until ??
              new Date(Date.now() + STAND_IN_FALLBACK_MS).toISOString()),
    });
  }

  /** One whose hold is over waits for its turn, no longer for its account. */
  private async active(): Promise<BackgroundJob[]> {
    const jobs = await Promise.all(
      [...this.sources.values()].map((source) => source.active()),
    );
    return jobs
      .flat()
      .map((job) =>
        job.wait !== null && this.isOver(job.wait)
          ? { ...job, wait: null }
          : job,
      );
  }

  private isOver({ cause, account, resetsAt }: BackgroundHold): boolean {
    return cause === 'signed_out'
      ? this.accounts.isBack(account)
      : resetsAt !== null && Date.parse(resetsAt) <= Date.now();
  }

  /** What waits, by account; of several resets on one account the last, when all of it has run. */
  private holdsOf(active: readonly BackgroundJob[]): BackgroundHoldGroup[] {
    const groups = new Map<string, BackgroundHoldGroup>();
    const add = (hold: BackgroundHold, jobId: string | null): void => {
      const id = accountIdOf(hold.account);
      const group = groups.get(id);
      const kept = group === undefined ? hold : laterOf(group.hold, hold);
      groups.set(id, {
        hold: kept,
        jobIds: [...(group?.jobIds ?? []), ...(jobId === null ? [] : [jobId])],
        suggestedReplies: (group?.suggestedReplies ?? false) || jobId === null,
        standsIn: this.standsIn(hold.account),
      });
    };
    for (const job of active) {
      if (job.wait !== null) {
        add(job.wait, job.id);
      }
    }
    const replies = this.suggestedRepliesHold();
    if (replies !== null) {
      add(replies, null);
    }
    return [...groups.values()];
  }

  private standsIn(account: BackgroundAccount): boolean {
    const id = accountIdOf(account);
    return this.standIns
      .list()
      .some(
        (entry) =>
          accountIdOf(entry.choice) === id && accountIdOf(entry.account) !== id,
      );
  }

  onModuleDestroy(): void {
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
    this.changed.complete();
  }
}

/** The hold that lasts longer: a sign-in, which only the user ends, over a limit. */
function laterOf(a: BackgroundHold, b: BackgroundHold): BackgroundHold {
  const rank = (hold: BackgroundHold): number =>
    ['near_limit', 'limit', 'signed_out'].indexOf(hold.cause);
  if (rank(a) !== rank(b)) {
    return rank(a) > rank(b) ? a : b;
  }
  return (b.resetsAt ?? '') > (a.resetsAt ?? '') ? b : a;
}

function newestFirst(
  a: Pick<BackgroundJob, 'startedAt' | 'id'>,
  b: Pick<BackgroundJob, 'startedAt' | 'id'>,
): number {
  const byTime = Date.parse(b.startedAt) - Date.parse(a.startedAt);
  if (byTime !== 0) {
    return byTime;
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function parseCursor(
  cursor: string | undefined,
): Pick<BackgroundJob, 'startedAt' | 'id'> | null {
  if (cursor === undefined || cursor === '') {
    return null;
  }
  const at = cursor.indexOf(CURSOR_SEPARATOR);
  const startedAt = at < 0 ? '' : cursor.slice(0, at);
  const id = at < 0 ? '' : cursor.slice(at + 1);
  if (id === '' || Number.isNaN(Date.parse(startedAt))) {
    throw new BadRequestException(
      'BACKGROUND_JOBS_BAD_CURSOR',
      `not a background jobs cursor: ${cursor}`,
    );
  }
  return { startedAt, id };
}
