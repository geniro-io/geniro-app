import { Injectable } from '@nestjs/common';

import type {
  AppSettingsSnapshot,
  AppSettingsValues,
  HomeAppSettings,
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
  private homeOf: (runId: string) => HomeAppSettings | null = () => null;

  replace(snapshot: AppSettingsSnapshot): void {
    this.snapshot = snapshot;
    this.tellValues();
  }

  read(): AppSettingsSnapshot | null {
    return this.snapshot;
  }

  /** Where the settings of the Macs whose chats run here are read: none for a chat of this Geniro. */
  useHomes(homeOf: (runId: string) => HomeAppSettings | null): void {
    this.homeOf = homeOf;
  }

  /** What a Mac whose chats run here set has changed. */
  homesChanged(): void {
    this.tellValues();
  }

  /** Whether agents of the Mac whose chat this is may share, null for a chat of this Geniro. */
  agentsMayShareOf(runId: string): boolean | null {
    return this.homeOf(runId)?.agentsMayShare ?? null;
  }

  /** The pull request switch of the Mac whose chat this is, null for a chat of this Geniro. */
  pullRequestFixOf(runId: string): HomeAppSettings['pullRequestFix'] {
    return this.homeOf(runId)?.pullRequestFix ?? null;
  }

  /** The limit of the Geniro the run was started from, null for none. */
  agentsAtOnceOf(runId: string): number | null {
    const settings = this.homeOf(runId) ?? this.snapshot?.settings;
    return settings?.agentsAtOnce ?? null;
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
  onValues(listener: () => void): () => void {
    this.valueListeners.add(listener);
    return () => {
      this.valueListeners.delete(listener);
    };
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
