import { randomUUID } from 'node:crypto';

import { ConflictException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import { MACHINE_EXCHANGE_FORMAT } from '../../machines/machines.types';
import type { MachineStart } from '../machine-chats.types';
import { MachineExchangeService } from './machine-exchange.service';

const RUN = randomUUID();

/** A server whose team start refuses, with the chat already kept or not. */
function refusedStart(kept: boolean): Promise<unknown> {
  const none = {} as never;
  const exchange = new MachineExchangeService(
    { runRow: () => Promise.resolve(kept ? { id: RUN } : undefined) } as never,
    none,
    none,
    none,
    {
      startGivenTeam: () =>
        Promise.reject(new ConflictException('RUN_STOPPING')),
    } as never,
    none,
    none,
    { add: () => undefined } as never,
    { open: () => Promise.resolve() } as never,
    none,
    none,
  );
  return exchange.start({
    format: MACHINE_EXCHANGE_FORMAT,
    home: { geniroId: randomUUID(), projectId: null },
    projectInstructions: null,
    team: { runId: RUN, team: { members: [] } },
  } as unknown as MachineStart);
}

describe('a chat another Geniro starts here', () => {
  it('is never refused to it once it was made, or it would drop a chat that exists', async () => {
    await expect(refusedStart(true)).rejects.toMatchObject({
      statusCode: 500,
    });
  });

  it('is refused as it is where nothing was made', async () => {
    await expect(refusedStart(false)).rejects.toMatchObject({
      statusCode: 409,
      errorCode: 'RUN_STOPPING',
    });
  });
});
