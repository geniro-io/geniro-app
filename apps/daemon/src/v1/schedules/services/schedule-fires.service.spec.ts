import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BaseException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as environments from '../../../environments';
import type { SavedAgent } from '../../agent-library/agent-library.types';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { noMachineActs } from '../../machines/__tests__/no-machine-acts';
import { MachineAnswerLost } from '../../machines/services/machine-client.service';
import { unreachable } from '../../machines/services/machine-links.service';
import { TaskRunsService } from '../../tasks/services/task-runs.service';
import { TaskWorkplaceService } from '../../tasks/services/task-workplace.service';
import type { ProjectRunStart } from '../../tasks/tasks.types';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { schedulesDb } from '../__tests__/schedules-db';
import { buildSchedules } from '../__tests__/schedules-harness';
import type { StartScheduleFireInput } from '../dto/schedules.dto';
import { currentTimeZone } from '../utils/schedule-names';
import { targetOf } from './schedules.service';

const stand = vi.hoisted(() => ({ on: false }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      get standMode() {
        return stand.on;
      },
    },
  };
});

const at = (hour: number, minute = 0, day = 15): Date =>
  new Date(2030, 0, day, hour, minute);

const START: StartScheduleFireInput = {
  branch: 'geniro/sched-nightly-20300115-1158',
  folder: '/tmp/geniro-schedules-repo',
  elsewhere: false,
};

