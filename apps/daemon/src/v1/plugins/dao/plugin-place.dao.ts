import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { PluginPlaceState } from '../entity/plugin-place.entity';

type PlaceFields = Partial<
  Pick<
    PluginPlaceState,
    | 'nextRunAt'
    | 'plannedFrom'
    | 'failures'
    | 'pausedAt'
    | 'lastRun'
    | 'toldKey'
  >
>;

/** `plugin_places` — how each plugin's own runs stand in each place. */
@Injectable()
export class PluginPlaceDao extends BaseDao<PluginPlaceState> {
  constructor(em: EntityManager) {
    super(em, PluginPlaceState);
  }

  list(): Promise<PluginPlaceState[]> {
    return this.getRepo(this.em.fork()).find({}, { disableIdentityMap: true });
  }

  /** How the plugin stands in this place; a place it never ran in has a fresh row. */
  async read(pluginId: string, projectId: string): Promise<PluginPlaceState> {
    return (
      (await this.getRepo(this.em.fork()).findOne(
        { pluginId, projectId },
        { disableIdentityMap: true },
      )) ?? Object.assign(new PluginPlaceState(), { pluginId, projectId })
    );
  }

  async write(
    pluginId: string,
    projectId: string,
    fields: PlaceFields,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).transactional(async (tx) => {
      const repo = this.getRepo(tx);
      const row = await repo.findOne({ pluginId, projectId });
      if (row === null) {
        repo.create({ pluginId, projectId, ...fields }, { partial: true });
      } else {
        Object.assign(row, fields);
      }
    });
  }

  /** Every place of a plugin runs by itself again, planned anew from now. */
  async resume(pluginId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      { pluginId },
      { pausedAt: null, failures: 0, nextRunAt: null },
    );
  }

  /** **Irreversible.** */
  async purge(pluginId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ pluginId });
  }
}
