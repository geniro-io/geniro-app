import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { AgentKind } from '../../runs/runs.types';

/**
 * How suggested replies did on one local day (`YYYY-MM-DD`), by who wrote them
 * and how sure the model was. Counts only, never a text and never a thread;
 * written by increments alone, so concurrent counts all land. Outside run
 * teardown: deleting a chat leaves what was suggested in it counted.
 */
@Entity({ tableName: 'suggested_reply_days' })
export class SuggestedReplyDay extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  day!: string;

  @PrimaryKey({ type: 'string' })
  agentKind!: AgentKind;

  @PrimaryKey({ type: 'string' })
  model!: string;

  /** The ten its percentage fell in, `0` to `90`; empty when the model gave none. */
  @PrimaryKey({ type: 'string' })
  chanceBand!: string;

  @Property({ type: 'integer' })
  calls!: number;

  @Property({ type: 'integer' })
  shown!: number;

  @Property({ type: 'integer' })
  used!: number;

  @Property({ type: 'integer' })
  sentAsIs!: number;

  @Property({ type: 'integer' })
  sentEdited!: number;

  @Property({ type: 'integer' })
  dismissed!: number;

  /** Requests answered with nothing worth showing. */
  @Property({ type: 'integer' })
  none!: number;

  /** Requests the CLI gave no answer to. */
  @Property({ type: 'integer' })
  failed!: number;
}
