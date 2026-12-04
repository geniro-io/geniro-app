import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DeferredCardResponder } from '../../agents/chat.types';
import type { ChatService } from '../../agents/services/chat.service';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { schedulesDb } from '../__tests__/schedules-db';
import type { ScheduleRepeat } from '../schedules.types';
import { ScheduleEventBus } from './schedule-events.bus';
import {
  type ScheduleProposalRequest,
  ScheduleProposalsService,
} from './schedule-proposals.service';
import { SchedulesService } from './schedules.service';

const daily: ScheduleRepeat = {
  kind: 'daily',
  time: '09:00',
  date: null,
  weekday: null,
  everyHours: null,
};

describe('ScheduleProposalsService (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let schedules: SchedulesService;
  let service: ScheduleProposalsService;
  let projectId: string;
  let respond: DeferredCardResponder | null;
  const raiseOwnedCard = vi.fn();
  const deliverOwnedCardVerdict = vi.fn();

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2030, 0, 15, 12));
    db = await schedulesDb();
    schedules = new SchedulesService(
      db.em,
      db.scheduleDao,
      db.fireDao,
      db.projectDao,
      db.runDao,
      new ProjectEventBus(),
      new ScheduleEventBus(),
    );
    respond = null;
    raiseOwnedCard.mockReset();
    raiseOwnedCard.mockImplementation(
      async (
        _runId: string,
        _requestId: string,
        _card: unknown,
        answer: DeferredCardResponder,
      ) => {
        respond = answer;
      },
    );
    deliverOwnedCardVerdict.mockReset();
    deliverOwnedCardVerdict.mockResolvedValue(undefined);
    service = new ScheduleProposalsService(
      db.em,
      schedules,
      { raiseOwnedCard, deliverOwnedCardVerdict } as unknown as ChatService,
      db.runDao,
      db.projectDao,
    );
    projectId = (await db.seedProject({ name: 'Board' })).id;
    await db.seedRun('chat-1', { projectId, approval: 'auto' });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.orm.close(true);
  });

  const create = (
    over: Partial<ScheduleProposalRequest> = {},
  ): ScheduleProposalRequest => ({
    action: 'create',
    name: 'Nightly',
    prompt: 'tidy the repo',
    repeat: daily,
    ...over,
  });

  const press = async (allow: boolean, note?: string) => {
    respond?.(allow, note);
    await vi.waitFor(() => expect(deliverOwnedCardVerdict).toHaveBeenCalled());
  };

  describe('list', () => {
    it("answers the chat's project's schedules by default and every project's with none", async () => {
      const other = (await db.seedProject({ name: 'Other' })).id;
      await db.seedSchedule(projectId, { name: 'Mine' });
      await db.seedSchedule(other, { name: 'Theirs' });
      await db.seedRun('loose');

      const own = await service.list('chat-1');
      const all = await service.list('loose');
      const named = await service.list('loose', 'other');

      expect(own).toMatchObject({ status: 'listed', scope: 'project Board' });
      expect(
        own.status === 'listed' && own.schedules.map((s) => s.schedule.name),
      ).toEqual(['Mine']);
      expect(all.status === 'listed' && all.schedules).toHaveLength(2);
      expect(
        named.status === 'listed' && named.schedules.map((s) => s.projectName),
      ).toEqual(['Other']);
    });

    it('refuses a project nobody has', async () => {
      expect(await service.list('chat-1', 'nope')).toMatchObject({
        status: 'refused',
        code: 'PROJECT_NOT_FOUND',
      });
    });
  });

  describe('propose', () => {
    it('raises one owned card with the contract shape and creates nothing yet', async () => {
      const outcome = await service.propose('chat-1', create());

      expect(outcome.status).toBe('shown');
      expect(raiseOwnedCard).toHaveBeenCalledOnce();
      const [runId, , card] = raiseOwnedCard.mock.calls[0]!;
      expect(runId).toBe('chat-1');
      expect(card).toEqual({
        toolName: 'propose_schedule',
        input: {
          action: 'create',
          scheduleId: null,
          projectId,
          projectName: 'Board',
          proposed: {
            name: 'Nightly',
            prompt: 'tidy the repo',
            repeat: daily,
            target: expect.objectContaining({
              approval: 'auto',
              agentKind: null,
            }),
            enabled: true,
          },
          before: null,
        },
      });
      expect(await schedules.list()).toEqual([]);
    });

    it('creates on Approve and tells the agent the schedule id', async () => {
      await service.propose('chat-1', create());
      await press(true);

      const [saved] = await schedules.list();
      expect(saved).toMatchObject({ name: 'Nightly', enabled: true });
      const [runId, , allow, message] = deliverOwnedCardVerdict.mock.calls[0]!;
      expect([runId, allow]).toEqual(['chat-1', true]);
      expect(message).toContain(saved!.id);
    });

    it('changes nothing on Reject and passes the note on', async () => {
      await service.propose('chat-1', create());
      await press(false, 'not now');

      expect(await schedules.list()).toEqual([]);
      const [, , allow, message] = deliverOwnedCardVerdict.mock.calls[0]!;
      expect(allow).toBe(false);
      expect(message).toContain('declined');
      expect(message).toContain('not now');
    });

    it('shows an update beside the schedule as it stands and applies it', async () => {
      const row = await db.seedSchedule(projectId, { name: 'Old' });

      await service.propose('chat-1', {
        action: 'update',
        scheduleId: row.id,
        name: 'New',
        approval: 'ask',
      });

      const card = raiseOwnedCard.mock.calls[0]![2].input;
      expect(card).toMatchObject({
        action: 'update',
        scheduleId: row.id,
        before: { name: 'Old' },
        proposed: { name: 'New', target: { approval: 'ask' } },
      });
      expect((await schedules.read(row.id)).name).toBe('Old');
      await press(true);
      expect(await schedules.read(row.id)).toMatchObject({
        name: 'New',
        target: { approval: 'ask' },
      });
    });

    it('pauses and resumes through the schedule', async () => {
      const row = await db.seedSchedule(projectId, {
        enabled: true,
        nextFireAt: new Date(2030, 0, 16, 9),
      });

      await service.propose('chat-1', { action: 'pause', scheduleId: row.id });
      await press(true);
      expect(await schedules.read(row.id)).toMatchObject({
        enabled: false,
        nextFireAt: null,
      });

      deliverOwnedCardVerdict.mockClear();
      await service.propose('chat-1', { action: 'resume', scheduleId: row.id });
      await press(true);
      expect((await schedules.read(row.id)).enabled).toBe(true);
    });

    it('records the Approve press as approved but not applied, and tells the agent why', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', {
        action: 'update',
        scheduleId: row.id,
        name: 'Renamed',
      });
      await schedules.remove(row.id);

      await press(true);

      const [, , allow, message, answer, outcome] =
        deliverOwnedCardVerdict.mock.calls[0]!;
      expect(allow).toBe(true);
      expect(message).toContain('could not be applied');
      expect(answer).toContain(row.id);
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'write-failed' });
    });

    it('raises the card whatever the chat approval mode is', async () => {
      await db.seedRun('ask-chat', { projectId, approval: 'ask' });

      expect((await service.propose('chat-1', create())).status).toBe('shown');
      expect((await service.propose('ask-chat', create())).status).toBe(
        'shown',
      );
      expect(raiseOwnedCard).toHaveBeenCalledTimes(2);
    });

    it.each([
      [
        'a one-off in the past',
        create({
          repeat: { ...daily, kind: 'once', date: '2020-01-01', time: '09:00' },
        }),
        'past',
      ],
      [
        'an hourly repeat every 0 hours',
        create({ repeat: { ...daily, kind: 'hourly', everyHours: 0 } }),
        'everyHours',
      ],
      ['no name', create({ name: undefined }), 'name'],
      ['no project', create({ project: 'missing' }), 'missing'],
      [
        'an agent and a team together',
        create({ agent: 'claude', team: 'crew' }),
        'not both',
      ],
    ])('refuses %s before any card', async (_label, request, mention) => {
      const outcome = await service.propose('chat-1', request);

      expect(outcome).toMatchObject({ status: 'refused' });
      expect(JSON.stringify(outcome)).toContain(mention);
      expect(raiseOwnedCard).not.toHaveBeenCalled();
      expect(await schedules.list()).toEqual([]);
    });

    it('refuses a pause of a schedule already paused and an update changing nothing', async () => {
      const row = await db.seedSchedule(projectId, { enabled: false });

      expect(
        await service.propose('chat-1', {
          action: 'pause',
          scheduleId: row.id,
        }),
      ).toMatchObject({ status: 'refused' });
      expect(
        await service.propose('chat-1', {
          action: 'update',
          scheduleId: row.id,
        }),
      ).toMatchObject({ status: 'refused' });
      expect(raiseOwnedCard).not.toHaveBeenCalled();
    });

    it('answers that the card cannot be shown on an archived chat', async () => {
      await db.seedRun('old', { projectId, archivedAt: new Date() });
      expect(await service.propose('old', create())).toMatchObject({
        status: 'refused',
        code: 'CARD_NOT_SHOWN',
      });

      raiseOwnedCard.mockRejectedValueOnce(
        new ConflictException('RUN_ARCHIVED', 'this chat is archived'),
      );
      expect(await service.propose('chat-1', create())).toMatchObject({
        status: 'refused',
        code: 'CARD_NOT_SHOWN',
      });
    });

    it('is only for a chat, never a team run', async () => {
      await db.seedRun('team-run', { projectId, teamId: 'crew' });
      expect(await service.propose('team-run', create())).toMatchObject({
        status: 'refused',
        code: 'NOT_A_CHAT',
      });
    });
  });
});
