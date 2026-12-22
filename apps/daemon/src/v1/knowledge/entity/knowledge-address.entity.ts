import { randomUUID } from 'node:crypto';

import {
  Entity,
  Index,
  PrimaryKey,
  Property,
} from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * An address a document left by a move or a rename: the place and handle it
 * stood under before. A read of that handle is told where it went when the
 * caller reaches it there. Goes with its document.
 */
@Entity({ tableName: 'knowledge_addresses' })
@Index({ properties: ['handle'] })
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
