import { PrimaryKeyProp } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';

/**
 * What a Mac last gave of one row it shares: the base every merge starts from.
 * It stands in the store of that Mac alone, never in this Geniro's own
 * database, so it is no `*.entity.ts` that database would pick up.
 */
@Entity({ tableName: 'given_rows' })
export class GivenRow {
  [PrimaryKeyProp]?: ['kind', 'rowId'];

  @PrimaryKey({ type: 'string' })
  kind!: string;

  @PrimaryKey({ type: 'string' })
  rowId!: string;

  /** The mark the Mac knows it by. */
  @Property({ type: 'string' })
  mark!: string;

  /** The mark of the row as it was laid here; another one means it was changed since. */
  @Property({ type: 'string' })
  laid!: string;
}

/** What a Mac's store holds beside its rows, by name. */
@Entity({ tableName: 'given_facts' })
export class GivenFact {
  @PrimaryKey({ type: 'string' })
  name!: string;

  @Property({ type: 'text' })
  value!: string;
}
