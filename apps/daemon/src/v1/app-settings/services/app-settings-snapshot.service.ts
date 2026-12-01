import { Injectable } from '@nestjs/common';

import type {
  AppSettingsSnapshot,
  AppSettingsValues,
} from '../app-settings.types';

/**
 * The copy of the app's settings the daemon holds in memory, pushed by Electron
 * main (`PUT /v1/app-settings/snapshot`). A saved settings card moves it on to
 * the revision its window reported, with the values the card wrote.
 */
@Injectable()
export class AppSettingsSnapshotService {
  private snapshot: AppSettingsSnapshot | null = null;

  replace(snapshot: AppSettingsSnapshot): void {
    this.snapshot = snapshot;
  }

  read(): AppSettingsSnapshot | null {
    return this.snapshot;
  }

  adopt(revision: string, values: Partial<AppSettingsValues>): void {
    if (this.snapshot === null) {
      return;
    }
    this.snapshot = {
      revision,
      settings: { ...this.snapshot.settings, ...values },
    };
  }
}
