import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * One life of a plugin: from its first approval until its folder goes, by a
 * delete or by hand. What the plugin keeps hangs on this id, never on its slug,
 * so a new plugin of an old name starts with nothing.
 */
@Entity({ tableName: 'plugin_installs' })
export class PluginInstall extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string', index: true })
  slug!: string;

  /** Its name when last approved, for the storage list once it is gone. */
  @Property({ type: 'text' })
  name!: string;

  @Property({ type: DateTimeType, nullable: true })
  removedAt: Date | null = null;
}
