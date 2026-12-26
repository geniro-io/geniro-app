import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  HOST_DELETE_PLUGIN_TOOL,
  type HostResourceOutcome,
} from '../../agents/chat.types';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import { notSavedOf } from '../../agents/utils/resource-card-values';
import { PluginStoreService } from './plugin-store.service';
import { PluginsService } from './plugins.service';

export interface DeletePluginArgs {
  slug: string;
}

/** The card a `delete_plugin` call raises, and its write: the plugin folder and its approved copy go. */
@Injectable()
export class DeletePluginCard
  implements ResourceCardAdapter<DeletePluginArgs>, OnModuleInit
{
  readonly toolName = HOST_DELETE_PLUGIN_TOOL;

  constructor(
    private readonly store: PluginStoreService,
    private readonly plugins: PluginsService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: DeletePluginArgs): Promise<ResourceCardPrepared> {
    const stored = await this.store.get(args.slug);
    if (stored === null) {
      return {
        ok: false,
        code: 'PLUGIN_NOT_FOUND',
        message: `no plugin named ${args.slug}`,
      };
    }
    const name = stored.plugin?.name ?? args.slug;
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: { slug: args.slug, hash: stored.hash },
        input: {
          resource: 'plugin',
          action: 'delete',
          name,
          summary: `Delete plugin ${name}`,
          primary: 'Delete plugin',
          consequences: [
            {
              kind: 'deleted',
              label: 'The plugin folder and its approved copy',
            },
            { kind: 'kept', label: 'Its backups' },
          ],
        },
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { slug, hash } = plan as { slug: string; hash: string };
    try {
      const stored = await this.store.get(slug);
      if (stored === null) {
        return { status: 'not-saved', reason: 'the plugin is gone' };
      }
      if (stored.hash !== hash) {
        return {
          status: 'not-saved',
          reason: 'the plugin changed since the card was shown',
        };
      }
      await this.plugins.delete(slug);
      return { status: 'saved', id: slug };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}
