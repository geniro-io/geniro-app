import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { MonitorStopNote } from '../../runs/entity/monitor-stop-note.entity';
import type { HostWake, MonitorOwner } from '../chat.types';
import { MonitorStopNoteDao } from '../dao/monitor-stop-note.dao';
import type { RunDao } from '../dao/run.dao';
import type { MonitorMessage } from '../utils/monitor-text';
import { nodeSessionKey } from '../utils/session-keys';
import type { AgentSessionRegistry } from './agent-session.registry';
import { HostWakeBus } from './host-wake.bus';
import type { MonitorRowWriter } from './monitor-row.writer';
import { MonitorStopNotes } from './monitor-stop-notes.service';

const chat: MonitorOwner = {
  runId: 'run-1',
  memberId: 'agent',
  caller: 'agent',
  conversationId: null,
  callId: null,
  target: 'chat',
};

const lead: MonitorOwner = {
  ...chat,
  runId: 'run-2',
  memberId: 'manager',
  caller: 'manager',
  target: 'team',
};

const stopped = (id: string, lines: string[] = []): MonitorMessage => ({
  id,
  description: `CI ${id}`,
  batch: { lines, omitted: 0 },
  end: { kind: 'stopped', by: 'user' },
});

describe('MonitorStopNotes (in-memory sqlite)', () => {
  let orm: MikroORM;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [MonitorStopNote],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
  });

  /** One launch of the daemon over the same database. */
  async function launch(teamId: string | null = null) {
    const write = vi.fn<MonitorRowWriter['write']>(async () => true);
    const bus = new HostWakeBus();
    const wakes: HostWake[] = [];
    bus.subscribe((wake) => wakes.push(wake));
    const notes = new MonitorStopNotes(
      orm.em.fork(),
      new MonitorStopNoteDao(orm.em.fork()),
      { getById: async () => ({ teamId }) } as unknown as RunDao,
      { write } as unknown as MonitorRowWriter,
      { carryNotesOf: () => undefined } as unknown as AgentSessionRegistry,
      bus,
    );
    await notes.restore();
    return { notes, write, wakes };
  }

  const saved = () => orm.em.fork().count(MonitorStopNote, {});

  it('keeps the stop and its unread output over a restart, until a turn carries it', async () => {
    const first = await launch();
    await first.notes.record(chat, stopped('m1', ['3 checks failed']));
    expect(first.write).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run-1', memberId: null }),
      expect.objectContaining({
        event: 'end',
        end: { kind: 'stopped', by: 'user' },
        lines: ['3 checks failed'],
      }),
    );

    const second = await launch();
    expect(second.notes.count('run-1')).toBe(1);
    const [prompt] = second.notes.promptsFor('run-1');
    expect(prompt).toContain('The user stopped your monitor m1');
    expect(prompt).toContain('Do not start it again unless the user asks');
    expect(prompt).toContain('3 checks failed');

    second.notes.carried('run-1');
    expect(second.notes.promptsFor('run-1')).toEqual([]);
    await vi.waitFor(async () => expect(await saved()).toBe(0));
    expect((await launch()).notes.count('run-1')).toBe(0);
  });

  it("owes a team lead's stop to the lead's own conversation, not to the run's first turn", async () => {
    const { notes } = await launch('dev-team');
    await notes.record(lead, stopped('m1'));
    expect(notes.promptsFor('run-2')).toEqual([]);
    expect(notes.promptsFor(nodeSessionKey('run-2', 'manager'))).toHaveLength(
      1,
    );
    expect(notes.list('run-2')).toEqual([
      { id: 'm1', memberId: 'manager', telling: false },
    ]);
  });

  it('is on disk by the time the stop is recorded, so a kill right after loses nothing', async () => {
    const { notes } = await launch();
    await notes.record(chat, stopped('m1'));
    expect(await saved()).toBe(1);
  });

  it('opens one turn for every stop the conversation is owed, dropped once another turn carried them', async () => {
    const { notes, wakes } = await launch();
    await notes.record(chat, stopped('m1'));
    await notes.record(chat, stopped('m2'));

    expect(await notes.tell('run-1', 'm2')).toBe(true);

    expect(notes.list('run-1').map(({ telling }) => telling)).toEqual([
      true,
      true,
    ]);
    expect(wakes).toHaveLength(1);
    expect(wakes[0]).toMatchObject({
      owner: { runId: 'run-1', target: 'chat', conversationId: null },
      note: null,
      reopens: true,
    });
    expect(wakes[0]!.withdrawn?.()).toBe(false);

    notes.carried('run-1');
    expect(wakes[0]!.withdrawn?.()).toBe(true);
    expect(await notes.tell('run-1', 'm2')).toBe(false);
    expect(wakes).toHaveLength(1);
  });

  it('offers to tell again when the turn could not be started', async () => {
    const { notes, wakes } = await launch();
    await notes.record(chat, stopped('m1'));
    await notes.tell('run-1', 'm1');
    wakes[0]!.onDropped?.();
    expect(notes.list('run-1')).toEqual([
      { id: 'm1', memberId: null, telling: false },
    ]);
  });

  it('reaches the lead of a chat that became a team since the stop', async () => {
    const { notes, wakes } = await launch('chat:run-1');
    await notes.record(chat, stopped('m1'));
    await notes.tell('run-1', 'm1');
    expect(wakes[0]!.owner).toMatchObject({
      target: 'team',
      memberId: 'agent',
      caller: 'agent',
    });
  });

  it('adds output a refused turn handed back to the stop, ahead of what came later, and never takes a live monitor’s', async () => {
    const { notes, write } = await launch();
    await notes.record(chat, stopped('m1', ['second']));
    const batch: MonitorMessage = {
      id: 'm1',
      description: 'CI m1',
      batch: { lines: ['first'], omitted: 0 },
    };

    expect(notes.takeBack('run-1', batch)).toBe(true);
    expect(notes.takeBack('run-1', { ...batch, id: 'm9' })).toBe(false);

    const prompt = notes.promptsFor('run-1')[0]!;
    expect(prompt.indexOf('first')).toBeGreaterThan(-1);
    expect(prompt.indexOf('first')).toBeLessThan(prompt.indexOf('second'));
    expect(write).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ event: 'batch', lines: ['first'] }),
    );

    // Told already: the late output is owed on its own rather than lost.
    notes.carried('run-1');
    expect(notes.takeBack('run-1', batch)).toBe(true);
    expect(notes.promptsFor('run-1')[0]).toContain('first');
  });

  it('goes with its run', async () => {
    const { notes } = await launch();
    await notes.record(chat, stopped('m1'));
    await notes.forgetRun('run-1', orm.em.fork());
    expect(notes.count('run-1')).toBe(0);
    expect(await saved()).toBe(0);
  });
});
