import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { TriggerSource } from '../triggers.types';

/** The one account of a source that may start, steer and answer agents. */
@Entity({ tableName: 'trigger_owners' })
export class TriggerOwner extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  source!: TriggerSource;

  @Property({ type: 'string' })
  workspaceId!: string;

  @Property({ type: 'string' })
  userId!: string;

  @Property({ type: DateTimeType })
  boundAt!: Date;

  /** The event that carried the code; sent again, it is still no instruction. No event for one named by a sign-in. */
  @Property({ type: 'string' })
  claimedBy!: string;
}
