import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import { Run } from '../../runs/entity/run.entity';
import { schedulesDb } from '../__tests__/schedules-db';
import { buildSchedules } from '../__tests__/schedules-harness';

/** A server as Electron main last pushed it: answering, or gone silent. */
const server = (state: 'ready' | 'no-answer') => ({
  id: 'dev',
  name: 'Dev',
  geniroId: 'dev-geniro',
  state,
  silentSince: null,
  port: 4000,
  session: 'a-session-of-twenty-characters',
});

/** A copy whose server last said a card is open in the chat. */
const copyWithCard = (gone: boolean) => ({
  location: 'machine:dev',
  remoteState: JSON.stringify({
    machine: { id: 'dev', name: 'Dev', geniroId: 'dev-geniro' },
    wire: { awaiting: 'approval' },
    heardAt: new Date().toISOString(),
    gone,
  }),
});

describe('ScheduleRunsService busy (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let h: ReturnType<typeof buildSchedules>;
  let scheduleId: string;

  beforeEach(async () => {
    db = await schedulesDb();
    h = buildSchedules(db);
    h.runs.onModuleInit();
    const project = await db.seedProject();
    scheduleId = (await db.seedSchedule(project.id)).id;
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  const lastRun = async (
    over: Parameters<typeof db.seedRun>[1] = {},
  ): Promise<void> => {
    await db.seedRun('r1', { scheduleId, ...over });
    await db.seedFire(scheduleId, { state: 'started', runId: 'r1' });
  };

  const update = async (
    fields: Partial<Parameters<typeof db.seedRun>[1]>,
  ): Promise<void> => {
    await db.em.fork().nativeUpdate(Run, { id: 'r1' }, fields!);
  };

  const announced = () => h.emitted.filter((event) => event.reason === 'busy');

  const turn = (): Promise<void> =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });

  it('is free for a schedule that has opened no chat', async () => {
    await expect(h.runs.busyOf(scheduleId)).resolves.toEqual({
      busy: null,
      busyRun: null,
    });
  });

  it('is starting while a claimed fire waits for its chat', async () => {
    await db.seedFire(scheduleId, { state: 'claimed' });

    await expect(h.runs.busyOf(scheduleId)).resolves.toEqual({
      busy: 'starting',
      busyRun: null,
    });
  });

  it.each([
    ['working', { status: 'running' as const }],
    ['waiting', { status: 'completed' as const, pendingQuestion: '{}' }],
    [null, { status: 'completed' as const }],
    [null, { status: 'running' as const, archivedAt: new Date() }],
  ])('reads %s off the last chat', async (busy, over) => {
    await lastRun(over);

    await expect(h.runs.busyOf(scheduleId)).resolves.toMatchObject({ busy });
  });

  it('waits on an approval, and works on work held past the turn', async () => {
    await lastRun({ status: 'completed' });
    h.approvalRuns.add('r1');
    await expect(h.runs.busyOf(scheduleId)).resolves.toMatchObject({
      busy: 'waiting',
    });

    h.approvalRuns.clear();
    h.live.hold('r1', 'monitor');
    await expect(h.runs.busyOf(scheduleId)).resolves.toMatchObject({
      busy: 'working',
    });
  });

  it.each([
    ['holds a Run now', 'ready', false, 'waiting'],
    ['holds nothing once the server is silent', 'no-answer', false, null],
    ['holds nothing once the chat is deleted there', 'ready', true, null],
  ] as const)(
    'a card open on another machine %s',
    async (_name, state, gone, busy) => {
      h.machineLinks.set({ machines: [server(state)] });
      await lastRun({ status: 'completed', ...copyWithCard(gone) });

      await expect(h.runs.busyOf(scheduleId)).resolves.toMatchObject({ busy });
    },
  );

  it('works while the server says a monitor of the chat still runs', async () => {
    h.machineLinks.set({ machines: [server('ready')] });
    const copy = copyWithCard(false);
    await lastRun({
      status: 'completed',
      location: copy.location,
      remoteState: copy.remoteState.replace(
        '{"awaiting":"approval"}',
        '{"monitorsOpen":1}',
      ),
    });

    await expect(h.runs.busyOf(scheduleId)).resolves.toMatchObject({
      busy: 'working',
    });
  });

  it('tells readers at once that a chat of a server now waits on an answer', async () => {
    h.machineLinks.set({ machines: [server('ready')] });
    h.machineRuns.add('r1', 'dev');
    const copy = copyWithCard(false);
    await lastRun({
      status: 'completed',
      location: copy.location,
      remoteState: copy.remoteState.replace('{"awaiting":"approval"}', '{}'),
    });
    await h.runs.busyOf(scheduleId);

    await update({ remoteState: copy.remoteState });
    h.bus.publishRunsChanged([{ id: 'r1' } as RunWire]);

    await vi.waitFor(() => expect(announced()).toHaveLength(1));
  });

  it('archives no chat still at work for the Mac that keeps its copy', async () => {
    await lastRun({ status: 'completed' });
    h.live.hold('r1', 'monitor');

    await expect(
      h.machineActs.perform('r1', { kind: 'archiveIdle' }),
    ).resolves.toEqual({ archived: false });
    expect(h.archive).not.toHaveBeenCalled();
  });

  it('reads each schedule’s last run off its newest fire, with why it did not run', async () => {
    const other = (await db.seedSchedule((await db.seedProject()).id)).id;
    await db.seedFire(scheduleId, {
      state: 'done',
      createdAt: new Date(Date.now() - 60_000),
    });
    await db.seedFire(scheduleId, {
      state: 'missed',
      reason: 'the Mac was asleep',
    });
    await db.seedFire(other, { state: 'failed', reason: 'no folder' });

    const listed = await h.schedules.list();

    expect(
      Object.fromEntries(listed.map((row) => [row.id, row.lastRun])),
    ).toMatchObject({
      [scheduleId]: { state: 'missed', reason: 'the Mac was asleep' },
      [other]: { state: 'failed', reason: 'no folder' },
    });
  });

  it('names the chat that holds the schedule after a later fire was skipped', async () => {
    await db.seedRun('r1', { scheduleId, status: 'running' });
    const fire = await db.seedFire(scheduleId, {
      state: 'started',
      runId: 'r1',
      dueAt: new Date(2030, 0, 15, 9),
      createdAt: new Date(Date.now() - 60_000),
    });
    await expect(h.fires.runNow(scheduleId)).rejects.toMatchObject({
      errorCode: 'SCHEDULE_RUN_ACTIVE',
    });

    const [listed] = await h.schedules.list();

    expect(listed!.lastRun).toMatchObject({ state: 'skipped', runId: null });
    expect(listed!.busyRun).toEqual({
      runId: 'r1',
      at: fire.dueAt.toISOString(),
    });
  });

  it('refuses Run now for exactly the chats it reads as busy', async () => {
    await lastRun({ status: 'completed' });
    h.live.hold('r1', 'monitor');
    await expect(h.fires.runNow(scheduleId)).rejects.toMatchObject({
      errorCode: 'SCHEDULE_RUN_ACTIVE',
    });

    h.live.release('r1');
    await expect(h.fires.runNow(scheduleId)).resolves.toMatchObject({
      state: 'claimed',
    });
  });

  it('tells readers once when work held past the turn lets go', async () => {
    await lastRun({ status: 'completed' });
    h.live.hold('r1', 'monitor');
    await h.schedules.list();

    h.live.release('r1');
    h.live.release('r1');

    await vi.waitFor(() =>
      expect(announced()).toEqual([{ scheduleId, reason: 'busy' }]),
    );
  });

  it('tells readers when a finished chat takes up a turn again', async () => {
    await lastRun({ status: 'completed' });
    await expect(h.runs.busyOf(scheduleId)).resolves.toEqual({
      busy: null,
      busyRun: null,
    });

    await update({ status: 'running' });
    h.live.announce('r1');

    await vi.waitFor(() => expect(announced()).toHaveLength(1));
  });

  it('says nothing when an event leaves the answer as it was', async () => {
    await lastRun({ status: 'running' });
    await h.runs.busyOf(scheduleId);

    h.live.announce('r1');
    await turn();
    await turn();

    expect(announced()).toEqual([]);
  });

  it('tells readers when the chat is archived or deleted', async () => {
    await lastRun({ status: 'running' });
    await h.runs.busyOf(scheduleId);

    await update({ archivedAt: new Date() });
    h.bus.publishRunsChanged([{ id: 'r1' } as RunWire]);
    await vi.waitFor(() => expect(announced()).toHaveLength(1));

    await update({ archivedAt: null });
    h.bus.publishRunsChanged([{ id: 'r1' } as RunWire]);
    await vi.waitFor(() => expect(announced()).toHaveLength(2));

    await db.em.fork().nativeDelete(Run, { id: 'r1' });
    h.bus.publishRunDeleted('r1');
    await vi.waitFor(() => expect(announced()).toHaveLength(3));
  });
});

