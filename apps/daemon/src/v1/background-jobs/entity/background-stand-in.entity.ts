import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

import type { AgentKind } from '../../runs/runs.types';

/** The account the user put in place of a held one; the row goes when the held one opens again. */
@Entity({ tableName: 'background_stand_ins' })
export class BackgroundStandInRow extends TimestampsEntity {
  /** The held account: its CLI and canonical config folder (`accountIdOf`). */
  @PrimaryKey({ type: 'string' })
  id!: string;

  @Property({ type: 'string' })
  agentKind!: AgentKind;

  @Property({ type: 'string', nullable: true })
  configDir: string | null = null;

  /** `BackgroundModelChoice` as JSON. */
  @Property({ type: 'text' })
  choice!: string;

  /** Null: until the held account is signed in again. */
  @Property({ type: DateTimeType, nullable: true })
  until: Date | null = null;
}
