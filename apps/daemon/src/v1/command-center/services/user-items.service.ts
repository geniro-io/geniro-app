import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { CloseTodoAnswer, UserItemAction } from '../../agents/chat.types';
import {
  type CreateUserItem,
  type UpdateUserItem,
  USER_DONE_HOLDS_MS,
  type UserItemWire,
} from '../command-center.types';
import { UserItemDao } from '../dao/user-item.dao';
import type { UserItem } from '../entity/user-item.entity';
import { CommandCenterEventBus } from './command-center-events.bus';

/** What the manager asks to add: its thread already resolved to a run. */
export interface ManagerUserItem {
  text: string;
  action: UserItemAction | null;
  runId: string | null;
  prUrl: string | null;
}

export type ManagerAddResult =
  | { status: 'added' | 'exists'; item: UserItemWire }
  | { status: 'closed_by_user'; item: UserItemWire; doneAt: string };

function wireOf(item: UserItem): UserItemWire {
  return {
    id: item.id,
    text: item.text,
    action: item.action,
    runId: item.runId,
    projectId: item.projectId,
    prUrl: item.prUrl,
    createdBy: item.createdBy,
    createdAt: item.createdAt.toISOString(),
    doneAt: item.doneAt?.toISOString() ?? null,
  };
}

function sameWords(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/**
 * The user's own to-do list. Every change tells the windows to read it again;
 * the manager may add to it, and may close only what a manager added.
 */
@Injectable()
export class UserItemsService {
  constructor(
    private readonly em: EntityManager,
    private readonly items: UserItemDao,
    private readonly events: CommandCenterEventBus,
  ) {}

  async list(): Promise<UserItemWire[]> {
    return (await this.items.open()).map(wireOf);
  }

  /** The open items a manager added, which are the ones it may close. */
  async listOfManager(): Promise<UserItemWire[]> {
    return (await this.items.open('manager')).map(wireOf);
  }

  async create(input: CreateUserItem): Promise<UserItemWire> {
    const item = await this.items.create(
      {
        text: input.text,
        action: input.action ?? null,
        runId: input.runId ?? null,
        projectId: input.projectId ?? null,
        prUrl: input.prUrl ?? null,
        createdBy: 'user',
      },
      this.em.fork(),
    );
    this.events.publishItemsChanged();
    return wireOf(item);
  }

  /** The user's edit: new words, a tick, or its undo. */
  async update(id: string, input: UpdateUserItem): Promise<UserItemWire> {
    const em = this.em.fork();
    const item = await this.items.getById(id, em);
    if (item === null) {
      throw new NotFoundException('USER_ITEM_NOT_FOUND');
    }
    if (input.text !== undefined) {
      item.text = input.text;
    }
    if (input.done === false) {
      item.doneAt = null;
      item.doneBy = null;
    } else if (input.done === true && item.doneBy !== 'user') {
      item.doneAt = new Date();
      item.doneBy = 'user';
    }
    await em.flush();
    this.events.publishItemsChanged();
    return wireOf(item);
  }

  async remove(id: string): Promise<void> {
    await this.items.hardDelete({ id }, this.em.fork());
    this.events.publishItemsChanged();
  }

  /**
   * Add an item for a manager, unless the same words about the same thread
   * stand open, or the user ticked them off within {@link USER_DONE_HOLDS_MS}.
   * Read and written in one transaction, so two calls at once add one.
   */
  async addForManager(input: ManagerUserItem): Promise<ManagerAddResult> {
    const result = await this.em
      .fork()
      .transactional(async (tx): Promise<ManagerAddResult> => {
        const since = new Date(Date.now() - USER_DONE_HOLDS_MS);
        const same = (
          await this.items.repeatable(input.runId, since, tx)
        ).filter((item) => sameWords(item.text, input.text));
        const open = same.find((item) => item.doneAt === null);
        if (open !== undefined) {
          return { status: 'exists', item: wireOf(open) };
        }
        const ticked = same.find((item) => item.doneAt !== null);
        if (ticked?.doneAt) {
          return {
            status: 'closed_by_user',
            item: wireOf(ticked),
            doneAt: ticked.doneAt.toISOString(),
          };
        }
        const item = await this.items.create(
          { ...input, createdBy: 'manager' },
          tx,
        );
        return { status: 'added', item: wireOf(item) };
      });
    if (result.status === 'added') {
      this.events.publishItemsChanged();
    }
    return result;
  }

  async closeForManager(id: string): Promise<CloseTodoAnswer> {
    const em = this.em.fork();
    const item = await this.items.getById(id, em);
    if (item === null) {
      return { status: 'not_found', id };
    }
    if (item.createdBy !== 'manager') {
      return { status: 'not_yours', id };
    }
    if (item.doneAt !== null) {
      return { status: 'already_closed', id, text: item.text };
    }
    item.doneAt = new Date();
    item.doneBy = 'manager';
    await em.flush();
    this.events.publishItemsChanged();
    return { status: 'closed', id, text: item.text };
  }
}