describe('ScheduleRunsService.archiveBeyondKept (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let h: ReturnType<typeof buildSchedules>;
  let scheduleId: string;
  let clock: number;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    clock = new Date(2030, 0, 15, 12).getTime();
    vi.setSystemTime(clock);
    db = await schedulesDb();
    h = buildSchedules(db);
    h.runs.onModuleInit();
    const project = await db.seedProject();
    scheduleId = (await db.seedSchedule(project.id)).id;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  const chat = async (
    id: string,
    over: Parameters<typeof db.seedRun>[1] = {},
  ): Promise<void> => {
    clock += 60_000;
    vi.setSystemTime(clock);
    await db.seedRun(id, { scheduleId, ...over });
    await db.seedFire(scheduleId, { state: 'done', runId: id });
  };

  it('archives only the settled, idle, seen, unpinned chats past the newest five', async () => {
    await chat('r1', { status: 'running' });
    await chat('r2', { attentionAt: new Date(2030, 0, 15, 11), seenAt: null });
    await chat('r3', { archivedAt: new Date(2030, 0, 15, 11) });
    await chat('r4');
    h.live.hold('r4', 'monitor');
    await chat('r5', {
      attentionAt: new Date(2030, 0, 15, 11),
      seenAt: new Date(2030, 0, 15, 11, 30),
    });
    await chat('r6');
    await chat('pinned', { pinnedPosition: 0 });
    for (const id of ['r7', 'r8', 'r9', 'r10', 'r11']) {
      await chat(id);
    }

    await h.runs.archiveBeyondKept(scheduleId);

    expect(h.archive.mock.calls.map(([id]) => id).sort()).toEqual(['r5', 'r6']);
  });

  it('archives nothing while the schedule has five chats or fewer', async () => {
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5']) {
      await chat(id);
    }

    await h.runs.archiveBeyondKept(scheduleId);

    expect(h.archive).not.toHaveBeenCalled();
  });

  it('puts an old chat of a machine away there first, and leaves the copy when it cannot', async () => {
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']) {
      await chat(id);
    }
    h.machineRuns.add('r1', 'dev');
    h.machineRuns.add('r2', 'dev');
    const there = vi.fn(async () => undefined);
    const ask = vi.fn(async (runId: string) => {
      if (runId === 'r2') {
        throw new Error('not answering');
      }
      return { archived: true };
    });
    h.machineActs.use({ file: vi.fn(), act: there, ask });

    await h.runs.archiveBeyondKept(scheduleId);

    expect(ask).toHaveBeenCalledWith('r1', { kind: 'archiveIdle' });
    expect(there.mock.calls).toEqual([['r1', { kind: 'archived' }]]);
    expect(h.archive.mock.calls.map(([id]) => id)).toEqual(['r1']);
  });

  it('leaves an old chat its machine says is at work', async () => {
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']) {
      await chat(id);
    }
    h.machineRuns.add('r1', 'dev');
    const there = vi.fn(async () => undefined);
    const ask = vi.fn(async () => ({ archived: false }));
    h.machineActs.use({ file: vi.fn(), act: there, ask });

    await h.runs.archiveBeyondKept(scheduleId);

    expect(ask).toHaveBeenCalledWith('r1', { kind: 'archiveIdle' });
    expect(there).not.toHaveBeenCalled();
    expect(h.archive.mock.calls.map(([id]) => id)).toEqual(['r2']);
  });

  it('still puts away the copy of a chat whose server was removed', async () => {
    await chat('r1', copyWithCard(false));
    for (const id of ['r2', 'r3', 'r4', 'r5', 'r6']) {
      await chat(id);
    }
    h.machineLinks.set({ machines: [] });
    h.machineRuns.add('r1', 'dev');
    const ask = vi.fn(async () => {
      throw new Error('this server is not in the list');
    });
    h.machineActs.use({ file: vi.fn(), act: vi.fn(), ask });

    await h.runs.archiveBeyondKept(scheduleId);

    expect(h.archive.mock.calls.map(([id]) => id)).toEqual(['r1']);
  });

  it('keeps going when one archive fails', async () => {
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']) {
      await chat(id);
    }
    h.archive.mockRejectedValueOnce(new Error('busy'));

    await h.runs.archiveBeyondKept(scheduleId);

    expect(h.archive.mock.calls.map(([id]) => id).sort()).toEqual(['r1', 'r2']);
  });
});
