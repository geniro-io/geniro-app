import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A one-time pass over `tool_call_events`, one row per pass (`UsageJournalPass`):
 * the fold into the counters, then the recount of the calls made inside
 * scripts. Each reads the rows that occurred before its `cutoff`, window by
 * window after its cursor, which is committed in the same transaction as the
 * window's writes, so a kill never applies a window twice.
 */
@Entity({ tableName: 'usage_counter_backfill' })
export class UsageCounterBackfill extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  source!: string;

  /** Epoch ms; rows at or after it are counted live. */
  @Property({ type: 'integer' })
  cutoff!: number;

  @Property({ type: 'integer', nullable: true })
  cursorOccurredAt: number | null = null;

  @Property({ type: 'string', nullable: true })
  cursorId: string | null = null;

  @Property({ type: 'integer', nullable: true })
  doneAt: number | null = null;

  /** Epoch ms of the oldest journal row the pass reached. */
  @Property({ type: 'integer', nullable: true })
  coveredFrom: number | null = null;
}
