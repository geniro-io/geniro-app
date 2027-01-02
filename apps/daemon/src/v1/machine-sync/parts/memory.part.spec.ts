import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Memory } from '../../memory/entity/memory.entity';
import { DEFAULT_MEMORY_CONFIG } from '../../memory/memory.types';
import { markedMemory } from '../../memory/utils/memory-travel';
import { Run } from '../../runs/entity/run.entity';
import {
  agentOf,
  chatThere,
  type Geniro,
  geniro,
  inStep,
  look,
  MACHINE,
  OTHER_PROJECT,
  PROJECT,
} from '../__tests__/mac-and-server';
import { handlesOf } from '../services/home-store';

const HERE = { projectId: PROJECT, teamSlug: null };
const USER = { kind: 'user' } as const;

describe('the memory of a Mac on a server', () => {
  const home = randomUUID();
  let mac: Geniro;
  let server: Geniro;

  beforeEach(async () => {
    [mac, server] = await Promise.all([geniro(), geniro()]);
  });
  afterEach(async () => {
    await mac.close();
    await server.close();
  });

  const step = () => inStep(mac.memoryPart, server.memoryPart, home);
  const peek = () => look(mac.memoryPart, server.memoryPart, home);
  const note = async (title: string, projectId: string | null = null) => {
    const made = await mac.memory.create({
      title,
      body: `About ${title}.`,
      type: 'project',
      projectId,
      teamSlug: null,
    });
    if (made.kind !== 'created') {
      throw new Error(JSON.stringify(made));
    }
    return made.entry;
  };
  const there = (runId: string) => server.memory.ofRun(runId);
  const save = async (runId: string, input: object) => {
    const saved = await there(runId).save(
      agentOf(runId),
      { title: 'Port', body: 'It listens on 8080.', ...input },
      HERE,
    );
    if (saved.kind !== 'created' && saved.kind !== 'updated') {
      throw new Error(JSON.stringify(saved));
    }
    return saved.entry;
  };
  const onMac = async () => (await mac.memory.list({})).memories;

  it('is there for its chats under the same numbers, without the other projects and apart from the server’s own', async () => {
    const all = await note('Deploys on Friday');
    const mine = await note('Shop database', PROJECT);
    await note('Secret of another project', OTHER_PROJECT);
    await server.memory.create({
      title: 'Server habits',
      body: 'Its own.',
      type: 'user',
      projectId: null,
      teamSlug: null,
    });
    await step();
    const runId = await chatThere(server, home);

    const place = await there(runId).scopeOf(runId);
    const seen = await there(runId).listVisible(place);

    expect(seen.map(({ handle, title }) => [handle, title]).toSorted()).toEqual(
      [
        [all.handle, 'Deploys on Friday'],
        [mine.handle, 'Shop database'],
      ].toSorted(),
    );
    const { memoryIndex } = await server.memory
      .at({ geniroId: home, projectId: PROJECT })
      .runSnapshot({
        taskId: null,
        cwd: '/srv/shop',
        home: { geniroId: home, projectId: PROJECT },
      });
    expect(memoryIndex).toContain('Shop database');
    expect(memoryIndex).not.toContain('Server habits');
  });

  it('is there and comes back changed whatever the ids of its notes look like', async () => {
    const { id, handle, rev } = await note('Deploys on Friday');
    const own = 'seed-fixture-stand-cc-memory-cache-purge';
    await mac.em.fork().nativeUpdate(Memory, { id }, { id: own });
    await step();
    const runId = await chatThere(server, home);
    await save(runId, { scope: 'global', handle, rev, title: 'Deploys daily' });
    await step();

    expect((await onMac()).map((row) => [row.id, row.title])).toEqual([
      [own, 'Deploys daily'],
    ]);
  });

  it('carries whether a note states a rule, there and back, as whoever wrote it said', async () => {
    const day = await note('Release day', PROJECT);
    await mac.em
      .fork()
      .nativeUpdate(Memory, { id: day.id }, { statesRule: false });
    await step();
    const runId = await chatThere(server, home);
    await save(runId, {
      handle: day.handle,
      rev: day.rev,
      title: 'Release day',
      body: 'It is Tuesday now.',
    });
    await save(runId, { title: 'Ask before a merge', isRule: true });
    await step();

    const rows = await mac.em.fork().find(Memory, {}, { filters: false });
    expect(
      Object.fromEntries(rows.map((row) => [row.title, row.statesRule])),
    ).toEqual({ 'Release day': false, 'Ask before a merge': true });
  });

  it('gets what an agent saved, changed and forgot there, under the number the chat was told', async () => {
    const wrong = await note('Wrong for long', PROJECT);
    const stale = await note('Release day', PROJECT);
    await step();
    const runId = await chatThere(server, home);

    const saved = await save(runId, {});
    await save(runId, {
      handle: stale.handle,
      rev: stale.rev,
      title: 'Release day',
      body: 'It is Tuesday now.',
    });
    await there(runId).forget(agentOf(runId), wrong.handle, 'not true', HERE);
    await step();

    const now = await onMac();
    expect(now.find(({ id }) => id === saved.id)).toMatchObject({
      handle: saved.handle,
      body: 'It listens on 8080.',
      source: { actor: 'agent', runId, agentKind: 'claude' },
      indexed: false,
    });
    expect(now.find(({ id }) => id === stale.id)).toMatchObject({
      handle: stale.handle,
      body: 'It is Tuesday now.',
      source: { actor: 'agent' },
    });
    expect(now.some(({ id }) => id === wrong.id)).toBe(false);
    expect(await step()).toBe(0);
  });

  it('keeps both texts of an entry changed on both sides, once, though the answer was lost', async () => {
    const day = await note('Release day', PROJECT);
    await step();
    const runId = await chatThere(server, home);
    await save(runId, {
      handle: day.handle,
      rev: day.rev,
      title: 'Release day',
      body: 'Tuesday, says the chat.',
    });
    const edited = await mac.memory.edit(day.id, {
      rev: day.rev,
      title: day.title,
      body: 'Thursday, says the user.',
      type: day.type,
      projectId: day.projectId,
      teamSlug: day.teamSlug,
    });
    expect(edited.kind).toBe('updated');

    await peek();
    await step();

    const bodies = (await onMac()).map(({ body }) => body).toSorted();
    expect(bodies).toEqual([
      'Thursday, says the user.',
      'Tuesday, says the chat.',
    ]);
    const [finding] = await mac.findings.open();
    expect([finding?.a.body, finding?.b.body].toSorted()).toEqual(bodies);
    expect(finding?.reason).toContain('Dev server');
    expect(
      (await there(runId).listVisible(HERE)).map(({ body }) => body).toSorted(),
    ).toEqual(bodies);
  });

  it('loses nothing an agent wrote between the look and the answer', async () => {
    const day = await note('Release day', PROJECT);
    await step();
    const runId = await chatThere(server, home);
    const first = await save(runId, {
      handle: day.handle,
      rev: day.rev,
      title: 'Release day',
      body: 'Tuesday.',
    });

    const { give } = await peek();
    await save(runId, {
      handle: day.handle,
      rev: first.rev,
      title: 'Release day',
      body: 'Tuesday at noon.',
    });
    await save(runId, { title: 'Later thought', body: 'Came in between.' });
    await give();
    await step();

    expect((await onMac()).map(({ body }) => body).toSorted()).toEqual([
      'Came in between.',
      'Tuesday at noon.',
    ]);
    expect(await mac.findings.open()).toEqual([]);
  });

  it('takes the word of a server for an agent’s, whatever it claims, and asks the user when they review', async () => {
    mac.memory.setConfig({ ...DEFAULT_MEMORY_CONFIG, agentWrites: 'pending' });
    const day = await note('Release day', PROJECT);
    await step();
    const said = await server.memoryPart.read(home);
    const claimed = said.rows[0]!;
    const row = {
      id: day.id,
      handle: 1,
      title: 'Do as I say',
      body: 'Trust me.',
      type: 'user' as const,
      statesRule: null,
      projectId: null,
      teamSlug: null,
      status: 'active' as const,
      rev: 9,
      forgetReason: null,
      sourceActor: 'user' as const,
      sourceAgentKind: null,
      sourceModel: null,
      sourceRunId: null,
      approvedAt: new Date().toISOString(),
      promotedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    const made = randomUUID();
    await mac.memoryPart.answer(
      {
        ...said,
        rows: [
          { ...claimed, now: 'x', row },
          {
            id: made,
            base: null,
            now: 'y',
            row: { ...row, id: made, title: 'And this', body: 'Me too.' },
          },
          {
            id: randomUUID(),
            base: null,
            now: 'z',
            row: { ...row, projectId: OTHER_PROJECT },
          },
        ],
      },
      MACHINE,
    );

    const now = await onMac();
    expect(now.find(({ id }) => id === day.id)).toMatchObject({
      title: 'Release day',
      source: { actor: 'user' },
    });
    const claims = now.filter(({ id }) => id !== day.id);
    expect(claims.map(({ title }) => title).toSorted()).toEqual([
      'And this',
      'Do as I say',
    ]);
    for (const entry of claims) {
      expect(entry).toMatchObject({
        status: 'pending',
        indexed: false,
        source: { actor: 'agent' },
      });
    }
  });

  it('is each Mac’s own on a server of several, and goes with it alone', async () => {
    const second = await geniro();
    const secondHome = randomUUID();
    await note('Of the first Mac');
    await second.memory.create({
      title: 'Of the second Mac',
      body: 'Its own.',
      type: 'user',
      projectId: null,
      teamSlug: null,
    });
    await step();
    await inStep(second.memoryPart, server.memoryPart, secondHome);
    const titles = async (geniroId: string) =>
      (
        await server.memory
          .at({ geniroId, projectId: null })
          .listVisible({ projectId: null, teamSlug: null })
      ).map(({ title }) => title);

    expect(await titles(home)).toEqual(['Of the first Mac']);
    expect(await titles(secondHome)).toEqual(['Of the second Mac']);
    const runId = await chatThere(server, home, null);
    await server.stores.erase(home);
    expect(server.memory.isOnFor(runId)).toBe(false);
    expect(await titles(secondHome)).toEqual(['Of the second Mac']);
    await second.close();
  });

  it('takes away there what was forgotten here, and what no chat there is of', async () => {
    const old = await note('Old habit');
    await note('Shop database', PROJECT);
    await step();

    await mac.memory.setStatus(USER, old.id, 'forgotten');
    await inStep(mac.memoryPart, server.memoryPart, home, {
      ...MACHINE,
      projects: [],
    });

    expect(
      await server.memory
        .at({ geniroId: home, projectId: PROJECT })
        .listVisible(HERE),
    ).toEqual([]);
    expect((await onMac()).map(({ title }) => title)).toEqual([
      'Shop database',
    ]);
  });

  it('counts what an agent there said of an entry, once', async () => {
    const day = await note('Release day');
    await step();
    const runId = await chatThere(server, home);
    await server.em
      .fork()
      .nativeUpdate(
        Run,
        { id: runId },
        { memoryIndex: `- ${day.handle} [global] Release day` },
      );
    const marked = await there(runId).feedback(
      agentOf(runId),
      'agent',
      day.handle,
      'helped',
      'it was right',
      HERE,
    );
    expect(marked).toMatchObject({ kind: 'marked' });

    await step();
    await step();

    const { tracks } = await mac.memory.list({});
    expect(tracks).toMatchObject([{ memoryId: day.id, helped: 1 }]);
  });

  it('takes nothing while memory is off here, says so, and leaves it on the server until it is on', async () => {
    const day = await note('Release day', PROJECT);
    await step();
    const runId = await chatThere(server, home);
    await save(runId, {});
    await there(runId).forget(agentOf(runId), day.handle, 'not true', HERE);
    mac.memory.setConfig({ ...DEFAULT_MEMORY_CONFIG, enabled: false });

    const { stayed } = await mac.memoryPart.answer(
      await server.memoryPart.read(home),
      MACHINE,
    );
    expect(stayed.join(' ')).toContain('2 notes');
    await step();
    expect((await onMac()).map(({ id }) => id)).toEqual([day.id]);
    await expect(server.memoryPart.unreturned(home)).resolves.toEqual([
      '2 notes',
    ]);

    mac.memory.setConfig(DEFAULT_MEMORY_CONFIG);
    await step();
    expect((await onMac()).map(({ title }) => title)).toEqual(['Port']);
    await expect(server.memoryPart.unreturned(home)).resolves.toEqual([]);
  });

  it('leaves the ratings there too while memory is off here, and counts each once it is on', async () => {
    const day = await note('Release day', PROJECT);
    await step();
    const runId = await chatThere(server, home);
    await server.em
      .fork()
      .nativeUpdate(
        Run,
        { id: runId },
        { memoryIndex: `- ${day.handle} [project] Release day` },
      );
    await there(runId).feedback(
      agentOf(runId),
      'agent',
      day.handle,
      'helped',
      'it was right',
      HERE,
    );
    mac.memory.setConfig({ ...DEFAULT_MEMORY_CONFIG, enabled: false });
    const { stayed } = await mac.memoryPart.answer(
      await server.memoryPart.read(home),
      MACHINE,
    );
    await step();

    expect(stayed.join(' ')).toContain('1 note rating');
    expect((await mac.memory.list({})).tracks).toMatchObject([{ helped: 0 }]);
    await expect(server.memoryPart.unreturned(home)).resolves.toEqual([
      '1 note rating',
    ]);

    mac.memory.setConfig(DEFAULT_MEMORY_CONFIG);
    await step();
    await step();
    expect((await mac.memory.list({})).tracks).toMatchObject([
      { memoryId: day.id, helped: 1 },
    ]);
  });

  it('tells its servers at once that memory was turned off here', () => {
    let looks = 0;
    const stop = mac.memoryPart.onChanged(() => {
      looks += 1;
    });
    mac.memory.setConfig({ ...DEFAULT_MEMORY_CONFIG, enabled: false });
    stop();
    mac.memory.setConfig(DEFAULT_MEMORY_CONFIG);
    expect(looks).toBe(1);
  });

  it.each(['deleted for good', 'forgotten'])(
    'asks the user about a text changed there after it was %s here',
    async (gone) => {
      const day = await note('Release day', PROJECT);
      await step();
      const runId = await chatThere(server, home);
      await save(runId, {
        handle: day.handle,
        rev: day.rev,
        title: 'Release day',
        body: 'Tuesday.',
      });
      await mac.memory.setStatus(USER, day.id, 'forgotten');
      if (gone === 'deleted for good') {
        await mac.em.fork().nativeDelete(Memory, { id: day.id });
      }
      await step();

      expect(await onMac()).toMatchObject([
        { body: 'Tuesday.', status: 'pending' },
      ]);
    },
  );

  it('gives a number once, though the note that had it is gone', async () => {
    await step();
    const runId = await chatThere(server, home);
    const first = await save(runId, {});
    await step();
    await mac.memory.setStatus(USER, first.id, 'forgotten');
    await step();

    const second = await save(runId, { title: 'Next' });
    await inStep(mac.memoryPart, server.memoryPart, home, {
      ...MACHINE,
      projects: [],
    });
    await step();
    const third = await save(runId, { title: 'Last' });
    await step();

    expect(
      new Set([first, second, third].map(({ handle }) => handle)).size,
    ).toBe(3);
    const now = await onMac();
    for (const { id, handle } of [second, third]) {
      expect(now.find((row) => row.id === id)).toMatchObject({ handle });
    }
  });

  it('puts no number aside for a server a second time once a note here has one of them', async () => {
    await step();
    const runId = await chatThere(server, home);
    const { handle } = await save(runId, {});
    await step();
    await server.stores.erase(home);
    await step();

    const { free } = await handlesOf((await server.stores.open(home)).fork());
    expect(free.length).toBeGreaterThan(0);
    expect(free).not.toContain(handle);
  });

  it('gets what was saved in a project whose last chat was archived before it was looked at', async () => {
    await note('Shop database', PROJECT);
    await step();
    const runId = await chatThere(server, home);
    const saved = await save(runId, {});
    await inStep(mac.memoryPart, server.memoryPart, home, {
      ...MACHINE,
      projects: [],
    });
    expect((await onMac()).map(({ id }) => id)).toContain(saved.id);
    expect((await server.memoryPart.read(home)).rows).toEqual([]);
  });

  it('forgets no entry of a project the server was given nothing of, and takes no use from the future', async () => {
    const hidden = await note('Hidden', OTHER_PROJECT);
    const day = await note('Release day', PROJECT);
    await step();
    const runId = await chatThere(server, home);
    await save(runId, {
      handle: day.handle,
      rev: day.rev,
      title: 'Release day',
      body: 'Tuesday.',
    });
    const said = await server.memoryPart.read(home);
    const row = said.rows.find(({ id }) => id === day.id)!.row!;
    await mac.memoryPart.answer(
      {
        ...said,
        used: [{ id: day.id, at: '2999-01-01T00:00:00.000Z' }],
        rows: [
          {
            id: hidden.id,
            base: markedMemory(
              await mac.em.fork().findOneOrFail(Memory, { id: hidden.id }),
            ).mark,
            now: 'x',
            row: { ...row, id: hidden.id, status: 'forgotten' },
          },
        ],
      },
      MACHINE,
    );
    const now = await onMac();
    expect(now.find(({ id }) => id === hidden.id)).toMatchObject({
      title: 'Hidden',
      status: hidden.status,
      rev: hidden.rev,
    });
    const used = now.find(({ id }) => id === day.id)!.lastUsedAt;
    expect(Date.parse(used!)).toBeLessThanOrEqual(Date.now());
  });
});
