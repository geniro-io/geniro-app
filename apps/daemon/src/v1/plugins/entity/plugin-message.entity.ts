import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { PluginMessageKind } from '../plugins.types';

/**
 * One message of a plugin in the manager's chat. The chat's row names it by id
 * alone: its words may come from a stranger's letter, so they stay here, where
 * no model of the manager's reads them.
 */
@Entity({ tableName: 'plugin_messages' })
export class PluginMessage extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  /** Its short name for the manager, `p<number>`, never used twice. */
  @Property({ type: 'integer', unique: true })
  number!: number;

  @Property({ type: 'string', index: true })
  pluginId!: string;

  @Property({ type: 'string' })
  projectId!: string;

  @Property({ type: 'string' })
  kind!: PluginMessageKind;

  /** JSON, `PluginMessageContent`. */
  @Property({ type: 'text' })
  content!: string;

  /** JSON, what became of each item by its number. */
  @Property({ type: 'text' })
  answers: string = '{}';

  /** The manager's chat it was written into, or null while there is none. */
  @Property({ type: 'string', nullable: true })
  postedRunId: string | null = null;

  /** When it was written, which orders it against the user's words. */
  @Property({ type: DateTimeType })
  sentAt!: Date;
}
