import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { BadRequestException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as environments from '../../../environments';
import { threadInboxDb } from '../../agents/__tests__/thread-inbox-db';
import type { SyncedPart } from '../../machines/adapters/synced-part';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { putServer } from '../../mcp-registry/__tests__/mcp-registry-fixtures';
import { Memory } from '../../memory/entity/memory.entity';
import { Run } from '../../runs/entity/run.entity';
import {
  agentOf,
  chatThere,
  type Geniro,
  geniro,
  MACHINE,
  PROJECT,
} from '../__tests__/mac-and-server';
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
let threads: Awaited<ReturnType<typeof threadInboxDb>>;
let failing: boolean;

beforeEach(async () => {
  env.windowless = true;
  failing = false;
  threads = await threadInboxDb();
  const acts = new MachineActs(new MachineRuns());
  acts.answers('permissionEnded', async (runId, asked) => {
    if (failing) {
      throw new Error('the disk is full');
    }
    return threads.service.endPermission(runId, { ...asked, ended: 'user' });
  });
  mac = await geniro();
  server = await geniro();
  intake = new SyncIntake(
    [server.memoryPart, server.mcpPart] as SyncedPart<unknown, unknown>[],
    server.stores,
    threads.service,
    acts,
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
  await threads.orm.close(true);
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

  describe('whose user allowed chats here ahead of time', () => {
    const [one, two] = [randomUUID(), randomUUID()];
    const allowing = async () =>
      (await threads.service.heldPermissions(() => true)).map(
        ({ runId }) => runId,
      );

    beforeEach(async () => {
      await share(one, 'key-of-one');
      await share(two, 'key-of-two');
      for (const [runId, from, home] of [
        ['started-by-one', one, one],
        ['own-of-the-server', one, null],
        ['started-by-two', two, two],
      ] as const) {
        await threads.seedRun(runId, {
          home:
            home === null
              ? null
              : JSON.stringify({ geniroId: home, projectId: null }),
        });
        await threads.service.accept({
          from: {
            target: 'chat',
            runId: 'manager',
            memberId: 'agent',
            conversationId: null,
            caller: 'agent',
          },
          fromMember: null,
          toRunId: runId,
          text: 'Go on',
          permission: {
            from,
            words: 'Merge it yourselves',
            handle: 't1',
            givenAt: new Date().toISOString(),
            until: new Date(Date.now() + 60_000).toISOString(),
          },
        });
      }
    });

    it('ends all of that, and nothing another Mac allowed', async () => {
      await intake.erase('key-of-one');
      await expect(allowing()).resolves.toEqual(['started-by-two']);
    });

    it('is not called removed while that could not be ended, and may be removed again', async () => {
      failing = true;
      await expect(intake.erase('key-of-one')).rejects.toThrow('disk is full');
      await expect(allowing()).resolves.toHaveLength(3);

      failing = false;
      await intake.erase('key-of-one');
      await expect(allowing()).resolves.toEqual(['started-by-two']);
    });
  });

  it('takes nothing more from a Mac that was taken out while it was giving', async () => {
    const home = randomUUID();
    const there = await intake.read(home, mac.mcpPart.id, 'key');
    const { gives } = await mac.mcpPart.answer(
      mac.mcpPart.thereSchema.parse(there),
      MACHINE,
    );
    const gone = intake.erase('key');
    await expect(intake.take(home, mac.mcpPart.id, gives[0])).rejects.toThrow(
      'was taken out here',
    );
    await gone;
    expect(await macsThere([home])).toEqual([]);
    expect(server.stores.known()).toEqual([]);

    await share(home, 'key-after-coming-back');
    expect(await macsThere([home])).toEqual([home]);
  });

  it('lets no Mac in by a look that waited while it was taken out', async () => {
    const home = randomUUID();
    await share(home, 'key');
    const gone = intake.erase('key');
    await expect(intake.read(home, mac.memoryPart.id, 'key')).rejects.toThrow(
      'was taken out here',
    );
    await gone;
    expect(server.stores.known()).toEqual([]);
  });

  it('lets nobody in by a first look asked before the last Mac was taken out', async () => {
    const waiting = expect(
      intake.read(randomUUID(), mac.memoryPart.id, 'key'),
    ).rejects.toThrow('was taken out here');
    await intake.erase(null);
    await waiting;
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

  it('keeps what chats there wrote and the Mac has not got, until that Mac is let in again', async () => {
    const home = randomUUID();
    await share(home, 'key');
    const chat = await chatThere(server, home);
    const note = {
      type: 'project' as const,
      scope: 'project' as const,
      title: 'Port 5433 is taken',
      body: 'Use 5434.',
    };
    await server.memory.ofRun(chat).save(agentOf(chat), note, {
      projectId: PROJECT,
      teamSlug: null,
    });

    await expect(intake.erase('key')).resolves.toEqual({
      unreturned: ['1 note'],
      left: [],
    });
    expect(await macsThere([home])).toEqual([]);
    expect(() =>
      server.memory
        .ofRun(chat)
        .save(
          agentOf(chat),
          { ...note, title: 'Written after' },
          { projectId: PROJECT, teamSlug: null },
        ),
    ).toThrow('are not here');

    // Taking it out once more, or another Mac, loses nothing either.
    await expect(intake.erase('another-key')).resolves.toMatchObject({
      unreturned: [],
    });
    await expect(intake.erase(null)).resolves.toMatchObject({
      unreturned: ['1 note'],
    });

    await share(home, 'key-after-coming-back');
    expect(
      (
        await mac.memoryPart.answer(
          mac.memoryPart.thereSchema.parse(
            JSON.parse(JSON.stringify(await intake.read(home, 'memory'))),
          ),
          MACHINE,
        )
      ).stayed,
    ).toEqual([]);
    expect(
      (await mac.em.fork().find(Memory, {})).map(({ title }) => title),
    ).toContain('Port 5433 is taken');
    await expect(intake.erase('key-after-coming-back')).resolves.toEqual({
      unreturned: [],
      left: [],
    });
    expect(server.stores.known()).toEqual([]);
  });

  /** A chat of that Mac there, whose agent says what it makes of the one note. */
  async function rating(home: string) {
    const { memories } = await mac.memory.list({});
    const { id, handle } = memories[0]!;
    const chat = await chatThere(server, home);
    await server.em
      .fork()
      .nativeUpdate(Run, { id: chat }, { memoryIndex: `- ${handle} [global]` });
    const rate = (verdict: 'helped' | 'not_useful') =>
      expect(
        server.memory
          .ofRun(chat)
          .feedback(agentOf(chat), 'agent', handle, verdict, 'CI is gone', {
            projectId: PROJECT,
            teamSlug: null,
          }),
      ).resolves.toMatchObject({ kind: 'marked' });
    return { id, rate };
  }

  it('keeps what an agent there said anew of a note while its Mac took what it said before', async () => {
    const home = randomUUID();
    await share(home, 'key');
    const { id, rate } = await rating(home);
    await rate('helped');
    const told = mac.memoryPart.thereSchema.parse(
      await intake.read(home, 'memory', 'key'),
    );
    await sleep(2);
    await rate('not_useful');
    const { gives } = await mac.memoryPart.answer(told, MACHINE);
    for (const given of gives) {
      await intake.take(home, 'memory', given);
    }

    await expect(intake.erase('key')).resolves.toMatchObject({
      unreturned: ['1 note rating'],
    });
    await share(home, 'key-after-coming-back');
    expect((await mac.memory.list({})).tracks).toMatchObject([
      { memoryId: id, helped: 0, notUseful: 1 },
    ]);
  });

  it('keeps what an agent there said of a note until its Mac has it, when nothing else changed', async () => {
    const home = randomUUID();
    await share(home, 'key');
    const { id, rate } = await rating(home);
    await rate('not_useful');

    await expect(intake.erase('key')).resolves.toEqual({
      unreturned: ['1 note rating'],
      left: [],
    });

    await share(home, 'key-after-coming-back');
    const { tracks } = await mac.memory.list({});
    expect(tracks).toMatchObject([{ memoryId: id, notUseful: 1 }]);
    await expect(intake.erase('key-after-coming-back')).resolves.toEqual({
      unreturned: [],
      left: [],
    });
    expect(server.stores.known()).toEqual([]);
  });

  it('says which part of what it was given it does not know', () => {
    expect(() => intake.take(randomUUID(), 'memory', { rows: 1 })).toThrow(
      BadRequestException,
    );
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
