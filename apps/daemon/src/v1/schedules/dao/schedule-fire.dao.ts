import { EntityManager, raw } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { ScheduleFire } from '../entity/schedule-fire.entity';
import type { ScheduleFireState } from '../schedules.types';

/** `schedule_fires` — each schedule's history of starts, skips and misses. */
@Injectable()
export class ScheduleFireDao extends BaseDao<ScheduleFire> {
  constructor(em: EntityManager) {
    super(em, ScheduleFire);
  }

  read(
    id: string,
    em: EntityManager = this.em.fork(),
  ): Promise<ScheduleFire | null> {
    return this.getRepo(em).findOne({ id }, { disableIdentityMap: true });
  }

  listByIds(ids: readonly string[]): Promise<ScheduleFire[]> {
    return this.getRepo(this.em.fork()).find(
      { id: { $in: [...ids] } },
      { disableIdentityMap: true },
    );
  }

  /** A schedule's history, newest first, one page before `before`. */
  page(
    scheduleId: string,
    before: Date | null,
    limit: number,
  ): Promise<ScheduleFire[]> {
    return this.getRepo(this.em.fork()).find(
      {
        scheduleId,
        ...(before === null ? {} : { createdAt: { $lt: before } }),
      },
      {
        orderBy: { createdAt: 'desc', id: 'desc' },
        limit,
        disableIdentityMap: true,
      },
    );
  }

  /** The newest fire of each schedule named. */
  async latestOf(
    scheduleIds: readonly string[],
  ): Promise<Map<string, ScheduleFire>> {
    const em = this.em.fork();
    const latest = new Map<string, ScheduleFire>();
    for (const scheduleId of scheduleIds) {
      const row = await this.getRepo(em).findOne(
        { scheduleId, state: { $ne: 'claimed' } },
        { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
      );
      if (row !== null) {
        latest.set(scheduleId, row);
      }
    }
    return latest;
  }

  /** The newest fire of a schedule that opened a chat. */
  latestWithRun(
    scheduleId: string,
    em: EntityManager = this.em.fork(),
  ): Promise<ScheduleFire | null> {
    return this.getRepo(em).findOne(
      { scheduleId, runId: { $ne: null } },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** Every fire of a schedule that opened a chat, newest first. */
  listWithRuns(scheduleId: string): Promise<ScheduleFire[]> {
    return this.getRepo(this.em.fork()).find(
      { scheduleId, runId: { $ne: null } },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  listClaimed(em: EntityManager): Promise<ScheduleFire[]> {
    return this.getRepo(em).find(
      { state: 'claimed' },
      { orderBy: { createdAt: 'asc' } },
    );
  }

  listStarted(em: EntityManager): Promise<ScheduleFire[]> {
    return this.getRepo(em).find(
      { state: 'started' },
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  claimedOf(
    scheduleId: string,
    em: EntityManager,
  ): Promise<ScheduleFire | null> {
    return this.getRepo(em).findOne({ scheduleId, state: 'claimed' });
  }

  /** The newest run of a schedule skipped for `reason` since `since`. */
  skippedSince(
    scheduleId: string,
    since: Date,
    reason: string,
  ): Promise<ScheduleFire | null> {
    return this.getRepo(this.em.fork()).findOne(
      { scheduleId, state: 'skipped', reason, createdAt: { $gte: since } },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** Why each named schedule's missed run at `dueAt` was missed, by schedule. */
  async missedReasonsOf(
    markers: readonly { scheduleId: string; dueAt: Date }[],
  ): Promise<Map<string, string | null>> {
    const rows =
      markers.length === 0
        ? []
        : await this.getRepo(this.em.fork()).find(
            {
              state: 'missed',
              $or: markers.map(({ scheduleId, dueAt }) => ({
                scheduleId,
                dueAt,
              })),
            },
            { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
          );
    return new Map(rows.map((row) => [row.scheduleId, row.reason]));
  }

  /** The missed row of the streak that began at `since`. */
  missedSince(
    scheduleId: string,
    since: Date,
    em: EntityManager,
  ): Promise<ScheduleFire | null> {
    return this.getRepo(em).findOne(
      { scheduleId, state: 'missed', dueAt: { $gte: since } },
      { orderBy: { createdAt: 'desc' } },
    );
  }

  /**
   * Link a fire to the run it opened, whatever state it has reached: a run
   * that settles before its start returns has already moved the fire on.
   */
  /** `branch` for a run that names one only once it was made, on a server. */
  async linkRun(id: string, runId: string, branch?: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      { id },
      { runId, ...(branch === undefined ? {} : { branch }) },
    );
  }

  /** Started fires whose chat was asked of another machine and is not known to be there, or not to be. */
  listAsked(em: EntityManager): Promise<ScheduleFire[]> {
    return this.getRepo(em).find(
      { state: 'started', runId: null, askedRunId: { $ne: null } },
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  askedOf(scheduleId: string, em: EntityManager): Promise<ScheduleFire | null> {
    return this.getRepo(em).findOne({
      scheduleId,
      state: 'started',
      runId: null,
      askedRunId: { $ne: null },
    });
  }

  /** Started fires of this Mac whose run never got linked, older than `before`: the daemon stopped mid-start. */
  listStartedWithoutRun(
    before: Date,
    em: EntityManager,
  ): Promise<ScheduleFire[]> {
    return this.getRepo(em).find({
      state: 'started',
      runId: null,
      askedRunId: null,
      updatedAt: { $lt: before },
    });
  }

  /**
   * End a started fire that opened no chat. False while its chat is here or
   * its machine has not said there is none: one statement, since the copy is
   * written and the unanswered start deleted between any two.
   */
  async endUnmade(
    id: string,
    fields: Pick<ScheduleFire, 'state' | 'reason'> &
      Partial<Pick<ScheduleFire, 'detail'>>,
  ): Promise<boolean> {
    return (
      (await this.getRepo(this.em.fork()).nativeUpdate(
        {
          id,
          state: 'started',
          [raw(
            `(asked_run_id is null or (
              run_id is null
              and not exists (select 1 from machine_starts s where s.id = asked_run_id)
              and not exists (select 1 from runs r where r.id = asked_run_id)
            ))`,
          )]: [],
        },
        { ...fields, askedPrompt: null },
      )) === 1
    );
  }

  /** Move a fire on only from the state its caller saw; false when it had moved already. */
  async transition(
    id: string,
    from: ScheduleFireState,
    fields: Partial<
      Pick<
        ScheduleFire,
        | 'state'
        | 'reason'
        | 'detail'
        | 'runId'
        | 'askedRunId'
        | 'askedPrompt'
        | 'branch'
      >
    >,
  ): Promise<boolean> {
    return (
      (await this.getRepo(this.em.fork()).nativeUpdate(
        { id, state: from },
        fields,
      )) === 1
    );
  }
}
