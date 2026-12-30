import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as environments from '../../../environments';
import type { SyncedPart } from '../../machines/adapters/synced-part';
import { putServer } from '../../mcp-registry/__tests__/mcp-registry-fixtures';
import { type Geniro, geniro, MACHINE } from '../__tests__/mac-and-server';
import { SyncIntake } from './sync-intake.service';

const env = vi.hoisted(() => ({ windowless: true }));
vi.mock('../../../environments', async (importOriginal) => {
  const { environment } = await importOriginal<typeof environments>();
  return {
    environment: new Proxy(environment, {
      get: (own, name) =>
        name === 'windowless'
          ? env.windowless
          : (Reflect.get(own, name) as unknown),
    }),
  };
});

let mac: Geniro;
let server: Geniro;
let intake: SyncIntake;

beforeEach(async () => {
  env.windowless = true;
  mac = await geniro();
  server = await geniro();
  intake = new SyncIntake(
    [server.memoryPart, server.mcpPart] as SyncedPart<unknown, unknown>[],
    server.stores,
  );
  await mac.memory.save(
    { kind: 'user' },
    {
      type: 'project',
      scope: 'global',
      title: 'Tag after CI',
      body: 'Always.',
    },
    { projectId: null, teamSlug: null },
  );
  await putServer(mac.mcp.store, null, 'linear', {
    kind: 'remote',
    url: 'https://mcp.linear.app/mcp',
  });
});
afterEach(async () => {
  await mac.close();
  await server.close();
});

/** What a Mac gives through its requests, let in by `access`. */
async function share(home: string, access: string): Promise<void> {
  for (const part of [mac.memoryPart, mac.mcpPart] as SyncedPart<
    unknown,
    unknown
  >[]) {
    const there = await intake.read(home, part.id, access);
    const { gives } = await part.answer(part.thereSchema.parse(there), MACHINE);
    for (const given of gives) {
      await intake.take(home, part.id, given);
    }
  }
}

/** The Macs whose servers of MCP stand there. */
const macsThere = async (homes: string[]) => {
  const standing = await Promise.all(
    homes.map((home) =>
      server.mcp.travel.standing(home, { project: null, name: 'linear' }),
    ),
  );
  return homes.filter((_, at) => standing[at] !== null);
};

describe('what Macs share with a machine', () => {
  it('goes with the access of its Mac, and with the last one whole', async () => {
    const [one, two, three] = [randomUUID(), randomUUID(), randomUUID()];
    await share(one, 'key-of-one');
    await share(two, 'key-of-two');
    await share(three, 'key-of-three');
    expect(await macsThere([one, two, three])).toEqual([one, two, three]);

    await intake.erase('key-of-one');
    expect(await macsThere([one, two, three])).toEqual([two, three]);
    expect(server.stores.known().toSorted()).toEqual([two, three].toSorted());

    await intake.erase('key-nobody-has');
    expect(server.stores.known()).toHaveLength(2);

    await intake.erase(null);
    expect(await macsThere([one, two, three])).toEqual([]);
    expect(server.stores.known()).toEqual([]);
  });

  it('goes by the access its Mac came by last', async () => {
    const home = randomUUID();
    await share(home, 'first-key');
    await share(home, 'key-after-a-new-line');
    await intake.erase('first-key');
    expect(await macsThere([home])).toEqual([home]);
    await intake.erase('key-after-a-new-line');
    expect(await macsThere([home])).toEqual([]);
  });

  it('is taken in by a machine alone, never by a Mac', async () => {
    env.windowless = false;
    expect(() => intake.read(randomUUID(), 'memory')).toThrow(
      'Only a Geniro without a window',
    );
    await expect(intake.erase(null)).rejects.toThrow(
      'Only a Geniro without a window',
    );
  });
});
