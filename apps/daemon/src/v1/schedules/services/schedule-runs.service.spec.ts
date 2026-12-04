import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { schedulesDb } from '../__tests__/schedules-db';
import { buildSchedules } from '../__tests__/schedules-harness';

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

  it('archives only the settled, idle, seen chats past the newest five', async () => {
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

  it('keeps going when one archive fails', async () => {
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']) {
      await chat(id);
    }
    h.archive.mockRejectedValueOnce(new Error('busy'));

    await h.runs.archiveBeyondKept(scheduleId);

    expect(h.archive.mock.calls.map(([id]) => id).sort()).toEqual(['r1', 'r2']);
  });
});
