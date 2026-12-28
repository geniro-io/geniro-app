import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { PluginMessage } from '../entity/plugin-message.entity';
import { PLUGIN_MESSAGES_KEPT } from '../plugins.types';

/** `plugin_messages` — what plugins wrote to the manager, newest kept. */
@Injectable()
export class PluginMessageDao extends BaseDao<PluginMessage> {
  constructor(em: EntityManager) {
    super(em, PluginMessage);
  }

  read(id: string): Promise<PluginMessage | null> {
    return this.getRepo(this.em.fork()).findOne(
      { id },
      { disableIdentityMap: true },
    );
  }

  /** The messages of one plugin in one place, newest first. */
  listOf(pluginId: string, projectId: string): Promise<PluginMessage[]> {
    return this.getRepo(this.em.fork()).find(
      { pluginId, projectId },
      { orderBy: { number: 'desc' }, disableIdentityMap: true },
    );
  }

  /** The newest message of each kind in each place of every plugin, oldest first. */
  async newest(): Promise<PluginMessage[]> {
    const rows = await this.getRepo(this.em.fork()).find(
      {},
      { orderBy: { number: 'desc' }, disableIdentityMap: true },
    );
    const seen = new Set<string>();
    return rows
      .filter(({ pluginId, projectId, kind }) => {
        const key = JSON.stringify([pluginId, projectId, kind]);
        return !seen.has(key) && seen.add(key) !== undefined;
      })
      .reverse();
  }

  /** Add a message under the next number and drop the oldest of its place past those kept. */
  add(
    fields: Pick<
      PluginMessage,
      'pluginId' | 'projectId' | 'kind' | 'content' | 'sentAt'
    >,
    txEm?: EntityManager,
  ): Promise<PluginMessage> {
    return (txEm ?? this.em.fork()).transactional(async (tx) => {
      const repo = this.getRepo(tx);
      const [last] = await repo.find(
        {},
        { orderBy: { number: 'desc' }, limit: 1 },
      );
      const row = repo.create(
        { ...fields, number: (last?.number ?? 0) + 1 },
        { partial: true },
      );
      await tx.flush();
      const kept = await repo.find(
        { pluginId: fields.pluginId, projectId: fields.projectId },
        { orderBy: { number: 'desc' } },
      );
      for (const message of kept.slice(PLUGIN_MESSAGES_KEPT)) {
        tx.remove(message);
      }
      return row;
    });
  }

  /** Change what became of the items, on the row as it stands. */
  async answer(
    id: string,
    change: (answers: string) => string | null,
    txEm?: EntityManager,
  ): Promise<boolean> {
    return (txEm ?? this.em.fork()).transactional(async (tx) => {
      const row = await this.getRepo(tx).findOne({ id });
      const next = row === null ? null : change(row.answers);
      if (row === null || next === null) {
        return false;
      }
      row.answers = next;
      return true;
    });
  }

  async setPosted(id: string, runId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      { id },
      { postedRunId: runId },
    );
  }

  /** **Irreversible.** */
  async purge(pluginId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ pluginId });
  }
}
