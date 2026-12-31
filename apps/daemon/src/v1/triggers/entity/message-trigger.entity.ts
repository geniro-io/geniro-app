import { randomUUID } from 'node:crypto';

import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { TriggerSource } from '../triggers.types';

/** What starts a team besides a chat in Geniro: messages in one place, and the project the team then works in. */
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

  /** The team it belongs to. In a project with a team of its own based on this one, that one runs. */
  @Property({ type: 'string', index: true })
  teamSlug!: string;

  @Property({ type: 'string', index: true })
  projectId!: string;

  @Property({ type: 'boolean', default: true })
  enabled: boolean = true;
}
