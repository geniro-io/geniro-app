import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { PluginRecord } from '../entity/plugin-record.entity';
import { PLUGIN_RECORDS_MAX, PLUGIN_RECORDS_MAX_BYTES } from '../plugins.types';
import type { PluginRecordChange } from '../utils/plugin-saved-records';

const sizeOf = ({ key, value }: { key: string; value: string }): number =>
  Buffer.byteLength(key) + Buffer.byteLength(value);

const standing = (now: Date) => ({
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
});

/** How much one plugin keeps. */
export interface PluginRecordTotals {
  records: number;
  bytes: number;
}

/** `plugin_records` — what each plugin keeps between its runs. */
@Injectable()
export class PluginRecordDao extends BaseDao<PluginRecord> {
  constructor(em: EntityManager) {
    super(em, PluginRecord);
  }

  /** What a run in this place may read: the place's own values and those every place shares. */
  listFor(
    pluginId: string,
    projectId: string,
    now: Date,
  ): Promise<PluginRecord[]> {
    return this.getRepo(this.em.fork()).find(
      { pluginId, projectId: { $in: [projectId, ''] }, ...standing(now) },
      { orderBy: { key: 'asc' }, disableIdentityMap: true },
    );
  }

  async totals(now: Date): Promise<Map<string, PluginRecordTotals>> {
    const totals = new Map<string, PluginRecordTotals>();
    for (const row of await this.getRepo(this.em.fork()).find(standing(now), {
      fields: ['pluginId', 'key', 'value'],
      disableIdentityMap: true,
    })) {
      const total = totals.get(row.pluginId) ?? { records: 0, bytes: 0 };
      total.records += 1;
      total.bytes += sizeOf(row);
      totals.set(row.pluginId, total);
    }
    return totals;
  }

  countOf(pluginId: string, now: Date): Promise<number> {
    return this.getRepo(this.em.fork()).count({ pluginId, ...standing(now) });
  }

  /**
   * Every change or none, in one transaction; the reason when they would leave
   * the plugin with more than it may keep. Values past their time go first.
   */
  async apply(
    pluginId: string,
    projectId: string,
    changes: readonly PluginRecordChange[],
    now: Date,
  ): Promise<string | null> {
    const em = this.em.fork();
    await em.begin();
    try {
      const repo = this.getRepo(em);
      await repo.nativeDelete({ pluginId, expiresAt: { $lte: now } });
      const rows = await repo.find({ pluginId });
      const byKey = new Map(
        rows.map((row) => [JSON.stringify([row.projectId, row.key]), row]),
      );
      for (const { key, shared, value, expiresAt } of changes) {
        const place = shared ? '' : projectId;
        const at = JSON.stringify([place, key]);
        const row = byKey.get(at);
        if (value === null) {
          if (row !== undefined) {
            em.remove(row);
            byKey.delete(at);
          }
        } else if (row === undefined) {
          byKey.set(
            at,
            repo.create(
              { pluginId, projectId: place, key, value, expiresAt },
              { partial: true },
            ),
          );
        } else {
          Object.assign(row, { value, expiresAt });
        }
      }
      const kept = [...byKey.values()];
      const over =
        kept.length > PLUGIN_RECORDS_MAX
          ? `it would keep more than ${PLUGIN_RECORDS_MAX.toLocaleString('en-US')} values`
          : kept.reduce((sum, row) => sum + sizeOf(row), 0) >
              PLUGIN_RECORDS_MAX_BYTES
            ? `it would keep more than ${PLUGIN_RECORDS_MAX_BYTES / 1024 / 1024} MB`
            : null;
      if (over !== null) {
        await em.rollback();
        return over;
      }
      await em.commit();
      return null;
    } catch (error) {
      await em.rollback();
      throw error;
    }
  }

  /** **Irreversible.** */
  async purge(pluginId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ pluginId });
  }
}
