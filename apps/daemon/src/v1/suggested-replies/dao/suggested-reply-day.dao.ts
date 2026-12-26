import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { SuggestedReplyDay } from '../entity/suggested-reply-day.entity';

const COUNTS = [
  'calls',
  'shown',
  'used',
  'sent_as_is',
  'sent_edited',
  'dismissed',
  'none',
  'failed',
] as const;
export type SuggestedReplyCount = (typeof COUNTS)[number];

/** Which row of the table a count belongs to. */
export interface SuggestedReplyDayKey {
  day: string;
  agentKind: SuggestedReplyDay['agentKind'];
  model: string;
  chanceBand: string;
}

/** The table as SQLite stores it: dates are epoch milliseconds, since value conversion is off. */
type SuggestedReplyDatabase = {
  suggested_reply_days: {
    day: string;
    agent_kind: SuggestedReplyDay['agentKind'];
    model: string;
    chance_band: string;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
  } & Record<SuggestedReplyCount, number>;
};

@Injectable()
export class SuggestedReplyDayDao extends BaseDao<SuggestedReplyDay> {
  constructor(em: EntityManager) {
    super(em, SuggestedReplyDay);
  }

  /** Add one to each of `counts`, in one statement. */
  async add(
    key: SuggestedReplyDayKey,
    counts: readonly SuggestedReplyCount[],
  ): Promise<void> {
    const now = Date.now();
    const added = Object.fromEntries(
      COUNTS.map((count) => [count, counts.includes(count) ? 1 : 0]),
    ) as Record<SuggestedReplyCount, number>;
    await this.database()
      .insertInto('suggested_reply_days')
      .values({
        day: key.day,
        agent_kind: key.agentKind,
        model: key.model,
        chance_band: key.chanceBand,
        ...added,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      })
      .onConflict((conflict) =>
        conflict
          .columns(['day', 'agent_kind', 'model', 'chance_band'])
          .doUpdateSet((eb) => ({
            ...Object.fromEntries(
              counts.map((count) => [
                count,
                eb(`suggested_reply_days.${count}`, '+', 1),
              ]),
            ),
            updated_at: now,
          })),
      )
      .execute();
  }

  /** Every count summed over the days from `day` on. */
  async sumsSince(day: string): Promise<Record<SuggestedReplyCount, number>> {
    const row = await this.database()
      .selectFrom('suggested_reply_days')
      .select((eb) =>
        COUNTS.map((count) => eb.fn.sum<number | null>(count).as(count)),
      )
      .where('day', '>=', day)
      .executeTakeFirst();
    return Object.fromEntries(
      COUNTS.map((count) => [count, Number(row?.[count] ?? 0)]),
    ) as Record<SuggestedReplyCount, number>;
  }

  /** How many were shown on the days after the last one on which any was used. */
  async shownSinceUsed(): Promise<number> {
    const row = await this.database()
      .selectFrom('suggested_reply_days')
      .select((eb) => eb.fn.sum<number | null>('shown').as('shown'))
      .where('day', '>', (eb) =>
        eb
          .selectFrom('suggested_reply_days as used_day')
          .select((inner) =>
            inner.fn
              .coalesce(inner.fn.max('used_day.day'), inner.val(''))
              .as('day'),
          )
          .where('used_day.used', '>', 0),
      )
      .executeTakeFirst();
    return Number(row?.shown ?? 0);
  }

  private database() {
    return this.em
      .fork()
      .getKysely<SuggestedReplyDatabase>({ convertValues: false });
  }
}
