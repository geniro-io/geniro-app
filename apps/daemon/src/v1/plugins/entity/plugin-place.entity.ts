import { randomUUID } from 'node:crypto';

import { DateTimeType } from '@mikro-orm/core';
import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** How a plugin's own runs stand in one project, or '' for one set to every folder. */
@Entity({ tableName: 'plugin_places' })
@Unique({ properties: ['pluginId', 'projectId'] })
export class PluginPlaceState extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  pluginId!: string;

  @Property({ type: 'string' })
  projectId!: string;

  @Property({ type: DateTimeType, nullable: true })
  nextRunAt: Date | null = null;

  /** The schedule and time zone `nextRunAt` was worked out from. */
  @Property({ type: 'text', nullable: true })
  plannedFrom: string | null = null;

  @Property({ type: 'integer', default: 0 })
  failures: number = 0;

  @Property({ type: DateTimeType, nullable: true })
  pausedAt: Date | null = null;

  /** JSON, `PluginLastRun`. */
  @Property({ type: 'text', nullable: true })
  lastRun: string | null = null;

  /** The state the user was last told of here, so it is told once. */
  @Property({ type: 'text', nullable: true })
  toldKey: string | null = null;
}
