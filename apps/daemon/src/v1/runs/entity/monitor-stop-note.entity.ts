import { randomUUID } from 'node:crypto';

import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A monitor the user stopped that its agent has not been told about: what the
 * next turn of `sessionKey` carries. Deleted once a turn carried it, and purged
 * with its run by `RunTeardownService`.
 */
@Entity({ tableName: 'monitor_stop_notes' })
@Index({ properties: ['runId'] })
export class MonitorStopNote extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  runId!: string;

  @Property({ type: 'string' })
  monitorId!: string;

  @Property({ type: 'string' })
  memberId!: string;

  /** The conversation's caller key. */
  @Property({ type: 'string' })
  caller!: string;

  @Property({ type: 'string' })
  target!: 'chat' | 'team';

  @Property({ type: 'string' })
  sessionKey!: string;

  /** The monitor's last message, as JSON (`MonitorMessage`). */
  @Property({ type: 'text' })
  message!: string;
}
