import { Injectable } from '@nestjs/common';

import type {
  AppSettingsSnapshot,
  AppSettingsValues,
} from '../app-settings.types';

/**
 * The copy of the app's settings the daemon holds in memory, pushed by Electron
 * main (`PUT /v1/app-settings/snapshot`). A saved settings card moves it on to
 * the revision its window reported, with the values the card wrote. Electron
 * main tells `announce` after every write to settings.json, whichever key it
 * changed, and that is told to the listeners, which is how a paired device
 * learns the Mac's settings changed.
 */
@Injectable()
export class AppSettingsSnapshotService {
  private snapshot: AppSettingsSnapshot | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly valueListeners = new Set<() => void>();

  replace(snapshot: AppSettingsSnapshot): void {
    this.snapshot = snapshot;
    this.tellValues();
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
    this.tellValues();
  }

  /** Told once this copy holds new values, which {@link onChanged} does not wait for. */
  onValues(listener: () => void): void {
    this.valueListeners.add(listener);
  }

  private tellValues(): void {
    for (const listener of this.valueListeners) {
      listener();
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  announce(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
