import { expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { askMachinePlaces } from './machine-links-push';

const HANDLE = { host: '127.0.0.1', port: 4100, token: 't' } as DaemonHandle;
const place = { location: 'machine:box', state: 'needs-update' };

it('reads what the daemon says of each machine, with its token', async () => {
  const fetchImpl = vi.fn<typeof fetch>(async () =>
    Response.json({ machines: [{ ...place, name: 'Box', agents: [] }] }),
  );

  expect(await askMachinePlaces(HANDLE, fetchImpl)).toEqual([place]);
  expect(fetchImpl).toHaveBeenCalledWith(
    'http://127.0.0.1:4100/v1/machines',
    expect.objectContaining({ headers: { authorization: 'Bearer t' } }),
  );
});

it('says nothing when the daemon does not answer or refuses', async () => {
  const gone = async (): Promise<Response> => {
    throw new Error('refused');
  };
  const refuses = async (): Promise<Response> =>
    new Response(null, { status: 500 });

  expect(await askMachinePlaces(HANDLE, gone)).toBeNull();
  expect(await askMachinePlaces(HANDLE, refuses)).toBeNull();
  expect(await askMachinePlaces(null, gone)).toBeNull();
});
