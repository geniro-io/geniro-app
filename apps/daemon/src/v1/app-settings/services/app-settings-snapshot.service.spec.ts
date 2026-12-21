import { describe, expect, it, vi } from 'vitest';

import type { AppSettingsValues } from '../app-settings.types';
import { AppSettingsSnapshotService } from './app-settings-snapshot.service';

const settings = {} as AppSettingsValues;

describe('AppSettingsSnapshotService', () => {
  it('tells its listeners each time main announces a settings write', () => {
    const snapshots = new AppSettingsSnapshotService();
    const changed = vi.fn();
    snapshots.onChanged(changed);

    snapshots.announce();
    snapshots.announce();

    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('moves to a pushed or saved revision without telling anyone', () => {
    const snapshots = new AppSettingsSnapshotService();
    const changed = vi.fn();
    snapshots.onChanged(changed);

    snapshots.replace({ revision: 'a', settings });
    snapshots.adopt('b', {});

    expect(changed).not.toHaveBeenCalled();
    expect(snapshots.read()?.revision).toBe('b');
  });

  it('stops telling a listener that unsubscribed', () => {
    const snapshots = new AppSettingsSnapshotService();
    const changed = vi.fn();
    snapshots.onChanged(changed)();

    snapshots.announce();

    expect(changed).not.toHaveBeenCalled();
  });
});
