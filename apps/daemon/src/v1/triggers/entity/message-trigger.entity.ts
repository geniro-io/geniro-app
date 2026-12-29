import { randomUUID } from 'node:crypto';

import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { TriggerSource } from '../triggers.types';

/** Which messages start a chat, in which project and by whom. */
@Entity({ tableName: 'message_triggers' })
@Unique({ properties: ['source', 'place'] })
export class MessageTrigger extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  source!: TriggerSource;

  /** A channel's id at the source, or `DIRECT_PLACE`. */
  @Property({ type: 'string' })
  place!: string;

  @Property({ type: 'string' })
  placeName!: string;

  @Property({ type: 'string', index: true })
  projectId!: string;

  /** A `ScheduleTarget` as JSON. */
  @Property({ type: 'text' })
  target!: string;

  @Property({ type: 'boolean', default: true })
  enabled: boolean = true;
}
