import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  type HomeAppSettings,
  HomeAppSettingsSchema,
} from '../../app-settings/app-settings.types';
import { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import {
  type SyncAnswer,
  SyncedPart,
} from '../../machines/adapters/synced-part';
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

  constructor(
    private readonly homes: HomeStores,
    private readonly settings: AppSettingsSnapshotService,
  ) {
    super();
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
    const isTheSame =
      own === undefined ||
      (settings !== null && settings.agentsAtOnce === own.agentsAtOnce);
    return Promise.resolve({
      gives: isTheSame ? [] : [{ agentsAtOnce: own.agentsAtOnce }],
      holds: null,
      stayed: [],
    });
  }

  onChanged(listener: () => void): () => void {
    return this.settings.onValues(listener);
  }
}
