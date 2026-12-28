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
   * Every change, or none with the reason when they would leave the plugin with
   * more than it may keep. Values past their time go first.
   */
  async apply(
    pluginId: string,
    projectId: string,
    changes: readonly PluginRecordChange[],
    now: Date,
    txEm: EntityManager,
  ): Promise<string | null> {
    const repo = this.getRepo(txEm);
    await repo.nativeDelete({ pluginId, expiresAt: { $lte: now } });
    const at = (place: string, key: string): string =>
      JSON.stringify([place, key]);
    const held = new Map(
      (await repo.find({ pluginId })).map((row) => [
        at(row.projectId, row.key),
        row,
      ]),
    );
    // A place that is every place shares its keys with the shared ones: the last line of a key counts.
    const wanted = new Map(
      changes.map(({ shared, ...change }) => {
        const place = shared ? '' : projectId;
        return [at(place, change.key), { ...change, projectId: place }];
      }),
    );
    const kept = new Map<string, { key: string; value: string }>(held);
    for (const [place, { key, value }] of wanted) {
      if (value === null) {
        kept.delete(place);
      } else {
        kept.set(place, { key, value });
      }
    }
    if (kept.size > PLUGIN_RECORDS_MAX) {
      return `it would keep more than ${PLUGIN_RECORDS_MAX.toLocaleString('en-US')} values`;
    }
    const bytes = [...kept.values()].reduce((sum, row) => sum + sizeOf(row), 0);
    if (bytes > PLUGIN_RECORDS_MAX_BYTES) {
      return `it would keep more than ${PLUGIN_RECORDS_MAX_BYTES / 1024 / 1024} MB`;
    }
    for (const [place, { value, ...fields }] of wanted) {
      const row = held.get(place);
      if (value === null) {
        if (row !== undefined) {
          txEm.remove(row);
        }
      } else if (row === undefined) {
        repo.create({ pluginId, value, ...fields }, { partial: true });
      } else {
        Object.assign(row, { value, expiresAt: fields.expiresAt });
      }
    }
    await txEm.flush();
    return null;
  }

  /** **Irreversible.** */
  async purge(pluginId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ pluginId });
  }
}
