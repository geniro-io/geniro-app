import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { CommandCenterStartGroup } from '../entity/command-center-start-group.entity';

type GroupFields = Pick<
  CommandCenterStartGroup,
  | 'managerRunId'
  | 'turnKey'
  | 'works'
  | 'askedByUser'
  | 'cardId'
  | 'answeredAt'
  | 'answerToldSeq'
  | 'toldSeq'
  | 'wakeDropped'
>;

/** `command_center_start_groups` — the threads a chat asked to start, by the turn it asked in. */
@Injectable()
export class CommandCenterStartGroupDao extends BaseDao<CommandCenterStartGroup> {
  constructor(em: EntityManager) {
    super(em, CommandCenterStartGroup);
  }

  async create(
    fields: Pick<
      GroupFields,
      'managerRunId' | 'turnKey' | 'works' | 'askedByUser'
    >,
    txEm?: EntityManager,
  ): Promise<CommandCenterStartGroup> {
    const em = txEm ?? this.em.fork();
    const row = this.getRepo(em).create(fields, { partial: true });
    await em.flush();
    return row;
  }

  read(
    id: string,
    txEm?: EntityManager,
  ): Promise<CommandCenterStartGroup | null> {
    return this.getRepo(txEm ?? this.em.fork()).findOne(
      { id },
      { disableIdentityMap: true },
    );
  }

  /** A chat's groups, oldest first. */
  listOf(
    managerRunId: string,
    txEm?: EntityManager,
  ): Promise<CommandCenterStartGroup[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { managerRunId },
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  /** Every group whose reports no turn was given yet. */
  listUntold(): Promise<CommandCenterStartGroup[]> {
    return this.getRepo(this.em.fork()).find(
      { toldSeq: null },
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  async change(
    id: string,
    fields: Partial<GroupFields>,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm ?? this.em.fork()).nativeUpdate({ id }, fields);
  }

  async deleteOf(managerRunId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ managerRunId });
  }
}
