import type { DaemonHandle, Settings } from '../shared/contracts';
import { announceSettingsWritten } from './app-settings-announce';
import {
  notifySettingsChanged,
  type SettingsNotifyTarget,
} from './settings-changed-notify';

/** What one settings write does besides telling people: a push to the daemon, a local switch. */
export type SettingsWrittenEffect = (
  settings: Settings,
  handle: DaemonHandle | null,
) => unknown;

export interface SettingsWrittenDeps {
  windows: () => readonly SettingsNotifyTarget[];
  handle: () => DaemonHandle | null;
  reportAnnounce: (message: string) => void;
  effects: readonly SettingsWrittenEffect[];
  fetchImpl?: typeof fetch;
}

/**
 * Everything a write to settings.json sets going: every window is told, the
 * daemon is asked to tell the paired devices (whichever key changed), then each
 * effect runs. Told after the write, so nothing here may throw into it.
 */
export function settingsWritten(
  settings: Settings,
  deps: SettingsWrittenDeps,
): void {
  const handle = deps.handle();
  notifySettingsChanged(deps.windows());
  void announceSettingsWritten(handle, deps.reportAnnounce, deps.fetchImpl);
  for (const effect of deps.effects) {
    void effect(settings, handle);
  }
}
