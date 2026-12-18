import { Injectable } from '@nestjs/common';

import type {
  AppSettingsSnapshot,
  AppSettingsValues,
} from '../app-settings.types';

/**
 * The copy of the app's settings the daemon holds in memory, pushed by Electron
 * main (`PUT /v1/app-settings/snapshot`). A saved settings card moves it on to
 * the revision its window reported, with the values the card wrote. Every move
 * to another revision is told to its listeners, which is how a paired device
 * learns the Mac's settings changed.
 */
@Injectable()
export class AppSettingsSnapshotService {
  private snapshot: AppSettingsSnapshot | null = null;
  private readonly listeners = new Set<() => void>();

  replace(snapshot: AppSettingsSnapshot): void {
    const moved = this.snapshot?.revision !== snapshot.revision;
    this.snapshot = snapshot;
    if (moved) {
      this.announce();
    }
  }

  read(): AppSettingsSnapshot | null {
    return this.snapshot;
  }

  adopt(revision: string, values: Partial<AppSettingsValues>): void {
    if (this.snapshot === null) {
      return;
    }
    const moved = this.snapshot.revision !== revision;
    this.snapshot = {
      revision,
      settings: { ...this.snapshot.settings, ...values },
    };
    if (moved) {
      this.announce();
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private announce(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
