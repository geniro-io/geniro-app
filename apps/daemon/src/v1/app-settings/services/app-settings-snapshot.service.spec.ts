import { describe, expect, it, vi } from 'vitest';

import type { AppSettingsValues } from '../app-settings.types';
import { AppSettingsSnapshotService } from './app-settings-snapshot.service';

const settings = {} as AppSettingsValues;

describe('AppSettingsSnapshotService', () => {
  it('tells its listeners when a push or a saved card moves the copy to another revision', () => {
    const snapshots = new AppSettingsSnapshotService();
    const changed = vi.fn();
    snapshots.onChanged(changed);

    snapshots.replace({ revision: 'a', settings });
    snapshots.adopt('b', {});

    expect(changed).toHaveBeenCalledTimes(2);
    expect(snapshots.read()?.revision).toBe('b');
  });

  it('stays quiet when a push repeats the revision it holds', () => {
    const snapshots = new AppSettingsSnapshotService();
    snapshots.replace({ revision: 'a', settings });
    const changed = vi.fn();
    snapshots.onChanged(changed);

    snapshots.replace({ revision: 'a', settings });
    snapshots.adopt('a', {});

    expect(changed).not.toHaveBeenCalled();
  });

  it('stops telling a listener that unsubscribed', () => {
    const snapshots = new AppSettingsSnapshotService();
    const changed = vi.fn();
    snapshots.onChanged(changed)();

    snapshots.replace({ revision: 'a', settings });

    expect(changed).not.toHaveBeenCalled();
  });
});
