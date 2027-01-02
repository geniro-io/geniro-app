import { expect, it, onTestFinished, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import {
  askChatMachine,
  askMachinePlaces,
  MachineLinksPush,
} from './machine-links-push';

const HANDLE = { host: '127.0.0.1', port: 4100, token: 't' } as DaemonHandle;
const place = { location: 'machine:box', state: 'needs-update' };

it('tells the daemon with the word of main alone, and waits for it', async () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  let token: string | null = null;
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'));
  const push = new MachineLinksPush(() => token, vi.fn(), fetchImpl);

  expect(
    await push.push(HANDLE, {
      machines: [],
      gitIdentity: null,
      codeDoor: null,
    }),
  ).toBe(false);
  expect(fetchImpl).not.toHaveBeenCalled();
  token = 'main-tok';
  await vi.advanceTimersByTimeAsync(1_000);
  expect(fetchImpl).toHaveBeenCalledWith(
    'http://127.0.0.1:4100/v1/machines/links',
    expect.objectContaining({
      headers: expect.objectContaining({
        authorization: 'Bearer t',
        'x-geniro-main': 'main-tok',
      }) as unknown,
    }),
  );
});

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

it('takes no chat for this Mac’s own while the daemon does not say where it works', async () => {
  const says = (answer: Response) => vi.fn<typeof fetch>(async () => answer);
  const there = says(Response.json({ machineId: 'box' }));

  expect(await askChatMachine(HANDLE, 'r/1', there)).toBe('box');
  expect(there.mock.calls[0]?.[0]).toBe(
    'http://127.0.0.1:4100/v1/machines/chats/r%2F1',
  );
  expect(
    await askChatMachine(HANDLE, 'r', says(Response.json({ machineId: null }))),
  ).toBeNull();
  await expect(
    askChatMachine(HANDLE, 'r', says(new Response(null, { status: 500 }))),
  ).rejects.toThrow('500');
  await expect(askChatMachine(null, 'r', there)).rejects.toThrow('starting');
});
