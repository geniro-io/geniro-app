import { randomUUID } from 'node:crypto';

import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** A filter of one project's board, saved under a name; shown in the order made. */
@Entity({ tableName: 'task_views' })
@Index({ properties: ['projectId'] })
export class TaskView extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  projectId!: string;

  @Property({ type: 'text' })
  name!: string;

  /** JSON `TaskViewFilter`. */
  @Property({ type: 'text' })
  filter: string = '{}';
}
