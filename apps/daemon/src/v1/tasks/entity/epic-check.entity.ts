import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { EpicCheckState } from '../epics.types';

/** One check of a whole epic against its conditions, once its last task closed. */
@Entity({ tableName: 'epic_checks' })
@Index({ properties: ['epicId'] })
export class EpicCheck extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  epicId!: string;

  @Property({ type: 'integer' })
  planRevision!: number;

  @Property({ type: 'string' })
  state: EpicCheckState = 'queued';

  /** JSON `string[]`: the conditions as they stood when the check was made. */
  @Property({ type: 'text' })
  criteria: string = '[]';

  /** JSON `EpicCheckResult[]`. */
  @Property({ type: 'text' })
  results: string = '[]';

  @Property({ type: 'string', nullable: true })
  runId: string | null = null;

  /** The commit the check read, as main stamped it. */
  @Property({ type: 'string', nullable: true })
  commit: string | null = null;

  @Property({ type: 'integer', nullable: true })
  flagSeq: number | null = null;

  @Property({ type: DateTimeType, nullable: true })
  finishedAt: Date | null = null;
}
