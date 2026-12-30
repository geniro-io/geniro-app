import { randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { expect, it, vi } from 'vitest';

import type { OpenLink } from '../../machines/services/machine-links.service';
import { MachineOwnChats } from './machine-own-chats.service';

it('copies a chat once, however many looks at its machine wait for each other', async () => {
  const runId = randomUUID();
  const known = new Set<string>();
  const adopted: string[] = [];
  const own = new MachineOwnChats(
    {
      json: async () => {
        await nextTurn();
        return { runIds: [runId] };
      },
    } as never,
    { has: (id: string) => known.has(id) } as never,
    {
      whole: async () => {
        await nextTurn();
        return { run: { id: runId } };
      },
      adopt: () => {
        known.add(runId);
        adopted.push(runId);
        return Promise.resolve();
      },
    } as never,
  );
  const link = { id: randomUUID() } as OpenLink;

  await Promise.all([own.look(link), own.look(link), own.look(link)]);

  expect(adopted).toEqual([runId]);
});

it('brings a chat taken out of the archive there, though it was none of its own before', async () => {
  vi.useFakeTimers();
  try {
    const runId = randomUUID();
    let listed: string[] = [];
    const looks = vi.fn();
    const adopted: string[] = [];
    const own = new MachineOwnChats(
      {
        json: async () => {
          looks();
          return { runIds: listed };
        },
      } as never,
      { has: () => false } as never,
      {
        whole: async () => ({ run: { id: runId } }),
        adopt: async () => adopted.push(runId),
      } as never,
    );
    const link = { id: randomUUID() } as OpenLink;
    own.heardOf(link, runId);
    await vi.advanceTimersByTimeAsync(2_000);

    listed = [runId];
    own.heardOf(link, runId);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(looks).toHaveBeenCalledOnce();

    own.heardOf(link, runId, true);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(adopted).toEqual([runId]);
  } finally {
    vi.useRealTimers();
  }
});
