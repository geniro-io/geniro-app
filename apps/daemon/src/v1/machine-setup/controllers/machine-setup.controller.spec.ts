import { describe, expect, it, vi } from 'vitest';

import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import type { MachineSetup } from '../services/machine-setup.service';
import { MachineSetupController } from './machine-setup.controller';

describe('MachineSetupController', () => {
  const press = vi.fn();
  const controller = new MachineSetupController({
    press,
  } as unknown as MachineSetup);
  const phone = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };

  it('signs in for a paired device through that device, and has nothing opened on the Mac for it', () => {
    const signIn = { row: 'claude', kind: 'sign-in' as const };
    controller.press('one', signIn, phone);
    expect(press).toHaveBeenLastCalledWith('one', signIn, 'device');
    controller.press('one', signIn, {});
    expect(press).toHaveBeenLastCalledWith('one', signIn, 'mac');

    press.mockClear();
    for (const kind of ['grant', 'leave'] as const) {
      expect(() =>
        controller.press('one', { row: 'claude', kind }, phone),
      ).toThrow('from a paired device');
    }
    expect(press).not.toHaveBeenCalled();
  });
});
