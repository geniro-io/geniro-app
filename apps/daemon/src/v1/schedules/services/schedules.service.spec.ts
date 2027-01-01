import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Project } from '../../projects/entity/project.entity';
import { schedulesDb } from '../__tests__/schedules-db';
import { buildSchedules } from '../__tests__/schedules-harness';
import { SchedulesController } from '../controllers/schedules.controller';
import { CreateScheduleDto } from '../dto/schedules.dto';
import { Schedule } from '../entity/schedule.entity';
import type { ScheduleRepeat } from '../schedules.types';

const daily: ScheduleRepeat = {
  kind: 'daily',
  time: '09:00',
  date: null,
  weekday: null,
  everyHours: null,
};

const everyFive: ScheduleRepeat = {
  kind: 'hourly',
  time: '08:00',
  date: null,
  weekday: null,
  everyHours: 5,
};

describe('SchedulesService (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let h: ReturnType<typeof buildSchedules>;
  let projectId: string;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2030, 0, 15, 12));
    db = await schedulesDb();
    h = buildSchedules(db);
    projectId = (await db.seedProject()).id;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  const input = (over: Record<string, unknown> = {}) => ({
    projectId,
    name: '  Nightly  ',
    prompt: 'tidy the repo',
    repeat: daily,
    ...over,
  });

  describe('a Save pressed again after its answer was lost', () => {
    const id = '0b5c9a52-6f0e-4d0b-9c39-0f8f6b1f7a10';
    const other = '5a0c1f0e-6f43-4b64-9a2c-3d1a3b0f7c22';
    const press = (body: Record<string, unknown>) =>
      (
        Reflect.construct(SchedulesController, [
          h.schedules,
        ]) as SchedulesController
      ).create(CreateScheduleDto.schema.parse(input({ id, ...body })));

    it('answers with the schedule the first press made, so it never runs twice', async () => {
      const together = await Promise.all([press({}), press({})]);
      await h.schedules.update(id, { name: 'Renamed on the Mac' });
      const again = await press({});

      expect(together.map((wire) => wire.id)).toEqual([id, id]);
      expect(again).toMatchObject({ id, name: 'Renamed on the Mac' });
      expect(await h.schedules.list()).toHaveLength(1);
    });

    it('answers a changed draft with the schedule its first press made, writing nothing, until it is sent for itself', async () => {
      const first = await press({});
      const changed = { id: other, name: 'Another job' };

      expect(await press({ ...changed, earlierIds: [id] })).toEqual(first);
      expect(await h.schedules.list()).toEqual([first]);

      await press(changed);
      expect((await h.schedules.list()).map(({ name }) => name).sort()).toEqual(
        ['Another job', 'Nightly'],
      );
    });
  });

  describe('create', () => {
    it('defaults approval to auto and schedules the next fire', async () => {
      const wire = await h.schedules.create(input());

      expect(wire).toMatchObject({
        projectId,
        name: 'Nightly',
        enabled: true,
        pausedReason: null,
        failureStreak: 0,
        nextFireAt: new Date(2030, 0, 16, 9).toISOString(),
        target: expect.objectContaining({ approval: 'auto', agentKind: null }),
      });
      expect(h.emitted).toContainEqual({
        scheduleId: wire.id,
        reason: 'saved',
      });
    });

    it('keeps an approval the request names', async () => {
      const wire = await h.schedules.create(
        input({ target: { approval: 'ask' } }),
      );

      expect(wire.target.approval).toBe('ask');
    });

    it('refuses a one-off in the past', async () => {
      await expect(
        h.schedules.create(
          input({
            repeat: {
              kind: 'once',
              time: '09:00',
              date: '2030-01-14',
              weekday: null,
              everyHours: null,
            },
          }),
        ),
      ).rejects.toMatchObject({
        errorCode: 'SCHEDULE_INVALID',
        statusCode: 400,
      });
      expect(await db.scheduleDao.list(undefined)).toEqual([]);
    });

    it('refuses a target nothing can resolve', async () => {
      const bare = await db.seedProject({ agentId: null });

      await expect(
        h.schedules.create(input({ projectId: bare.id })),
      ).rejects.toMatchObject({ errorCode: 'SCHEDULE_INVALID' });
    });

    it('accepts a target the schedule itself names when the project names none', async () => {
      const bare = await db.seedProject({ agentId: null });

      const wire = await h.schedules.create(
        input({ projectId: bare.id, target: { agentKind: 'claude' } }),
      );

      expect(wire.target.agentKind).toBe('claude');
    });

    it('stores the context window the target names and reads it back', async () => {
      const wire = await h.schedules.create(
        input({
          target: { agentKind: 'codex', model: 'gpt-5', contextWindow: '1m' },
        }),
      );

      expect(wire.target).toMatchObject({
        agentKind: 'codex',
        model: 'gpt-5',
        contextWindow: '1m',
      });
      expect((await h.schedules.read(wire.id)).target.contextWindow).toBe('1m');
    });

    it('starts an hourly series today and steps on from its start time', async () => {
      const wire = await h.schedules.create(input({ repeat: everyFive }));

      expect(wire.repeat).toMatchObject({ date: '2030-01-15', time: '08:00' });
      expect(wire.nextFireAt).toBe(new Date(2030, 0, 15, 13).toISOString());
    });

    it('refuses a project that does not exist', async () => {
      await expect(
        h.schedules.create(input({ projectId: 'nope' })),
      ).rejects.toMatchObject({ errorCode: 'SCHEDULE_INVALID' });
    });
  });

  describe('update', () => {
    it('clears the pause and the streak and recomputes the next fire when switched back on', async () => {
      const row = await db.seedSchedule(projectId, {
        enabled: false,
        pausedReason: 'failures',
        failureStreak: 3,
        pausedNotifiedAt: new Date(2030, 0, 15, 10),
        nextFireAt: null,
      });

      const wire = await h.schedules.update(row.id, { enabled: true });

      expect(wire).toMatchObject({
        enabled: true,
        pausedReason: null,
        failureStreak: 0,
        pausedNotifiedAt: null,
        nextFireAt: new Date(2030, 0, 16, 9).toISOString(),
      });
    });

    it('keeps the streak when only the name changes', async () => {
      const row = await db.seedSchedule(projectId, {
        failureStreak: 2,
        nextFireAt: new Date(2030, 0, 16, 9),
      });

      const wire = await h.schedules.update(row.id, { name: 'Weekly' });

      expect(wire).toMatchObject({ name: 'Weekly', failureStreak: 2 });
    });

    it('keeps an hourly series on its start day when an edit restates the same time and step', async () => {
      const { id } = await h.schedules.create(input({ repeat: everyFive }));
      vi.setSystemTime(new Date(2030, 0, 17, 10));

      const wire = await h.schedules.update(id, {
        name: 'Renamed',
        repeat: everyFive,
      });

      expect(wire.repeat.date).toBe('2030-01-15');
      expect(wire.nextFireAt).toBe(new Date(2030, 0, 17, 15).toISOString());
    });

    it('starts an hourly series again today when its time changes', async () => {
      const { id } = await h.schedules.create(input({ repeat: everyFive }));
      vi.setSystemTime(new Date(2030, 0, 17, 10));

      const wire = await h.schedules.update(id, {
        repeat: { ...everyFive, time: '09:00' },
      });

      expect(wire.repeat).toMatchObject({ date: '2030-01-17', time: '09:00' });
      expect(wire.nextFireAt).toBe(new Date(2030, 0, 17, 14).toISOString());
    });

    describe('of a one-off', () => {
      const once = (date: string, time = '09:00'): ScheduleRepeat => ({
        kind: 'once',
        time,
        date,
        weekday: null,
        everyHours: null,
      });
      const switchedOff = async (ran: boolean, date: string) => {
        const row = await db.seedSchedule(projectId, {
          repeatKind: 'once',
          repeatDate: date,
          enabled: false,
          nextFireAt: null,
        });
        if (ran) {
          await db.seedFire(row.id);
        }
        return row.id;
      };

      it('runs a finished one again once it is moved to a time ahead', async () => {
        const id = await switchedOff(true, '2030-01-15');
        const change = { repeat: once('2030-01-16') };

        const preview = await h.schedules.previewUpdate(id, change);
        const wire = await h.schedules.update(id, change);

        expect(preview.after.enabled).toBe(true);
        expect(wire).toMatchObject({
          enabled: true,
          nextFireAt: new Date(2030, 0, 16, 9).toISOString(),
        });
        vi.setSystemTime(new Date(2030, 0, 16, 9, 1));
        expect((await h.fires.claimDue()).fires).toHaveLength(1);
      });

      it('saves a new name of a finished one and leaves it finished', async () => {
        const id = await switchedOff(true, '2030-01-15');

        const wire = await h.schedules.update(id, {
          name: 'Renamed',
          repeat: once('2030-01-15'),
        });

        expect(wire).toMatchObject({
          name: 'Renamed',
          enabled: false,
          nextFireAt: null,
        });
      });

      it('leaves one paused before it ever ran paused when its time moves', async () => {
        const id = await switchedOff(false, '2030-01-16');

        const wire = await h.schedules.update(id, {
          repeat: once('2030-01-17'),
        });

        expect(wire).toMatchObject({ enabled: false, nextFireAt: null });
      });
    });

    it('drops the next fire when switched off', async () => {
      const row = await db.seedSchedule(projectId, {
        nextFireAt: new Date(2030, 0, 16, 9),
      });

      const wire = await h.schedules.update(row.id, { enabled: false });

      expect(wire).toMatchObject({ enabled: false, nextFireAt: null });
    });
  });

  describe('when its project is deleted', () => {
    it("deletes the project's schedules and keeps their fires", async () => {
      const row = await db.seedSchedule(projectId);
      const fire = await db.seedFire(row.id);
      const other = await db.seedProject();
      const otherRow = await db.seedSchedule(other.id);
      h.schedules.onModuleInit();

      h.projectEvents.publish({ projectId: other.id });
      await db.em.fork().nativeDelete(Project, { id: projectId });
      h.projectEvents.publish({ projectId });

      await vi.waitFor(async () => {
        expect(await db.em.fork().findOne(Schedule, { id: row.id })).toBeNull();
      });
      expect(await db.fireDao.read(fire.id)).not.toBeNull();
      expect(
        await db.em.fork().findOne(Schedule, { id: otherRow.id }),
      ).not.toBeNull();
      expect(h.emitted).toContainEqual({
        scheduleId: row.id,
        reason: 'deleted',
      });
    });
  });
});
