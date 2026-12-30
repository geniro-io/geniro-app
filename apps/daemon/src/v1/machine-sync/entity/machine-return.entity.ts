import { randomUUID } from 'node:crypto';

import {
  Entity,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * What this Mac already did with a change made on a machine. It stands until
 * the machine was heard to have the answer: the same change said again is not
 * put to the user a second time.
 */
@Entity({ tableName: 'machine_returns' })
@Unique({ properties: ['geniroId', 'kind', 'rowId'] })
export class MachineReturn extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  /** The Geniro of that machine. */
  @Property({ type: 'string' })
  geniroId!: string;

  @Property({ type: 'string' })
  kind!: string;

  @Property({ type: 'string' })
  rowId!: string;

  /** The mark of what stood there; empty for one that was deleted. */
  @Property({ type: 'string' })
  mark!: string;

  /** Whether this Mac had just that afterwards. */
  @Property({ type: 'boolean' })
  taken!: boolean;
}
