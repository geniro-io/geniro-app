import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { AppSettingsSnapshotService } from '../services/app-settings-snapshot.service';
import { AppSettingsController } from './app-settings.controller';

describe('AppSettingsController', () => {
  it('tells the paired devices once per call to changed, and writes nothing', () => {
    const snapshots = new AppSettingsSnapshotService();
    const told = vi.fn();
    snapshots.onChanged(told);
    const controller = new AppSettingsController(snapshots);

    controller.changed();

    expect(told).toHaveBeenCalledTimes(1);
    expect(snapshots.read()).toBeNull();
  });

  it('serves changed to Electron main only, as an empty POST', () => {
    const route = AppSettingsController.prototype.changed;

    expect(Reflect.getMetadata(PATH_METADATA, route)).toBe('changed');
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, route)).toBe(204);
    expect(Reflect.getMetadata(GUARDS_METADATA, route)).toEqual([
      DesktopOnlyGuard,
    ]);
  });
});
