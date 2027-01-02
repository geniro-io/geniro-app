import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { PullRequestNewsService } from '../../agents/services/pull-request-news.service';
import {
  type HomeAppSettings,
  HomeAppSettingsSchema,
} from '../../app-settings/app-settings.types';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import {
  type SyncAnswer,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import { markOf } from '../../machines/utils/given-rows';
import { ShareService } from '../../shares/services/share.service';
import { SuggestedRepliesConfigService } from '../../suggested-replies/services/suggested-replies-config.service';
import type { SuggestedRepliesConfig } from '../../suggested-replies/suggested-replies.types';
import { APP_SETTINGS } from '../services/home-store';
import { HomeStores } from '../services/home-stores.service';

const thereSchema = z.object({ settings: HomeAppSettingsSchema.nullable() });
type There = z.infer<typeof thereSchema>;

/** An account folder of this Mac means nothing on a server. */
function withoutAccount(
  config: SuggestedRepliesConfig | null,
): SuggestedRepliesConfig | null {
  return config?.chosen
    ? { ...config, chosen: { ...config.chosen, configDir: null } }
    : config;
}

/** The settings of the app its chats go by wherever they run. */
@Injectable()
export class AppSettingsPart extends SyncedPart<There, HomeAppSettings> {
  readonly id = 'app-settings';
  readonly title = 'Rules, skills and plugins';
  readonly thereSchema = thereSchema;
  readonly givenSchema = HomeAppSettingsSchema;
  override readonly mustHold = true;

  constructor(
    private readonly homes: HomeStores,
    private readonly settings: AppSettingsSnapshotService,
    private readonly tools: GeniroToolsModeService,
    private readonly shares: ShareService,
    private readonly suggestions: SuggestedRepliesConfigService,
    private readonly pullRequests: PullRequestNewsService,
  ) {
    super();
    shares.useHomes((runId) => settings.agentsMayShareOf(runId));
    pullRequests.useHomes((runId) => settings.pullRequestFixOf(runId));
  }

  async read(home: string): Promise<There> {
    return { settings: (await this.homes.open(home)).app };
  }

  async take(home: string, given: HomeAppSettings): Promise<void> {
    const store = await this.homes.open(home);
    const before = store.app?.pullRequestFix ?? null;
    await store.setFact(APP_SETTINGS, JSON.stringify(given));
    store.app = given;
    this.settings.homesChanged();
    if (JSON.stringify(before) !== JSON.stringify(given.pullRequestFix)) {
      this.pullRequests.homesSwitched();
    }
  }

  answer({ settings }: There): Promise<SyncAnswer<HomeAppSettings>> {
    const own = this.settings.read()?.settings;
    const { picked } = this.tools;
    const given =
      own === undefined || picked === null
        ? null
        : {
            agentsAtOnce: own.agentsAtOnce,
            tools: picked,
            agentsMayShare: this.shares.agentsMayShare(),
            pullRequestFix: this.pullRequests.fixConfig(),
            suggestedReplies: withoutAccount(this.suggestions.pushed),
          };
    return Promise.resolve({
      gives:
        given === null ||
        (settings !== null && markOf(settings) === markOf(given))
          ? []
          : [given],
      holds: null,
      stayed: [],
    });
  }

  onChanged(listener: () => void): () => void {
    const stops = [
      this.settings.onValues(listener),
      this.tools.onChanged(listener),
      this.shares.onConfig(listener),
      this.suggestions.onChanged(listener),
      this.pullRequests.onFixConfig(listener),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }
}
