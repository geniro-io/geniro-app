import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { environment } from '../../../environments';
import {
  ApprovedFileStore,
  type StoredApprovedFile,
} from '../../../utils/approved-file-store';
import {
  type Plugin,
  PLUGIN_SLUG_RE,
  PLUGIN_SUFFIX,
  PLUGINS_DIR_NAME,
  type StoredPlugin,
} from '../plugins.types';
import { readPluginText } from '../utils/plugin-file';
import { PluginEventBus } from './plugin-events.bus';

export interface PluginStoreOptions {
  /** Directory override (test seam); default `<userData>/plugins`. */
  pluginsDir?: string;
}

/**
 * The plugin files: `<userData>/plugins/<slug>.plugin.yaml`, each approved
 * only while its text equals its copy in `.approved/` (see
 * {@link ApprovedFileStore}).
 */
@Injectable()
export class PluginStoreService {
  private readonly files: ApprovedFileStore<Plugin>;

  constructor(
    options: PluginStoreOptions = {},
    private readonly events?: PluginEventBus,
  ) {
    this.files = new ApprovedFileStore<Plugin>({
      dir:
        options.pluginsDir ?? join(environment.userDataDir, PLUGINS_DIR_NAME),
      suffix: PLUGIN_SUFFIX,
      key: PLUGIN_SLUG_RE,
      keyRule: 'A plugin slug is lowercase letters, digits, - and _',
      noun: 'plugin',
      code: 'PLUGIN',
      keyCode: 'PLUGIN_SLUG_INVALID',
      read: (text) => {
        const read = readPluginText(text);
        return read.ok
          ? { ok: true, value: read.plugin }
          : { ok: false, error: read.error };
      },
      onChange: (slug) => this.events?.publish({ slug }),
    });
  }

  get dir(): string {
    return this.files.dir;
  }

  pathOf(slug: string): string {
    return this.files.pathOf(slug);
  }

  approvedOf({ approvedText }: StoredPlugin): Plugin | null {
    if (approvedText === null) {
      return null;
    }
    const read = readPluginText(approvedText);
    return read.ok ? read.plugin : null;
  }

  async list(): Promise<StoredPlugin[]> {
    return (await this.files.list()).map(pluginOf);
  }

  /** The plugin as it stands on disk, or null when there is no such file. */
  async get(slug: string): Promise<StoredPlugin | null> {
    const stored = await this.files.get(slug);
    return stored === null ? null : pluginOf(stored);
  }

  async getOrThrow(slug: string): Promise<StoredPlugin> {
    return pluginOf(await this.files.getOrThrow(slug));
  }

  /** See {@link ApprovedFileStore.write}. */
  async write(
    slug: string,
    text: string,
    options: { baseHash?: string | null; approve: boolean },
  ): Promise<StoredPlugin> {
    return pluginOf(await this.files.write(slug, text, options));
  }

  /** Approve the text the caller saw; refused `PLUGIN_CHANGED` once the file moved on. */
  async approve(slug: string, hash: string): Promise<StoredPlugin> {
    return pluginOf(await this.files.approve(slug, hash));
  }

  /** See {@link ApprovedFileStore.update}. */
  async update(
    slug: string,
    baseHash: string,
    change: (text: string) => string,
  ): Promise<StoredPlugin> {
    return pluginOf(await this.files.update(slug, baseHash, change));
  }

  /** Remove a plugin and its approved copy after backing the file up; false when there was none. */
  delete(slug: string): Promise<boolean> {
    return this.files.delete(slug);
  }
}

function pluginOf({
  key,
  value,
  ...rest
}: StoredApprovedFile<Plugin>): StoredPlugin {
  return { slug: key, plugin: value, ...rest };
}
