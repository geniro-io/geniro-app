import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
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
import { APP_SETTINGS } from '../services/home-store';
import { HomeStores } from '../services/home-stores.service';

const thereSchema = z.object({ settings: HomeAppSettingsSchema.nullable() });
type There = z.infer<typeof thereSchema>;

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
  ) {
    super();
    shares.useHomes((runId) => settings.agentsMayShareOf(runId));
  }

  async read(home: string): Promise<There> {
    return { settings: (await this.homes.open(home)).app };
  }

  async take(home: string, given: HomeAppSettings): Promise<void> {
    const store = await this.homes.open(home);
    await store.setFact(APP_SETTINGS, JSON.stringify(given));
    store.app = given;
    this.settings.homesChanged();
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
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }
}