describe('ScheduleFiresService (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let h: ReturnType<typeof buildSchedules>;
  let project: Awaited<ReturnType<typeof db.seedProject>>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(12));
    db = await schedulesDb();
    h = buildSchedules(db);
    project = await db.seedProject();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  describe('claimDue', () => {
    it('claims a due fire once across two concurrent calls', async () => {
      const schedule = await db.seedSchedule(project.id, {
        nextFireAt: at(11, 58),
      });

      const [first, second] = await Promise.all([
        h.fires.claimDue(),
        h.fires.claimDue(),
      ]);

      const rows = await db.firesOf(schedule.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ state: 'claimed', dueAt: at(11, 58) });
      expect(first.fires.map((fire) => fire.fireId)).toEqual([rows[0]!.id]);
      expect(second.fires.map((fire) => fire.fireId)).toEqual([rows[0]!.id]);
      expect((await db.scheduleOf(schedule.id)).nextFireAt).toEqual(
        at(9, 0, 16),
      );
    });

    it('hands main the fire with its folder and a branch stamped with the due time', async () => {
      const schedule = await db.seedSchedule(project.id, {
        nextFireAt: at(11, 58),
      });

      const { fires, anyEnabled } = await h.fires.claimDue();

      const [row] = await db.firesOf(schedule.id);
      expect(fires).toEqual([
        {
          fireId: row!.id,
          scheduleId: schedule.id,
          scheduleName: 'Nightly',
          projectId: project.id,
          folder: project.folder,
          dueAt: at(11, 58).toISOString(),
          branch: 'geniro/sched-nightly-20300115-1158',
          elsewhere: false,
        },
      ]);
      expect(anyEnabled).toBe(true);
      expect(h.emitted).toContainEqual({
        scheduleId: schedule.id,
        reason: 'fired',
      });
    });

    it('leaves a fire that is not yet due', async () => {
      const schedule = await db.seedSchedule(project.id, {
        nextFireAt: at(12, 5),
      });

      const { fires, anyEnabled } = await h.fires.claimDue();

      expect(fires).toEqual([]);
      expect(anyEnabled).toBe(true);
      expect(await db.firesOf(schedule.id)).toEqual([]);
    });

    it('fires a fire exactly at the grace and misses one a minute past it', async () => {
      const onTime = await db.seedSchedule(project.id, {
        name: 'on time',
        nextFireAt: at(11, 50),
      });
      const late = await db.seedSchedule(project.id, {
        name: 'late',
        nextFireAt: at(11, 49),
      });

      await h.fires.claimDue();

      expect((await db.firesOf(onTime.id)).map((row) => row.state)).toEqual([
        'claimed',
      ]);
      expect((await db.firesOf(late.id)).map((row) => row.state)).toEqual([
        'missed',
      ]);
    });

    describe('while the previous run still works', () => {
      const previous = async (
        runOver: Parameters<typeof db.seedRun>[1],
      ): Promise<string> => {
        const schedule = await db.seedSchedule(project.id, {
          nextFireAt: at(11, 58),
        });
        await db.seedRun('previous', { scheduleId: schedule.id, ...runOver });
        await db.seedFire(schedule.id, {
          state: 'started',
          runId: 'previous',
          dueAt: at(9),
        });
        return schedule.id;
      };

      const newestRow = async (scheduleId: string) =>
        (await db.firesOf(scheduleId)).find((row) => row.state !== 'started');

      it.each([
        ['has not settled', () => previous({ status: 'running' })],
        [
          'holds live work',
          async () => {
            const id = await previous({ status: 'completed' });
            h.live.hold('previous', 'monitor');
            return id;
          },
        ],
        [
          'waits on a question',
          () =>
            previous({ status: 'completed', pendingQuestion: 'which one?' }),
        ],
        [
          'waits on an approval',
          async () => {
            const id = await previous({ status: 'completed' });
            h.approvalRuns.add('previous');
            return id;
          },
        ],
      ])('skips the fire when the previous run %s', async (_name, arrange) => {
        const scheduleId = await arrange();

        const { fires } = await h.fires.claimDue();

        expect(fires).toEqual([]);
        expect(await newestRow(scheduleId)).toMatchObject({
          state: 'skipped',
          reason: 'previous run still working',
          dueAt: at(11, 58),
        });
        expect(h.emitted).toContainEqual({ scheduleId, reason: 'skipped' });
      });

      it('claims the fire when the previous run is settled and idle', async () => {
        const scheduleId = await previous({ status: 'completed' });

        const { fires } = await h.fires.claimDue();

        expect(fires).toHaveLength(1);
        expect(await newestRow(scheduleId)).toMatchObject({ state: 'claimed' });
      });

      it('claims the fire when the working previous run was archived', async () => {
        const scheduleId = await previous({
          status: 'running',
          archivedAt: at(10),
        });

        await h.fires.claimDue();

        expect(await newestRow(scheduleId)).toMatchObject({ state: 'claimed' });
      });

      it('skips the fire while an earlier fire of it is still claimed', async () => {
        const schedule = await db.seedSchedule(project.id, {
          nextFireAt: at(11, 58),
        });
        const waiting = await db.seedFire(schedule.id, {
          state: 'claimed',
          dueAt: at(11, 55),
        });
        vi.setSystemTime(at(12).getTime() + 1000);

        await h.fires.claimDue();

        const rows = await db.firesOf(schedule.id);
        expect(rows.map((row) => [row.id === waiting.id, row.state])).toEqual([
          [true, 'claimed'],
          [false, 'skipped'],
        ]);
      });
    });

    describe('a fire older than the grace', () => {
      const hourly = {
        repeatKind: 'hourly' as const,
        repeatTime: '00:00',
        repeatDate: '2030-01-15',
        repeatEveryHours: 1,
      };

      it('is missed: one marker and one row counting every missed occurrence', async () => {
        const schedule = await db.seedSchedule(project.id, {
          ...hourly,
          nextFireAt: at(8),
        });

        const { fires } = await h.fires.claimDue();

        expect(fires).toEqual([]);
        const rows = await db.firesOf(schedule.id);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          state: 'missed',
          reason: 'Geniro was closed',
          dueAt: at(8),
          missedCount: 5,
        });
        const after = await db.scheduleOf(schedule.id);
        expect(after).toMatchObject({
          missedDueAt: at(8),
          missedCount: 5,
          missedNotifiedAt: null,
          nextFireAt: at(13),
        });
        expect(h.emitted).toContainEqual({
          scheduleId: schedule.id,
          reason: 'missed',
        });
      });

      it('bumps the same row and marker on a later pass while the marker stands', async () => {
        const schedule = await db.seedSchedule(project.id, {
          ...hourly,
          nextFireAt: at(8),
        });
        await h.fires.claimDue();

        vi.setSystemTime(at(14, 30));
        await h.fires.claimDue();

        const rows = await db.firesOf(schedule.id);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ state: 'missed', missedCount: 7 });
        expect(await db.scheduleOf(schedule.id)).toMatchObject({
          missedDueAt: at(8),
          missedCount: 7,
          nextFireAt: at(15),
        });
      });

      it('turns a claimed fire main never started into a missed one', async () => {
        const schedule = await db.seedSchedule(project.id, {
          nextFireAt: at(9, 0, 16),
        });
        vi.setSystemTime(at(11, 55));
        const stale = await db.seedFire(schedule.id, {
          state: 'claimed',
          dueAt: at(11, 55),
        });

        vi.setSystemTime(at(12, 6));
        const { fires } = await h.fires.claimDue();

        expect(fires).toEqual([]);
        expect(await db.fireDao.read(stale.id)).toMatchObject({
          state: 'missed',
          reason: 'Geniro could not start it in time',
          missedCount: 1,
        });
        expect(await db.scheduleOf(schedule.id)).toMatchObject({
          missedDueAt: stale.dueAt,
          missedCount: 1,
        });
        expect(h.emitted).toContainEqual({
          scheduleId: schedule.id,
          reason: 'missed',
        });
      });

      it('is handed out again while a claimed fire is still within the grace', async () => {
        const schedule = await db.seedSchedule(project.id, {
          nextFireAt: at(9, 0, 16),
        });
        vi.setSystemTime(at(11, 55));
        const waiting = await db.seedFire(schedule.id, {
          state: 'claimed',
          dueAt: at(11, 55),
        });

        vi.setSystemTime(at(12));
        const { fires } = await h.fires.claimDue();

        expect(fires.map((fire) => fire.fireId)).toEqual([waiting.id]);
        expect((await db.fireDao.read(waiting.id))?.state).toBe('claimed');
      });
    });

    it('disables a one-off schedule once it fires', async () => {
      const schedule = await db.seedSchedule(project.id, {
        repeatKind: 'once',
        repeatDate: '2030-01-15',
        repeatTime: '11:58',
        nextFireAt: at(11, 58),
      });

      await h.fires.claimDue();

      expect(await db.scheduleOf(schedule.id)).toMatchObject({
        enabled: false,
        nextFireAt: null,
      });
      expect((await db.firesOf(schedule.id)).map((row) => row.state)).toEqual([
        'claimed',
      ]);
    });

    it('never fires a manual schedule, even with a stale due time', async () => {
      const schedule = await db.seedSchedule(project.id, {
        repeatKind: 'manual',
        repeatTime: null,
        nextFireAt: at(11, 58),
      });

      const { fires, anyEnabled } = await h.fires.claimDue();

      expect(fires).toEqual([]);
      expect(anyEnabled).toBe(false);
      expect(await db.firesOf(schedule.id)).toEqual([]);
    });

    describe('after the Mac moved to another time zone', () => {
      const originalTz = process.env.TZ;
      const NINE_IN_NEW_YORK = new Date('2030-01-15T14:00:00Z');
      const NINE_IN_BERLIN = new Date('2030-01-15T08:00:00Z');

      afterEach(() => {
        if (originalTz === undefined) {
          delete process.env.TZ;
        } else {
          process.env.TZ = originalTz;
        }
      });

      const planned = (zone: string, due: Date, once: boolean) =>
        db.seedSchedule(project.id, {
          ...(once
            ? { repeatKind: 'once' as const, repeatDate: '2030-01-15' }
            : {}),
          nextFireAt: due,
          nextFireZone: zone,
        });

      it('marks a run that came due while the Mac slept as missed', async () => {
        process.env.TZ = 'Europe/Berlin';
        const once = await planned('America/New_York', NINE_IN_NEW_YORK, true);
        const daily = await planned(
          'America/New_York',
          NINE_IN_NEW_YORK,
          false,
        );
        vi.setSystemTime(new Date('2030-01-15T15:00:00Z'));

        const { fires } = await h.fires.claimDue();

        expect(fires).toEqual([]);
        for (const { id } of [once, daily]) {
          expect(await db.firesOf(id)).toMatchObject([
            { state: 'missed', dueAt: NINE_IN_NEW_YORK, missedCount: 1 },
          ]);
        }
        expect(await db.scheduleOf(once.id)).toMatchObject({
          enabled: false,
          nextFireAt: null,
          missedDueAt: NINE_IN_NEW_YORK,
        });
        expect(await db.scheduleOf(daily.id)).toMatchObject({
          enabled: true,
          nextFireAt: new Date('2030-01-16T08:00:00Z'),
          nextFireZone: currentTimeZone(),
          missedDueAt: NINE_IN_NEW_YORK,
        });
      });

      it('runs at the new local time a one-off whose time is still ahead there', async () => {
        process.env.TZ = 'America/New_York';
        const { id } = await planned('Europe/Berlin', NINE_IN_BERLIN, true);
        vi.setSystemTime(new Date('2030-01-15T12:00:00Z'));

        const { fires } = await h.fires.claimDue();

        expect(fires).toEqual([]);
        expect(await db.firesOf(id)).toEqual([]);
        expect(await db.scheduleOf(id)).toMatchObject({
          enabled: true,
          nextFireAt: NINE_IN_NEW_YORK,
          nextFireZone: currentTimeZone(),
        });
      });
    });
  });

  describe('on a stand', () => {
    afterEach(() => {
      stand.on = false;
    });

    it('claims nothing that came due and hands out no fire claimed before it started, yet hands out a Run now', async () => {
      const due = await db.seedSchedule(project.id, { nextFireAt: at(11, 58) });
      const copied = await db.seedFire(due.id, { state: 'claimed' });
      const manual = await db.seedSchedule(project.id, {
        repeatKind: 'manual',
        repeatTime: null,
      });
      vi.setSystemTime(at(12).getTime() + 1000);
      h = buildSchedules(db);
      stand.on = true;

      expect((await h.fires.claimDue()).fires).toEqual([]);
      const pressed = await h.fires.runNow(manual.id);
      const { fires } = await h.fires.claimDue();

      expect(fires.map((fire) => fire.fireId)).toEqual([pressed.id]);
      expect(
        (await db.firesOf(due.id)).map((row) => [row.id, row.state]),
      ).toEqual([[copied.id, 'claimed']]);
    });
  });

  describe('a run approved on a card', () => {
    const dueNoon = {
      repeatKind: 'daily',
      repeatTime: '12:00',
      nextFireAt: at(12),
    } as const;
    const refused = vi.fn();

    const approve = async (
      over: Parameters<typeof db.seedSchedule>[1] = {},
    ) => {
      vi.setSystemTime(at(11, 59).getTime() + 50_000);
      const schedule = await db.seedSchedule(project.id, over);
      refused.mockReset();
      h.fires.onRunRefused(refused);
      const approved = {
        name: schedule.name,
        shown: {
          projectId: project.id,
          prompt: schedule.prompt,
          target: targetOf(schedule),
        },
        cards: [{ runId: 'chat', requestId: 'card' }],
      };
      const fire = await h.fires.runNow(schedule.id, approved);
      return { schedule, approved, fire };
    };

    it('gives way to the planned run of the same tick once its schedule changed', async () => {
      const { schedule, approved, fire } = await approve(dueNoon);
      await h.schedules.update(schedule.id, { prompt: 'a new prompt' });
      vi.setSystemTime(at(12));

      const { fires } = await h.fires.claimDue();

      const rows = await db.firesOf(schedule.id);
      expect(rows).toMatchObject([
        { id: fire.id, state: 'skipped', runId: null },
        { state: 'claimed', reason: null, dueAt: at(12) },
      ]);
      expect(fires.map((due) => due.fireId)).toEqual([rows[1]!.id]);
      expect(refused.mock.calls).toEqual([
        [approved, expect.objectContaining({ errorCode: 'SCHEDULE_CHANGED' })],
      ]);
      await h.fires.start(rows[1]!.id, START);
      expect(h.startProjectRun).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ prompt: 'a new prompt' }),
      );
      expect((await db.scheduleOf(schedule.id)).nextFireAt).toEqual(
        at(12, 0, 16),
      );
    });

    it('lets the planned run it held back go ahead when the schedule changes after the hand-out', async () => {
      const { schedule, fire } = await approve(dueNoon);
      vi.setSystemTime(at(12));
      expect((await h.fires.claimDue()).fires.map((due) => due.fireId)).toEqual(
        [fire.id],
      );
      await h.schedules.update(schedule.id, { prompt: 'a new prompt' });

      await expect(h.fires.start(fire.id, START)).rejects.toMatchObject({
        errorCode: 'SCHEDULE_CHANGED',
      });
      const { fires } = await h.fires.claimDue();

      const rows = await db.firesOf(schedule.id);
      expect(rows.map((row) => [row.state, row.dueAt])).toEqual([
        ['skipped', new Date(fire.dueAt)],
        ['claimed', at(12)],
      ]);
      expect(fires.map((due) => due.fireId)).toEqual([rows[1]!.id]);
      expect(refused).toHaveBeenCalledOnce();
    });

    it('still holds off the planned run while its schedule stands as shown', async () => {
      const { schedule, fire } = await approve(dueNoon);
      vi.setSystemTime(at(12));

      const { fires } = await h.fires.claimDue();
      await h.fires.start(fire.id, START);

      expect(fires.map((due) => due.fireId)).toEqual([fire.id]);
      expect((await db.firesOf(schedule.id)).map((row) => row.state)).toEqual([
        'started',
        'skipped',
      ]);
      expect(refused).not.toHaveBeenCalled();
    });

    it.each([
      ['at the next tick', 'schedule'],
      ['at the next tick', 'project'],
      ['at its start', 'schedule'],
      ['at its start', 'project'],
    ] as const)(
      'is refused to its card %s when its %s was deleted',
      async (when, what) => {
        const { schedule, approved, fire } = await approve();
        if (what === 'schedule') {
          await h.schedules.remove(schedule.id);
        } else {
          await db.projectDao.deleteById(project.id);
        }

        if (when === 'at its start') {
          await expect(h.fires.start(fire.id, START)).rejects.toMatchObject({
            errorCode: 'SCHEDULE_NOT_FOUND',
          });
        } else {
          expect((await h.fires.claimDue()).fires).toEqual([]);
        }

        const reason = 'its schedule or project was deleted';
        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'failed',
          reason,
          runId: null,
        });
        expect(refused.mock.calls).toEqual([
          [approved, expect.objectContaining({ message: reason })],
        ]);
        expect(h.startProjectRun).not.toHaveBeenCalled();
      },
    );

    it.each([
      [
        'its start throws',
        'no CLI found',
        'failed',
        async (fireId: string) => {
          h.startProjectRun.mockRejectedValueOnce(new Error('no CLI found'));
          await expect(h.fires.start(fireId, START)).rejects.toThrow(
            'no CLI found',
          );
        },
      ],
      [
        'main could not cut its worktree',
        'the folder is not a git repository',
        'failed',
        async (fireId: string) => {
          await h.fires.failed(fireId, 'the folder is not a git repository');
        },
      ],
      [
        'Geniro quit while starting it',
        'Geniro stopped while it was starting',
        'failed',
        async (fireId: string) => {
          await db.fireDao.transition(fireId, 'claimed', { state: 'started' });
          vi.setSystemTime(at(13));
          await h.fires.claimDue();
        },
      ],
      [
        'nothing started it in time',
        'Geniro could not start it in time',
        'missed',
        async () => {
          vi.setSystemTime(at(13));
          await h.fires.claimDue();
        },
      ],
    ])('is told to its card when %s', async (_when, reason, state, happen) => {
      const { approved, fire } = await approve();

      await happen(fire.id);

      expect(await db.fireDao.read(fire.id)).toMatchObject({
        state,
        reason,
        runId: null,
      });
      expect(refused.mock.calls).toEqual([
        [approved, expect.objectContaining({ message: reason })],
      ]);
    });

    const cardFor = (
      schedule: Awaited<ReturnType<typeof db.seedSchedule>>,
    ) => ({
      name: schedule.name,
      shown: {
        projectId: project.id,
        prompt: schedule.prompt,
        target: targetOf(schedule),
      },
      cards: [{ runId: 'chat', requestId: 'card' }],
    });

    it.each([
      [
        'a card joins the run its schedule had claimed',
        async () => {
          const schedule = await db.seedSchedule(project.id, dueNoon);
          await h.fires.claimDue();
          await h.fires.runNow(schedule.id, cardFor(schedule));
          return schedule;
        },
      ],
      [
        "the user's own press joins the run a card asked for",
        async () => {
          const schedule = await db.seedSchedule(project.id);
          await h.fires.runNow(schedule.id, cardFor(schedule));
          await h.fires.runNow(schedule.id);
          return schedule;
        },
      ],
    ])(
      'runs the changed schedule, and tells the card why it did not start, when %s',
      async (_how, arrange) => {
        refused.mockReset();
        h.fires.onRunRefused(refused);
        const schedule = await arrange();
        await h.schedules.update(schedule.id, { prompt: 'a new prompt' });
        h.startProjectRun.mockRejectedValueOnce(new Error('no CLI found'));
        const [fire] = await db.firesOf(schedule.id);

        await expect(h.fires.start(fire!.id, START)).rejects.toThrow(
          'no CLI found',
        );

        expect(h.startProjectRun).toHaveBeenCalledWith(
          expect.objectContaining({ prompt: 'a new prompt' }),
        );
        expect(refused.mock.calls).toEqual([
          [
            expect.objectContaining({
              shown: null,
              cards: cardFor(schedule).cards,
            }),
            expect.objectContaining({ message: 'no CLI found' }),
          ],
        ]);
      },
    );

    it('tells no card about a failed start nobody approved on one', async () => {
      const schedule = await db.seedSchedule(project.id);
      refused.mockReset();
      h.fires.onRunRefused(refused);
      const fire = await h.fires.runNow(schedule.id);

      await h.fires.failed(fire.id, 'git failed');

      expect(refused).not.toHaveBeenCalled();
    });
  });

  describe('runNow', () => {
    it('claims a fire for a schedule whose last run is idle', async () => {
      const schedule = await db.seedSchedule(project.id, {
        repeatKind: 'manual',
        repeatTime: null,
      });

      const fire = await h.fires.runNow(schedule.id);

      expect(fire).toMatchObject({ scheduleId: schedule.id, state: 'claimed' });
      const rows = await db.firesOf(schedule.id);
      expect(rows.map((row) => [row.id, row.state])).toEqual([
        [fire.id, 'claimed'],
      ]);
    });

    it('is refused with SCHEDULE_RUN_ACTIVE while the last run works, and records a skipped row', async () => {
      const schedule = await db.seedSchedule(project.id);
      await db.seedRun('busy', { status: 'running' });
      await db.seedFire(schedule.id, { state: 'started', runId: 'busy' });
      vi.setSystemTime(at(12, 0, 15).getTime() + 1000);

      await expect(h.fires.runNow(schedule.id)).rejects.toMatchObject({
        errorCode: 'SCHEDULE_RUN_ACTIVE',
        statusCode: 409,
      });

      const rows = await db.firesOf(schedule.id);
      expect(rows.map((row) => row.state)).toEqual(['started', 'skipped']);
      expect(rows[1]!.reason).toBe('previous run still working');
      expect(h.emitted).toContainEqual({
        scheduleId: schedule.id,
        reason: 'skipped',
      });
    });

    it('answers the fire already claimed instead of claiming another', async () => {
      const schedule = await db.seedSchedule(project.id);
      const waiting = await db.seedFire(schedule.id, { state: 'claimed' });

      const fire = await h.fires.runNow(schedule.id);

      expect(fire.id).toBe(waiting.id);
      expect(await db.firesOf(schedule.id)).toHaveLength(1);
    });

    it('is refused with SCHEDULE_NOT_FOUND for a schedule that does not exist', async () => {
      await expect(h.fires.runNow('nope')).rejects.toMatchObject({
        errorCode: 'SCHEDULE_NOT_FOUND',
      });
    });
  });

  describe('start', () => {
    const claimed = async (
      over: Parameters<typeof db.seedSchedule>[1] = {},
    ) => {
      const schedule = await db.seedSchedule(project.id, over);
      const fire = await db.seedFire(schedule.id, {
        state: 'claimed',
        dueAt: at(11, 58),
      });
      return { schedule, fire };
    };

    it('moves the fire claimed to started, and a second start is refused', async () => {
      const { schedule, fire } = await claimed();

      const wire = await h.fires.start(fire.id, START);

      expect(wire).toMatchObject({
        id: fire.id,
        state: 'started',
        branch: START.branch,
        runId: 'started-run-1',
      });
      expect(await db.fireDao.read(fire.id)).toMatchObject({
        state: 'started',
        branch: START.branch,
        runId: 'started-run-1',
      });
      await expect(h.fires.start(fire.id, START)).rejects.toMatchObject({
        errorCode: 'SCHEDULE_FIRE_TAKEN',
        statusCode: 409,
      });
      expect(h.startProjectRun).toHaveBeenCalledTimes(1);
      expect(h.emitted).toContainEqual({
        scheduleId: schedule.id,
        reason: 'fired',
      });
    });

    it('reads the schedule as starting until the chat is linked', async () => {
      const { schedule, fire } = await claimed();
      const seen: unknown[] = [];
      h.startProjectRun.mockImplementationOnce(async () => {
        seen.push((await h.runs.busyOf(schedule.id)).busy);
        return { runId: 'started-run-1' };
      });

      await h.fires.start(fire.id, START);

      expect(seen).toEqual(['starting']);
      await expect(h.runs.busyOf(schedule.id)).resolves.toMatchObject({
        busy: null,
      });
    });

    it('holds up no other schedule while a server start waits for its code', async () => {
      h.worksElsewhere.mockResolvedValue(true);
      const nightly = await claimed();
      const weekly = await claimed({ name: 'Weekly' });
      const clone = Promise.withResolvers<{ runId: string }>();
      h.startProjectRun.mockImplementationOnce(() => clone.promise);
      const onServer = { ...START, elsewhere: true };
      const slow = h.fires.start(nightly.fire.id, onServer);
      await vi.waitFor(() => expect(h.startProjectRun).toHaveBeenCalledOnce());

      await expect(
        h.fires.start(weekly.fire.id, onServer),
      ).resolves.toMatchObject({ state: 'started' });
      await expect(h.fires.runNow(nightly.schedule.id)).rejects.toMatchObject({
        errorCode: 'SCHEDULE_RUN_ACTIVE',
      });

      vi.setSystemTime(at(12, 30));
      await h.fires.claimDue();
      expect(await db.fireDao.read(nightly.fire.id)).toMatchObject({
        state: 'started',
        runId: null,
      });
      clone.resolve({ runId: 'slow-run' });
      await expect(slow).resolves.toMatchObject({
        state: 'started',
        runId: 'slow-run',
      });
    });

    describe('whose server took the start and never said so', () => {
      const lost = async () => {
        const { schedule, fire } = await claimed({
          nextFireAt: at(9, 0, 16),
        });
        let runId = '';
        h.startProjectRun.mockImplementationOnce(async (input) => {
          ({ runId } = input as { runId: string });
          await db.machineStartDao.save({
            id: runId,
            machineId: 'dev',
            taskId: null,
            worker: 'agent:ada',
            mac: '{}',
            source: '{}',
            unattended: null,
          });
          throw new MachineAnswerLost('Dev server');
        });
        await expect(
          h.fires.start(fire.id, { ...START, branch: null, elsewhere: true }),
        ).resolves.toMatchObject({ state: 'started', runId: null });
        return { schedule, fire, runId };
      };
      const found = async (
        runId: string,
        fireId: string,
        scheduleId: string,
        status: 'running' | 'completed',
      ) => {
        await db.seedRun(runId, {
          status,
          scheduleId,
          scheduleFireId: fireId,
        });
        await db.machineStartDao.forget(runId);
      };

      it('is no skipped run: it holds the schedule, also for a daemon started anew, until its chat is found', async () => {
        const { schedule, fire, runId } = await lost();
        h = buildSchedules(db);

        await h.fires.settleAsked();
        await expect(h.fires.runNow(schedule.id)).rejects.toMatchObject({
          errorCode: 'SCHEDULE_RUN_ACTIVE',
        });
        vi.setSystemTime(at(9, 1, 16));
        expect((await h.fires.claimDue()).fires).toEqual([]);
        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'started',
          runId: null,
        });

        await found(runId, fire.id, schedule.id, 'running');
        await h.fires.settleAsked();

        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'started',
          runId,
          reason: null,
        });
        expect(h.openFound).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ id: runId }),
          'tidy the repo',
        );
        await expect(h.fires.runNow(schedule.id)).rejects.toMatchObject({
          errorCode: 'SCHEDULE_RUN_ACTIVE',
        });
      });

      it('holds the schedule when its chat turns up in the middle of the check', async () => {
        const { schedule, fire, runId } = await lost();
        const getById = db.runDao.getById.bind(db.runDao);
        vi.spyOn(db.runDao, 'getById').mockImplementationOnce(
          async (id, em) => {
            const none = await getById(id, em);
            await found(runId, fire.id, schedule.id, 'running');
            return none;
          },
        );

        await h.fires.settleAsked();

        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'started',
          runId: null,
        });
        await expect(h.fires.runNow(schedule.id)).rejects.toMatchObject({
          errorCode: 'SCHEDULE_RUN_ACTIVE',
        });

        await h.fires.settleAsked();

        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'started',
          runId,
          reason: null,
        });
        await expect(h.fires.runNow(schedule.id)).rejects.toMatchObject({
          errorCode: 'SCHEDULE_RUN_ACTIVE',
        });
      });

      it('opens its chat with the words it was asked with, and the next run with the edited ones', async () => {
        const { schedule, fire, runId } = await lost();
        await h.schedules.update(schedule.id, { prompt: 'write the notes' });
        await found(runId, fire.id, schedule.id, 'running');

        await h.fires.settleAsked();

        expect(h.openFound).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ id: runId }),
          'tidy the repo',
        );
        expect(await db.fireDao.read(fire.id)).toMatchObject({
          runId,
          askedPrompt: null,
        });

        await db.runDao.updateById(
          runId,
          { status: 'completed' },
          db.em.fork(),
        );
        const next = await h.fires.runNow(schedule.id);
        await h.fires.start(next.id, {
          ...START,
          branch: null,
          elsewhere: true,
        });

        expect(h.startProjectRun).toHaveBeenLastCalledWith(
          expect.objectContaining({ prompt: 'write the notes' }),
        );
      });

      it('is done when its chat is found over', async () => {
        const { schedule, fire, runId } = await lost();
        h.settle.onModuleInit();
        await found(runId, fire.id, schedule.id, 'completed');

        await h.fires.settleAsked();

        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'done',
          runId,
          reason: null,
          detail: null,
        });
      });

      it('is skipped alone once the server says it made no chat', async () => {
        const { schedule, fire, runId } = await lost();
        const other = await db.seedFire(schedule.id, { state: 'done' });
        await db.machineStartDao.forget(runId);

        await h.fires.settleAsked();

        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'skipped',
          reason: expect.stringContaining('Dev server stopped answering'),
        });
        expect(await db.fireDao.read(other.id)).toMatchObject({
          state: 'done',
          reason: null,
        });
        await expect(h.fires.runNow(schedule.id)).resolves.toMatchObject({
          state: 'claimed',
        });
      });
    });

    it('refuses a fire that does not exist', async () => {
      await expect(h.fires.start('nope', START)).rejects.toMatchObject({
        errorCode: 'SCHEDULE_FIRE_NOT_FOUND',
      });
    });

    it("starts the run as a scheduled one, with the schedule's own target and approval", async () => {
      const { schedule, fire } = await claimed({
        agentKind: 'claude',
        model: 'opus',
        effort: 'high',
        contextWindow: '1m',
        approval: 'ask',
        configDir: '/cfg',
        modelParameters: '{"speed":"fast"}',
      });

      await h.fires.start(fire.id, {
        ...START,
        startSha: 'abc123',
        startDirty: false,
        replyLanguage: 'de',
      });

      expect(h.startProjectRun).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.id,
          prompt: 'tidy the repo',
          startedBy: 'schedule',
          title: expect.stringMatching(/^Nightly — .+/),
          target: expect.objectContaining({
            agentKind: 'claude',
            teamSlug: null,
            model: 'opus',
            effort: 'high',
            contextWindow: '1m',
            approval: 'ask',
            configDir: '/cfg',
            modelParameters: '{"speed":"fast"}',
          }),
          schedule: {
            scheduleId: schedule.id,
            fireId: fire.id,
            worktree: true,
            firstRow: expect.stringMatching(
              /^Scheduled run of 'Nightly' · .+ · branch geniro\/sched-nightly-20300115-1158$/,
            ),
          },
          startSha: 'abc123',
          startDirty: false,
          replyLanguage: 'de',
        }),
      );
    });

    it.each([
      [true, 'Jan 15, 11:58 AM'],
      [false, 'Jan 15, 11:58'],
    ])(
      "names its time in the chat on the Mac's clock (12-hour: %s)",
      async (twelveHourClock, time) => {
        const { fire } = await claimed();

        await h.fires.start(fire.id, { ...START, twelveHourClock });

        expect(h.startProjectRun).toHaveBeenCalledWith(
          expect.objectContaining({
            title: `Nightly — ${time}`,
            schedule: expect.objectContaining({
              firstRow: expect.stringContaining(` · ${time} · `),
            }),
          }),
        );
      },
    );

    it('runs in the project folder with no worktree when main cut no branch', async () => {
      const { fire } = await claimed();

      await h.fires.start(fire.id, { ...START, branch: null });

      expect(h.startProjectRun).toHaveBeenCalledWith(
        expect.objectContaining({
          schedule: expect.objectContaining({
            worktree: false,
            firstRow: expect.stringMatching(/ · project folder$/),
          }),
        }),
      );
    });

    it('clears the missed marker once a run starts', async () => {
      const { schedule, fire } = await claimed({
        missedDueAt: at(8),
        missedCount: 4,
        missedNotifiedAt: at(9),
      });

      await h.fires.start(fire.id, START);

      expect(await db.scheduleOf(schedule.id)).toMatchObject({
        missedDueAt: null,
        missedCount: 0,
        missedNotifiedAt: null,
      });
    });

    it('marks the fire failed and counts it when the start throws', async () => {
      const { schedule, fire } = await claimed();
      h.startProjectRun.mockRejectedValueOnce(new Error('no worktree'));

      await expect(h.fires.start(fire.id, START)).rejects.toThrow(
        'no worktree',
      );

      expect(await db.fireDao.read(fire.id)).toMatchObject({
        state: 'failed',
        reason: 'no worktree',
        detail: null,
        runId: null,
      });
      expect((await db.scheduleOf(schedule.id)).failureStreak).toBe(1);
      expect(h.emitted).toContainEqual({
        scheduleId: schedule.id,
        reason: 'settled',
      });
    });

    describe('worked by a saved agent', () => {
      let dir: string;
      let agents: AgentLibraryStore;
      const startAgentRun = vi.fn(async (_id: string, _input: unknown) => ({
        id: 'agent-run',
      }));

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'geniro-fires-'));
        startAgentRun.mockClear();
        agents = new AgentLibraryStore({ agentsDir: join(dir, 'agents') });
        const store = new TeamStoreService(
          { teamsDir: join(dir, 'teams') },
          undefined,
          undefined,
          agents,
        );
        const runs = new TaskRunsService(
          db.em,
          {} as never,
          db.projectDao,
          { linkSchedule: async () => undefined } as never,
          {} as never,
          { noteInfo: async () => undefined } as never,
          {} as never,
          { startAgentRun } as never,
          { resolveAutoGroupId: async () => null } as never,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
          { publishUsageSignal: () => undefined } as never,
          new TaskWorkplaceService(
            db.em,
            {} as never,
            db.projectDao,
            {} as never,
            {} as never,
            new TeamOverlayService(store, db.projectDao, db.em),
          ),
          new TeamOverlayService(store, db.projectDao, db.em),
          noMachineActs(),
          {} as never,
        );
        h.startProjectRun.mockImplementation((input) =>
          runs.startProjectRun(input as ProjectRunStart),
        );
        h.worksElsewhere.mockImplementation((named, of) =>
          runs.worksElsewhere(named, of),
        );
      });

      afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
      });

      const fired = async (agent: Partial<SavedAgent>) => {
        const { id } = await agents.create({
          agent: { name: 'Grace', agent: 'claude', approval: 'auto', ...agent },
        });
        await db.projectDao.updateById(
          project.id,
          { agentId: id },
          db.em.fork(),
        );
        const { fire } = await claimed();
        const outcome = await h.fires
          .start(fire.id, {
            branch: null,
            folder: project.folder,
            elsewhere: false,
          })
          .then(
            () => 'started',
            (error: unknown) => (error as BaseException).errorCode,
          );
        return { outcome, fire: (await db.fireDao.read(fire.id))! };
      };

      it.each([
        ['this Mac', 'machine:dev', null],
        ['a server', null, 'machine:dev'],
      ])(
        'hands it out again when its agent was moved to %s meanwhile',
        async (_where, from, to) => {
          await agents.create({
            agent: { name: 'Grace', agent: 'claude', approval: 'auto' },
            location: from,
          });
          await db.projectDao.updateById(
            project.id,
            { agentId: 'grace' },
            db.em.fork(),
          );
          const { fire } = await claimed();
          const [ready] = (await h.fires.claimDue()).fires;
          await agents.save('grace', {
            agent: { name: 'Grace', agent: 'claude', approval: 'auto' },
            location: to,
          });

          await expect(
            h.fires.start(fire.id, {
              branch: from === null ? ready!.branch : null,
              folder: project.folder,
              elsewhere: ready!.elsewhere,
            }),
          ).rejects.toMatchObject({ errorCode: 'SCHEDULE_FIRE_TAKEN' });

          expect(startAgentRun).not.toHaveBeenCalled();
          expect(await db.fireDao.read(fire.id)).toMatchObject({
            state: 'claimed',
            branch: null,
          });
          expect((await h.fires.claimDue()).fires).toMatchObject([
            { fireId: fire.id, elsewhere: to !== null },
          ]);
        },
      );

      it('starts it as a run nobody watches', async () => {
        const { outcome, fire } = await fired({});

        expect(outcome).toBe('started');
        expect(startAgentRun).toHaveBeenCalledExactlyOnceWith(
          'grace',
          expect.objectContaining({ startedUnattended: true }),
        );
        expect(fire.runId).toBe('agent-run');
      });

      it.each([
        [
          'its project was given another folder',
          () =>
            db.projectDao.updateById(
              project.id,
              { folder: '/tmp/geniro-schedules-elsewhere' },
              db.em.fork(),
            ),
        ],
        [
          'it was moved to another project',
          async (scheduleId: string) =>
            h.schedules.update(scheduleId, {
              projectId: (await db.seedProject({ agentId: 'grace' })).id,
            }),
        ],
      ])(
        'starts nothing in the copy cut before %s',
        async (_what, change: (scheduleId: string) => Promise<unknown>) => {
          await agents.create({
            agent: { name: 'Grace', agent: 'claude', approval: 'auto' },
          });
          await db.projectDao.updateById(
            project.id,
            { agentId: 'grace' },
            db.em.fork(),
          );
          const { schedule, fire } = await claimed();
          const { fires } = await h.fires.claimDue();
          await change(schedule.id);

          await expect(
            h.fires.start(fire.id, {
              branch: null,
              folder: fires[0]!.folder,
              elsewhere: false,
            }),
          ).rejects.toMatchObject({
            errorCode: 'RUN_PROJECT_MOVED',
            statusCode: 400,
          });

          expect(startAgentRun).not.toHaveBeenCalled();
          expect(await db.fireDao.read(fire.id)).toMatchObject({
            state: 'failed',
            reason:
              'its project, or the project’s folder, was changed while the run was being prepared',
            runId: null,
          });
          expect(await h.fires.finishedWorktrees([fire.id])).toEqual([fire.id]);
        },
      );
    });

    it('keeps the file and the parser line of a refused start beside its sentence', async () => {
      const { schedule, fire } = await claimed();
      const sentence = 'Project “Web”: team “Dev” settings can’t be read.';
      const detail = '~/overlays/dev/p1.overlay.yaml\nYAML parse error: x';
      h.startProjectRun.mockRejectedValueOnce(
        new BaseException('TEAM_OVERLAY_UNREADABLE', 400, {
          description: sentence,
          fields: [{ name: 'detail', path: 'detail', message: detail }],
        }),
      );

      await expect(h.fires.start(fire.id, START)).rejects.toThrow(sentence);

      expect(await db.fireDao.read(fire.id)).toMatchObject({
        state: 'failed',
        reason: sentence,
        detail,
      });
      const { fires } = await h.fires.page(schedule.id, null, 10);
      expect(fires).toEqual([
        expect.objectContaining({ id: fire.id, reason: sentence, detail }),
      ]);
    });

    it('does not clear the missed marker when the start throws', async () => {
      const { schedule, fire } = await claimed({
        missedDueAt: at(8),
        missedCount: 4,
      });
      h.startProjectRun.mockRejectedValueOnce(new Error('no worktree'));

      await expect(h.fires.start(fire.id, START)).rejects.toThrow();

      expect(await db.scheduleOf(schedule.id)).toMatchObject({
        missedDueAt: at(8),
        missedCount: 4,
      });
    });

    it('keeps why the marked run was missed after a later start fails for another reason', async () => {
      const schedule = await db.seedSchedule(project.id, {
        nextFireAt: at(9, 0, 16),
      });
      vi.setSystemTime(at(11, 55));
      await db.seedFire(schedule.id, { state: 'claimed', dueAt: at(11, 55) });
      vi.setSystemTime(at(12, 6));
      await h.fires.claimDue();
      vi.setSystemTime(at(12, 7));
      const retry = await db.seedFire(schedule.id, {
        state: 'claimed',
        dueAt: at(12, 7),
      });
      h.startProjectRun.mockRejectedValueOnce(new Error('no worktree'));
      await expect(h.fires.start(retry.id, START)).rejects.toThrow();

      const [read] = await h.schedules.list();

      expect(read?.missed).toMatchObject({
        dueAt: at(11, 55).toISOString(),
        reason: 'Geniro could not start it in time',
      });
      expect(read?.lastRun).toMatchObject({
        state: 'failed',
        reason: 'no worktree',
      });
    });

    it('skips a run its server did not answer, however many times, and stays on', async () => {
      const schedule = await db.seedSchedule(project.id);
      h.startProjectRun.mockRejectedValue(unreachable('Dev server'));
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const fire = await db.seedFire(schedule.id, { state: 'claimed' });
        await expect(h.fires.start(fire.id, START)).rejects.toThrow(
          'Dev server is not answering',
        );
        expect(await db.fireDao.read(fire.id)).toMatchObject({
          state: 'skipped',
          reason: expect.stringContaining('Dev server is not answering'),
        });
      }

      expect(await db.scheduleOf(schedule.id)).toMatchObject({
        enabled: true,
        pausedReason: null,
        failureStreak: 0,
      });
    });

    it('pauses the schedule when the third start in a row fails', async () => {
      const schedule = await db.seedSchedule(project.id);
      h.startProjectRun.mockRejectedValue(new Error('no worktree'));
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const fire = await db.seedFire(schedule.id, { state: 'claimed' });
        await expect(h.fires.start(fire.id, START)).rejects.toThrow();
        expect((await db.scheduleOf(schedule.id)).enabled).toBe(attempt < 2);
      }

      expect(await db.scheduleOf(schedule.id)).toMatchObject({
        enabled: false,
        pausedReason: 'failures',
        failureStreak: 3,
        nextFireAt: null,
      });
      expect(h.emitted).toContainEqual({
        scheduleId: schedule.id,
        reason: 'paused',
      });
    });

    it('fails the fire when its schedule was deleted meanwhile', async () => {
      const { schedule, fire } = await claimed();
      await db.scheduleDao.remove(schedule.id);

      await expect(h.fires.start(fire.id, START)).rejects.toMatchObject({
        errorCode: 'SCHEDULE_NOT_FOUND',
      });

      expect(await db.fireDao.read(fire.id)).toMatchObject({ state: 'failed' });
      expect(h.startProjectRun).not.toHaveBeenCalled();
    });
  });

  describe('failed', () => {
    it('fails a claimed fire and counts it once', async () => {
      const schedule = await db.seedSchedule(project.id);
      const fire = await db.seedFire(schedule.id, { state: 'claimed' });

      await h.fires.failed(fire.id, 'git failed');
      await h.fires.failed(fire.id, 'git failed');

      expect(await db.fireDao.read(fire.id)).toMatchObject({
        state: 'failed',
        reason: 'git failed',
      });
      expect((await db.scheduleOf(schedule.id)).failureStreak).toBe(1);
    });
  });

  describe('page', () => {
    it('says a fire opened a chat only when the chat is gone, never for one that opened none', async () => {
      const schedule = await db.seedSchedule(project.id);
      const neverStarted = await db.seedFire(schedule.id, {
        state: 'failed',
        reason: 'git failed',
        dueAt: at(11, 1),
      });
      const notLinkedYet = await db.seedFire(schedule.id, {
        state: 'started',
        runId: null,
        dueAt: at(11, 2),
      });
      await db.seedRun('live-run');
      const live = await db.seedFire(schedule.id, {
        state: 'done',
        runId: 'live-run',
        dueAt: at(11, 3),
      });
      const deleted = await db.seedFire(schedule.id, {
        state: 'failed',
        runId: 'deleted-run',
        dueAt: at(11, 4),
      });

      const { fires } = await h.fires.page(schedule.id, null, 10);

      expect(
        Object.fromEntries(
          fires.map((fire) => [fire.id, [fire.runId, fire.chatDeleted]]),
        ),
      ).toEqual({
        [neverStarted.id]: [null, false],
        [notLinkedYet.id]: [null, false],
        [live.id]: ['live-run', false],
        [deleted.id]: [null, true],
      });
    });
  });

  describe('finishedWorktrees', () => {
    it('reports a fire finished once it is not claimed and has no live chat', async () => {
      const schedule = await db.seedSchedule(project.id);
      const claimed = await db.seedFire(schedule.id, { state: 'claimed' });
      const starting = await db.seedFire(schedule.id, {
        state: 'started',
        runId: null,
      });
      const failed = await db.seedFire(schedule.id, { state: 'failed' });
      const skipped = await db.seedFire(schedule.id, { state: 'skipped' });
      await db.seedRun('archived', { archivedAt: at(10) });
      const archivedRun = await db.seedFire(schedule.id, {
        state: 'started',
        runId: 'archived',
      });
      const goneRun = await db.seedFire(schedule.id, {
        state: 'done',
        runId: 'deleted',
      });
      await db.seedRun('live', { status: 'running' });
      const liveRun = await db.seedFire(schedule.id, {
        state: 'started',
        runId: 'live',
      });
      await db.seedRun('settled');
      const settledRun = await db.seedFire(schedule.id, {
        state: 'done',
        runId: 'settled',
      });

      const finished = await h.fires.finishedWorktrees([
        claimed.id,
        starting.id,
        failed.id,
        skipped.id,
        archivedRun.id,
        goneRun.id,
        liveRun.id,
        settledRun.id,
        'unknown-fire',
      ]);

      expect(finished.sort()).toEqual(
        [failed.id, skipped.id, archivedRun.id, goneRun.id].sort(),
      );
    });
  });
  describe('after a start', () => {
    it('links the run even when the run settled before its start returned', async () => {
      const schedule = await db.seedSchedule(project.id, {
        repeatKind: 'manual',
        nextFireAt: null,
      });
      const fire = await h.fires.runNow(schedule.id);
      h.startProjectRun.mockImplementationOnce(async () => {
        await db.fireDao.transition(fire.id, 'started', {
          state: 'failed',
          reason: null,
        });
        return { runId: 'quick-run' };
      });

      await h.fires.start(fire.id, START);

      const [row] = await db.firesOf(schedule.id);
      expect(row).toMatchObject({ state: 'failed', runId: 'quick-run' });
    });

    it('fails a start the daemon never finished once the grace has passed, without counting it', async () => {
      const schedule = await db.seedSchedule(project.id, {
        repeatKind: 'manual',
        nextFireAt: null,
      });
      const fire = await db.seedFire(schedule.id, {
        state: 'started',
        runId: null,
        dueAt: at(11, 50),
      });
      vi.setSystemTime(at(12, 11));

      await h.fires.claimDue();

      const [row] = await db.firesOf(schedule.id);
      expect(row).toMatchObject({ id: fire.id, state: 'failed' });
      expect((await db.scheduleOf(schedule.id)).failureStreak).toBe(0);
      expect(await h.fires.finishedWorktrees([fire.id])).toEqual([fire.id]);
    });

    it('counts a claimed fire that went stale into a missed streak already standing', async () => {
      const schedule = await db.seedSchedule(project.id, {
        repeatKind: 'manual',
        nextFireAt: null,
        missedDueAt: at(9),
        missedCount: 2,
      });
      await db.seedFire(schedule.id, { state: 'claimed', dueAt: at(11, 40) });
      vi.setSystemTime(at(12, 11));

      await h.fires.claimDue();

      expect((await db.scheduleOf(schedule.id)).missedCount).toBe(3);
    });
  });
});
