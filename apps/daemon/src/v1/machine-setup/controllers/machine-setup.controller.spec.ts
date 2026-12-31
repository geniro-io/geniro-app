import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import { MachineSetupController } from './machine-setup.controller';

describe('MachineSetupController', () => {
  it('leaves every press and code of a setup to the Mac', () => {
    const { press, giveCode } = MachineSetupController.prototype;
    for (const route of [press, giveCode]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, route)).toEqual([
        DesktopOnlyGuard,
      ]);
    }
  });
});
