import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import type { MachineSetups } from '../machine-setup.types';
import type { MachineSetup } from '../services/machine-setup.service';
import { MachineSetupController } from './machine-setup.controller';

const CODE = {
  host: 'github.com',
  code: 'ABCD-1234',
  url: 'https://github.com/login/device',
  minutes: 15,
};
const PAGE = 'http://127.0.0.1:5000/start/0123456789abcdef';

function setupsWith(inChat: { id: string; runId: string } | null) {
  return {
    machines: [
      {
        machineId: 'm',
        rows: [
          { id: 'agents', page: null, signIn: null },
          {
            id: 'one',
            page: PAGE,
            signIn: { standing: 'code', code: CODE, inChat },
          },
        ],
      },
    ],
    vendors: [],
    unrevoked: [],
  } as unknown as MachineSetups;
}
const read = (setups: MachineSetups, headers: Record<string, string>): string =>
  JSON.stringify(
    new MachineSetupController({ read: () => setups } as MachineSetup).read(
      headers,
    ),
  );
const PAIRED = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };

describe('MachineSetupController', () => {
  it('leaves every press and code of a setup to the Mac', () => {
    const { press, giveCode } = MachineSetupController.prototype;
    for (const route of [press, giveCode]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, route)).toEqual([
        DesktopOnlyGuard,
      ]);
    }
  });

  it('tells a paired device that a sign-in waits, and not how to finish it', () => {
    const setups = setupsWith(null);
    const mac = read(setups, {});
    expect(mac).toContain(CODE.code);
    expect(mac).toContain(PAGE);

    const phone = read(setups, PAIRED);
    expect(phone).toContain('"standing":"code"');
    for (const secret of [CODE.code, CODE.url, PAGE]) {
      expect(phone).not.toContain(secret);
    }
  });

  it('leaves a paired device the page of a sign-in begun in a chat', () => {
    const begun = setupsWith({ id: 'a', runId: 'run' });
    expect(read(begun, PAIRED)).toBe(read(begun, {}));
  });
});
