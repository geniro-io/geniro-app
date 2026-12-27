import { Injectable } from '@nestjs/common';

import { KeyedChain } from '../../agents/utils/keyed-chain';
import { PluginInstallDao } from '../dao/plugin-install.dao';
import { PluginMessageDao } from '../dao/plugin-message.dao';
import { PluginPlaceDao } from '../dao/plugin-place.dao';
import { PluginRecordDao } from '../dao/plugin-record.dao';
import type { PluginKeptData } from '../plugins.types';
import { PluginStoreService } from './plugin-store.service';

/**
 * Whose the kept values are: each life of a plugin has an id of its own, which
 * its records, messages and runs hang on. A folder that goes ends it, by a
 * delete or by hand, so the next plugin of that name starts with nothing.
 */
@Injectable()
export class PluginInstallsService {
  private readonly turns = new KeyedChain();

  constructor(
    private readonly store: PluginStoreService,
    private readonly installs: PluginInstallDao,
    private readonly records: PluginRecordDao,
    private readonly places: PluginPlaceDao,
    private readonly messages: PluginMessageDao,
  ) {}

  /** The id of an approved plugin's present life, begun when it has none. */
  idOf(slug: string, name: string): Promise<string> {
    return this.turns.run(slug, async () => {
      const standing = await this.installs.standing(slug);
      if (standing === null) {
        return (await this.installs.begin(slug, name)).id;
      }
      if (standing.name !== name) {
        await this.installs.rename(standing.id, name);
      }
      return standing.id;
    });
  }

  async standingId(slug: string): Promise<string | null> {
    return (await this.installs.standing(slug))?.id ?? null;
  }

  /** The slugs and names of every life, by its id. */
  async names(): Promise<Map<string, { slug: string | null; name: string }>> {
    return new Map(
      (await this.installs.list()).map(({ id, slug, name, removedAt }) => [
        id,
        { slug: removedAt === null ? slug : null, name },
      ]),
    );
  }

  /** The plugin's folder went: its life ends, and what it kept stays unless `withData`. */
  end(slug: string, withData: boolean): Promise<void> {
    return this.turns.run(slug, async () => {
      const standing = await this.installs.standing(slug);
      await this.installs.end([slug], new Date());
      if (standing !== null && withData) {
        await this.purge(standing.id);
      }
    });
  }

  /** The user switched the schedule on again: every place it had stopped in runs. */
  async resume(slug: string): Promise<void> {
    const id = await this.standingId(slug);
    if (id !== null) {
      await this.places.resume(id);
    }
  }

  /** End the life of every plugin whose folder was removed by hand. */
  async endGone(): Promise<void> {
    for (const { slug, removedAt } of await this.installs.list()) {
      if (removedAt === null && (await this.store.dropRemoved(slug))) {
        await this.end(slug, false);
      }
    }
  }

  /** What each plugin keeps, the removed ones too; one that keeps nothing is left out. */
  async kept(): Promise<PluginKeptData[]> {
    const totals = await this.records.totals(new Date());
    return (await this.installs.list()).flatMap(
      ({ id, slug, name, removedAt }) => {
        const total = totals.get(id);
        return total === undefined
          ? []
          : [{ id, slug, name, removed: removedAt !== null, ...total }];
      },
    );
  }

  /** **Irreversible**: everything one life of a plugin kept, and an ended one itself. */
  async purge(id: string): Promise<void> {
    await this.records.purge(id);
    const install = await this.installs.read(id);
    if (install !== null && install.removedAt === null) {
      return;
    }
    await this.places.purge(id);
    await this.messages.purge(id);
    await this.installs.purge(id);
  }
}
