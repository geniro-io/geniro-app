import { randomUUID } from 'node:crypto';

import {
  Entity,
  Index,
  PrimaryKey,
  Property,
  Unique,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * An address a document left by a move or a rename: the place and handle it
 * stood under before, one row for each, naming the last document that left it.
 * A read of that handle is told where it went when the caller reaches it
 * there. Goes with its document, and with the last document to stand there.
 */
@Entity({ tableName: 'knowledge_addresses' })
@Unique({ properties: ['placeKey', 'handle'] })
@Index({ properties: ['documentId'] })
export class KnowledgeAddress extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = randomUUID();

  @Property({ type: 'string' })
  documentId!: string;

  @Property({ type: 'string' })
  placeKey!: string;

  @Property({ type: 'string' })
  handle!: string;
}
