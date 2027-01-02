import { ConflictException, NotFoundException } from '@packages/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { HomeAskOf } from '../machines.types';
import {
  CHAT_UNKNOWN,
  HOME_GRACE_MS,
  HomeAsks,
  type HomeSend,
  MAC_AWAY,
} from './home-asks.service';
import { RunHomes } from './run-homes.registry';

const MAC = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ask: HomeAskOf<'threadMessage'> = {
  kind: 'threadMessage',
  toRunId: 'other',
  text: 'Hello',
  memberId: 'agent',
  conversationId: null,
  replyCreditUntil: null,
};
const woken = { outcome: 'woken', title: 'Parcels' };

function onServer(): HomeAsks {
  const homes = new RunHomes({} as never);
  homes.add('theirs', { geniroId: MAC, projectId: null });
  return new HomeAsks(homes);
}

/** The Mac as its connection carries it, with nothing passed that JSON would not. */
function macSaying(doer: () => Promise<unknown>): HomeSend {
  const mac = new HomeAsks(new RunHomes({} as never));
  mac.answers('threadMessage', doer as never);
  return async (asked) =>
    JSON.parse(
      JSON.stringify(await mac.answer(asked.runId, asked.ask)),
    ) as unknown;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('answers here what a chat of its own asks', async () => {
  const server = onServer();
  server.answers('threadMessage', async () => woken as never);
  await expect(server.ask('own', ask)).resolves.toEqual(woken);
});

it('waits for a Mac on its way, and keeps the reason of its refusal', async () => {
  const server = onServer();
  const asked = server.ask('theirs', ask);
  await vi.advanceTimersByTimeAsync(HOME_GRACE_MS - 1);
  server.arrived(
    MAC,
    'socket',
    macSaying(async () => woken),
  );
  await expect(asked).resolves.toEqual(woken);

  server.arrived(
    MAC,
    'socket',
    macSaying(() =>
      Promise.reject(new NotFoundException('THREAD_NOT_FOUND', 'No such one')),
    ),
  );
  await expect(server.ask('theirs', ask)).rejects.toMatchObject({
    errorCode: 'THREAD_NOT_FOUND',
    message: 'No such one',
  });
});

it('says a Mac is away, and never answers in its place', async () => {
  const server = onServer();
  const here = vi.fn();
  server.answers('threadMessage', here);
  server.arrived('7c9e6679-7425-40de-944b-e07fc1f90ae7', 'another', vi.fn());
  const refused = expect(server.ask('theirs', ask)).rejects.toMatchObject({
    errorCode: 'MAC_AWAY',
    message: MAC_AWAY,
  });
  await vi.advanceTimersByTimeAsync(HOME_GRACE_MS);
  await refused;
  expect(here).not.toHaveBeenCalled();
});

it('asks the Mac that started the chat, though another set up from its copy came later', async () => {
  const server = onServer();
  const stranger = vi.fn(async () => ({
    ok: false,
    code: CHAT_UNKNOWN,
    message: 'This Mac has no such chat on that server',
  }));
  server.arrived(
    MAC,
    'its-own',
    macSaying(async () => woken),
  );
  server.arrived(MAC, 'a-copy', stranger);
  await expect(server.ask('theirs', ask)).resolves.toEqual(woken);
  expect(stranger).toHaveBeenCalledOnce();

  server.left('its-own');
  await expect(server.ask('theirs', ask)).rejects.toMatchObject({
    errorCode: CHAT_UNKNOWN,
  });
});

it('gives up on a Mac that left before it answered, and says it may be done', async () => {
  const server = onServer();
  server.arrived(MAC, 'socket', () => new Promise<never>(() => {}));
  const lost = expect(server.ask('theirs', ask)).rejects.toThrow(
    ConflictException,
  );
  await vi.advanceTimersByTimeAsync(0);
  server.left('socket');
  await lost;
});
