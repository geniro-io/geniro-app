import { expect, it } from 'vitest';

import type { MachineSync } from '../../machine-sync/services/machine-sync.service';
import type { MachineLinks } from '../../machines/services/machine-links.service';
import type { MachineRuns } from '../../machines/services/machine-runs.registry';
import type { MachineCodeService } from '../services/machine-code.service';
import type { MachineSocketsService } from '../services/machine-sockets.service';
import { MachinesController } from './machines.controller';

it('answers a look only once what its chats were allowed is ended, the machine is in step and its chats are here', async () => {
  const waiting: Record<string, () => void> = {};
  const until = (what: string) => (machineId: string) =>
    new Promise<void>((resolve) => {
      waiting[`${what} of ${machineId}`] = resolve;
    });
  const controller = new MachinesController(
    { part: until('permissions') } as unknown as MachineLinks,
    {} as MachineRuns,
    {} as MachineCodeService,
    { again: until('settings') } as unknown as MachineSync,
    { catchUp: until('chats') } as unknown as MachineSocketsService,
  );
  let isAnswered = false;
  const looked = controller.look('dev').then(() => {
    isAnswered = true;
  });

  waiting['settings of dev']!();
  waiting['chats of dev']!();
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  expect(isAnswered).toBe(false);

  waiting['permissions of dev']!();
  await looked;
});
