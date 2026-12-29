import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  Index,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { EpicPlanState } from '../epics.types';

/** One proposed plan of an epic, or one change of it, kept with what became of it. */
@Entity({ tableName: 'epic_plans' })
@Index({ properties: ['epicId'] })
@Unique({ properties: ['epicId', 'revision'] })
export class EpicPlan extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  epicId!: string;

  @Property({ type: 'integer' })
  revision!: number;

  @Property({ type: 'string' })
  state: EpicPlanState = 'proposed';

  /** JSON `string[]`. */
  @Property({ type: 'text' })
  doneWhen: string = '[]';

  /** JSON `EpicPlanItem[]`: every task the epic should hold, in order. */
  @Property({ type: 'text' })
  items: string = '[]';

  /** JSON ids of the open tasks the approval cancels, settled when it was proposed. */
  @Property({ type: 'text' })
  cancels: string = '[]';

  @Property({ type: 'text', nullable: true })
  note: string | null = null;

  /** What the user answered when they sent it back. */
  @Property({ type: 'text', nullable: true })
  answer: string | null = null;

  /** The thread that proposed it. */
  @Property({ type: 'string', nullable: true })
  runId: string | null = null;

  /** The thread's flag this proposal raised, lowered once it is answered. */
  @Property({ type: 'integer', nullable: true })
  flagSeq: number | null = null;

  @Property({ type: DateTimeType, nullable: true })
  decidedAt: Date | null = null;
}
