import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { schedulesDb } from '../__tests__/schedules-db';
import { buildSchedules } from '../__tests__/schedules-harness';
import { Schedule } from '../entity/schedule.entity';

describe('ScheduleSettleService (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let h: ReturnType<typeof buildSchedules>;
  let scheduleId: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2030, 0, 15, 12));
    db = await schedulesDb();
    h = buildSchedules(db);
    const project = await db.seedProject();
    scheduleId = (
      await db.seedSchedule(project.id, {
        nextFireAt: new Date(2030, 0, 16, 9),
      })
    ).id;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  let counter = 0;
  const startedRun = async (
    status: 'completed' | 'failed' | 'cancelled' = 'failed',
  ) => {
    const runId = `run-${(counter += 1)}`;
    const fire = await db.seedFire(scheduleId, {
      state: 'started',
      runId,
    });
    await db.seedRun(runId, { status, scheduleId, scheduleFireId: fire.id });
    return { runId, fireId: fire.id };
  };

  const streakOf = async () => (await db.scheduleOf(scheduleId)).failureStreak;
  const stateOf = async (fireId: string) => db.fireDao.read(fireId);

  it('links a fire the daemon left unlinked, so its worktree is not collected under a live chat', async () => {
    const fire = await db.seedFire(scheduleId, {
      state: 'started',
      runId: null,
    });
    await db.seedRun('unlinked', {
      status: 'completed',
      scheduleId,
      scheduleFireId: fire.id,
    });

    await h.settle.settle('unlinked', 'completed');

    expect(await stateOf(fire.id)).toMatchObject({
      state: 'done',
      runId: 'unlinked',
    });
    expect(await h.fires.finishedWorktrees([fire.id])).toEqual([]);
  });

  it('settles a completed run as done and clears the failure streak', async () => {
    await db.em
      .fork()
      .nativeUpdate(Schedule, { id: scheduleId }, { failureStreak: 2 });
    const { runId, fireId } = await startedRun('completed');

    await h.settle.settle(runId, 'completed');

    expect(await stateOf(fireId)).toMatchObject({
      state: 'done',
      reason: null,
    });
    expect(await streakOf()).toBe(0);
    expect(h.emitted).toContainEqual({ scheduleId, reason: 'settled' });
  });

  it('counts a failed run, and pauses the schedule on the third in a row', async () => {
    for (let failure = 1; failure <= 3; failure += 1) {
      const { runId, fireId } = await startedRun();

      await h.settle.settle(runId, 'failed');

      expect(await stateOf(fireId)).toMatchObject({ state: 'failed' });
      expect(await streakOf()).toBe(failure);
      expect((await db.scheduleOf(scheduleId)).enabled).toBe(failure < 3);
    }

    expect(await db.scheduleOf(scheduleId)).toMatchObject({
      enabled: false,
      pausedReason: 'failures',
      nextFireAt: null,
      pausedNotifiedAt: null,
    });
    expect(h.emitted).toContainEqual({ scheduleId, reason: 'paused' });
  });

  it('does not count a failure that hit the usage limit', async () => {
    const { runId, fireId } = await startedRun();
    await db.seedItem(runId, 1, 'error', {
      message: 'Claude usage limit reached',
    });

    await h.settle.settle(runId, 'failed');

    expect(await stateOf(fireId)).toMatchObject({
      state: 'failed',
      reason: 'usage limit reached',
    });
    expect(await streakOf()).toBe(0);
  });

  it('does not count a run cut off when the daemon stopped', async () => {
    const { runId, fireId } = await startedRun();
    await db.seedItem(runId, 1, 'error', {
      message: 'interrupted',
      interrupted: true,
      interruptCause: 'quit',
    });

    await h.settle.settle(runId, 'failed');

    expect(await stateOf(fireId)).toMatchObject({
      state: 'failed',
      reason: 'cut off when Geniro stopped',
    });
    expect(await streakOf()).toBe(0);
  });

  it('settles at boot the fire of a run a stop cut off, and leaves one the daemon continues', async () => {
    const cutOff = await startedRun();
    await db.seedItem(cutOff.runId, 1, 'error', {
      message: 'interrupted',
      interrupted: true,
      interruptCause: 'quit',
    });
    const fire = await db.seedFire(scheduleId, {
      state: 'started',
      runId: 'continued',
    });
    await db.seedRun('continued', {
      status: 'running',
      scheduleId,
      scheduleFireId: fire.id,
    });

    await h.settle.settleEndedFires();

    expect(await stateOf(cutOff.fireId)).toMatchObject({
      state: 'failed',
      reason: 'cut off when Geniro stopped',
    });
    expect(await stateOf(fire.id)).toMatchObject({ state: 'started' });
    expect(await streakOf()).toBe(0);
  });

  it('counts a failure that only looks like the usage limit in an older error', async () => {
    const { runId } = await startedRun();
    await db.seedItem(runId, 1, 'error', {
      message: 'Claude usage limit reached',
    });
    await db.seedItem(runId, 2, 'error', { message: 'boom' });

    await h.settle.settle(runId, 'failed');

    expect(await streakOf()).toBe(1);
  });

  it('moves nothing on a cancel, yet settles the fire as stopped', async () => {
    await db.em
      .fork()
      .nativeUpdate(Schedule, { id: scheduleId }, { failureStreak: 2 });
    const { runId, fireId } = await startedRun('cancelled');

    await h.settle.settle(runId, 'cancelled');

    expect(await stateOf(fireId)).toMatchObject({
      state: 'done',
      reason: 'stopped',
    });
    expect(await db.scheduleOf(scheduleId)).toMatchObject({
      failureStreak: 2,
      enabled: true,
    });
  });

  it('settles only a started fire: a second ending of the same run changes nothing', async () => {
    const { runId, fireId } = await startedRun();
    await h.settle.settle(runId, 'failed');
    h.emitted.length = 0;

    await h.settle.settle(runId, 'failed');
    await h.settle.settle(runId, 'completed');

    expect(await stateOf(fireId)).toMatchObject({ state: 'failed' });
    expect(await streakOf()).toBe(1);
    expect(h.emitted).toEqual([]);
  });

  it('ignores a run no schedule opened', async () => {
    await db.seedRun('plain', { status: 'failed' });

    await h.settle.settle('plain', 'failed');
    await h.settle.settle('missing', 'failed');

    expect(await streakOf()).toBe(0);
    expect(h.emitted).toEqual([]);
  });
});
