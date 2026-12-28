import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** One value a plugin keeps between its runs. */
@Entity({ tableName: 'plugin_records' })
@Unique({ properties: ['pluginId', 'projectId', 'key'] })
export class PluginRecord extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  /** `plugin_installs.id`. */
  @Property({ type: 'string' })
  pluginId!: string;

  /** The project the run was for; '' for what every place shares, since SQLite tells two nulls apart. */
  @Property({ type: 'string' })
  projectId!: string;

  @Property({ type: 'text' })
  key!: string;

  /** JSON. */
  @Property({ type: 'text' })
  value!: string;

  @Property({ type: DateTimeType, nullable: true })
  expiresAt: Date | null = null;
}
