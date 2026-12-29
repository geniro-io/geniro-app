import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { PluginInstall } from '../entity/plugin-install.entity';

/** `plugin_installs` — each life of a plugin, the ended ones too. */
@Injectable()
export class PluginInstallDao extends BaseDao<PluginInstall> {
  constructor(em: EntityManager) {
    super(em, PluginInstall);
  }

  list(): Promise<PluginInstall[]> {
    return this.getRepo(this.em.fork()).find(
      {},
      { orderBy: { createdAt: 'asc', id: 'asc' }, disableIdentityMap: true },
    );
  }

  standing(slug: string): Promise<PluginInstall | null> {
    return this.getRepo(this.em.fork()).findOne(
      { slug, removedAt: null },
      { orderBy: { createdAt: 'desc' }, disableIdentityMap: true },
    );
  }

  read(id: string): Promise<PluginInstall | null> {
    return this.getRepo(this.em.fork()).findOne(
      { id },
      { disableIdentityMap: true },
    );
  }

  async begin(slug: string, name: string): Promise<PluginInstall> {
    const em = this.em.fork();
    const row = this.getRepo(em).create({ slug, name }, { partial: true });
    await em.flush();
    return row;
  }

  async rename(id: string, name: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate({ id }, { name });
  }

  /** End the standing life of each of these slugs. */
  async end(slugs: readonly string[], at: Date): Promise<number> {
    return this.getRepo(this.em.fork()).nativeUpdate(
      { slug: { $in: [...slugs] }, removedAt: null },
      { removedAt: at },
    );
  }

  /** **Irreversible.** */
  async purge(id: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ id });
  }
}
