import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import type { DeferredCardResponder } from '../../agents/chat.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import type { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import type { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { ProjectInstructionsChangeService } from '../../agents/services/project-instructions-change.service';
import { HomeAsks } from '../../machines/services/home-asks.service';
import { HomeCards } from '../../machines/services/home-cards.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { RunHomes } from '../../machines/services/run-homes.registry';
import type { StageWakeService } from '../../teams/services/stage-wake.service';
import { TeamCardsService } from '../../teams/services/team-cards.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { schedulesDb } from '../__tests__/schedules-db';
import { buildSchedules } from '../__tests__/schedules-harness';
import type { StartScheduleFireInput } from '../dto/schedules.dto';
import type { ScheduleRepeat } from '../schedules.types';
import {
  type ScheduleProposalRequest,
  ScheduleProposalsService,
} from './schedule-proposals.service';
import type { SchedulesService } from './schedules.service';

const daily: ScheduleRepeat = {
  kind: 'daily',
  time: '09:00',
  date: null,
  weekday: null,
  everyHours: null,
};

const START: StartScheduleFireInput = {
  branch: null,
  folder: '/tmp/geniro-schedules-repo',
  elsewhere: false,
};

describe('ScheduleProposalsService (in-memory sqlite)', () => {
  let db: Awaited<ReturnType<typeof schedulesDb>>;
  let built: ReturnType<typeof buildSchedules>;
  let schedules: SchedulesService;
  let approvals: ApprovalRegistry;
  let service: ScheduleProposalsService;
  let projectId: string;
  let respond: DeferredCardResponder | null;
  const raiseOwnedCard = vi.fn();
  const deliverOwnedCardVerdict = vi.fn();
  const retireOwnedCard = vi.fn();
  const isArchived = vi.fn();
  const wakeLead = vi.fn();

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2030, 0, 15, 12));
    db = await schedulesDb();
    built = buildSchedules(db);
    schedules = built.schedules;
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
    retireOwnedCard.mockReset();
    retireOwnedCard.mockResolvedValue(undefined);
    isArchived.mockReset();
    isArchived.mockResolvedValue(false);
    wakeLead.mockReset();
    wakeLead.mockResolvedValue(true);
    const chats = {
      raiseOwnedCard,
      deliverOwnedCardVerdict,
      retireOwnedCard,
      isArchived,
    } as unknown as ChatService;
    approvals = new ApprovalRegistry();
    let seq = 0;
    const teamCards = new TeamCardsService(
      db.em,
      db.runDao,
      db.itemDao,
      {
        reserve: async () => (seq += 1),
        settle: () => undefined,
      } as unknown as ItemSeqAllocator,
      { inCallOf: async () => '' } as unknown as ItemCallIndexService,
      new AgentEventBus(),
      approvals,
      chats,
      {
        currentLead: async () => 'lead',
        announceAwaiting: () => undefined,
      } as unknown as TeamExecutorService,
      { wakeLead } as unknown as StageWakeService,
      {} as unknown as ProjectInstructionsChangeService,
    );
    service = new ScheduleProposalsService(
      db.em,
      schedules,
      chats,
      db.runDao,
      db.projectDao,
      built.fires,
      teamCards,
      profileOwning('own', db.runDao),
      new MachineActs(new MachineRuns()),
      new HomeCards(new HomeAsks(new RunHomes(db.em))),
    );
    projectId = (await db.seedProject({ name: 'Board' })).id;
    await db.seedRun('chat-1', {
      projectId,
      approval: 'auto',
      profileId: 'own',
    });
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
        'name one to run it',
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

    it('takes the card back when the chat is archived while it is raised', async () => {
      isArchived.mockResolvedValue(true);

      expect(await service.propose('chat-1', create())).toMatchObject({
        status: 'refused',
        code: 'CARD_NOT_SHOWN',
      });
      expect(retireOwnedCard).toHaveBeenCalledWith(
        'chat-1',
        raiseOwnedCard.mock.calls[0]![1],
        'propose_schedule',
      );
    });
  });

  describe('a delete', () => {
    it('keeps the schedule until the press, then removes it and leaves its chats and history', async () => {
      const row = await db.seedSchedule(projectId, { name: 'Weekly' });
      await db.seedRun('past');
      await db.seedFire(row.id, { runId: 'past' });

      await service.propose('chat-1', { action: 'delete', scheduleId: row.id });

      const card = raiseOwnedCard.mock.calls[0]![2].input;
      expect(card).toMatchObject({
        action: 'delete',
        scheduleId: row.id,
        projectName: 'Board',
        proposed: { name: 'Weekly', prompt: 'tidy the repo' },
      });
      expect(card.before).toEqual(card.proposed);
      expect(await schedules.list()).toHaveLength(1);

      await press(true);

      expect(await schedules.list()).toEqual([]);
      expect(await db.firesOf(row.id)).toHaveLength(1);
      expect(await db.runDao.getById('past')).toMatchObject({
        archivedAt: null,
      });
      expect(deliverOwnedCardVerdict.mock.calls[0]![3]).toBe(
        'The user approved your delete proposal for the schedule "Weekly": it was deleted. Its past chats and branches stay.',
      );
    });

    it('removes nothing on Keep', async () => {
      const row = await db.seedSchedule(projectId, { name: 'Weekly' });
      await service.propose('chat-1', { action: 'delete', scheduleId: row.id });

      await press(false);

      expect(await schedules.read(row.id)).toMatchObject({ name: 'Weekly' });
      expect(deliverOwnedCardVerdict.mock.calls[0]![3]).toBe(
        'The user declined your delete proposal for the schedule "Weekly". Nothing changed.',
      );
    });

    it('says a schedule deleted meanwhile was not applied', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', { action: 'delete', scheduleId: row.id });
      await schedules.remove(row.id);

      await press(true);

      const [, , allow, message, , outcome] =
        deliverOwnedCardVerdict.mock.calls[0]!;
      expect(allow).toBe(true);
      expect(message).toContain('could not be applied');
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'write-failed' });
    });
  });

  describe('a run now', () => {
    it('claims one run on the press and none before, even on a paused schedule', async () => {
      const row = await db.seedSchedule(projectId, {
        name: 'Weekly',
        enabled: false,
      });

      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      expect(await db.firesOf(row.id)).toEqual([]);
      await press(true);

      expect((await db.firesOf(row.id)).map((fire) => fire.state)).toEqual([
        'claimed',
      ]);
      expect((await schedules.read(row.id)).enabled).toBe(false);
      expect(deliverOwnedCardVerdict.mock.calls[0]![3]).toBe(
        'The user approved your run_now proposal for the schedule "Weekly": a run was requested and opens as a new chat within about 20 seconds; list_schedules says how it went. Next scheduled run: none.',
      );
    });

    it('starts nothing on Reject', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });

      await press(false);

      expect(await db.firesOf(row.id)).toEqual([]);
    });

    it('names the next scheduled run, which it does not move', async () => {
      const next = new Date(2030, 0, 16, 9);
      const row = await db.seedSchedule(projectId, {
        enabled: true,
        nextFireAt: next,
      });
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });

      await press(true);

      expect(deliverOwnedCardVerdict.mock.calls[0]![3]).toContain(
        `Next scheduled run: ${next.toISOString()}.`,
      );
      expect((await schedules.read(row.id)).nextFireAt).toBe(
        next.toISOString(),
      );
    });

    it.each([
      ['starting', 'claimed', 'its run is already starting'],
      ['working', 'started', 'its last run is still working'],
      ['waiting', 'started', 'its last run is waiting for the user'],
    ] as const)(
      'is refused with no card while the schedule is %s',
      async (busy, state, reason) => {
        const row = await db.seedSchedule(projectId);
        await db.seedRun('last', { status: 'running' });
        await db.seedFire(row.id, {
          state,
          runId: busy === 'starting' ? null : 'last',
        });
        if (busy === 'waiting') {
          built.approvalRuns.add('last');
        }

        expect(
          await service.propose('chat-1', {
            action: 'run_now',
            scheduleId: row.id,
          }),
        ).toEqual({
          status: 'refused',
          code: 'SCHEDULE_RUN_ACTIVE',
          message: reason,
        });
        expect(raiseOwnedCard).not.toHaveBeenCalled();
      },
    );

    it('starts no run when the schedule turned busy before the press', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      await db.seedRun('last', { status: 'running' });
      await db.seedFire(row.id, { state: 'started', runId: 'last' });

      await press(true);

      const [, , , message, answer, outcome] =
        deliverOwnedCardVerdict.mock.calls[0]!;
      expect(message).toContain('but it was not started: ');
      expect(message).not.toContain('Nothing changed');
      expect(answer).toContain('still working');
      expect(outcome).toEqual({ kind: 'not-saved', cause: 'write-failed' });
      expect((await db.firesOf(row.id)).map((fire) => fire.state)).toEqual([
        'started',
        'skipped',
      ]);
    });

    it('counts a run claimed before the press as the one asked for', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      await built.fires.runNow(row.id);

      await press(true);

      expect(await db.firesOf(row.id)).toHaveLength(1);
      expect(deliverOwnedCardVerdict.mock.calls[0]![3]).toContain(
        'a run was requested',
      );
    });
  });

  describe('a schedule changed after its card was shown', () => {
    const changes = [
      ['prompt', { prompt: 'delete the repo' }],
      ['approval', { target: { approval: 'auto' } }],
      ['model settings', { target: { modelParameters: { fast: 'true' } } }],
    ] as const;
    const refusal =
      'its prompt or run settings changed after the card was shown';

    it.each(changes)(
      'starts no run when its %s changed before the press',
      async (_what, change) => {
        const row = await db.seedSchedule(projectId, {
          name: 'Weekly',
          approval: 'ask',
        });
        await service.propose('chat-1', {
          action: 'run_now',
          scheduleId: row.id,
        });
        await schedules.update(row.id, change);

        await press(true);

        expect(await db.firesOf(row.id)).toEqual([]);
        expect(deliverOwnedCardVerdict.mock.calls).toEqual([
          [
            'chat-1',
            expect.any(String),
            true,
            `The user approved your run_now proposal for the schedule "Weekly", but it was not started: ${refusal}. Read it again with list_schedules and raise a new card if this is still wanted.`,
            refusal,
            { kind: 'not-saved', cause: 'write-failed' },
          ],
        ]);
      },
    );

    it('deletes nothing the card did not show', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', { action: 'delete', scheduleId: row.id });
      await schedules.update(row.id, { prompt: 'a new prompt' });

      await press(true);

      expect((await schedules.read(row.id)).prompt).toBe('a new prompt');
      expect(deliverOwnedCardVerdict.mock.calls[0]!.slice(4)).toEqual([
        refusal,
        { kind: 'not-saved', cause: 'write-failed' },
      ]);
    });

    it('keeps an edit saved while the approved delete is under way', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', { action: 'delete', scheduleId: row.id });
      const remove = db.scheduleDao.remove.bind(db.scheduleDao);
      vi.spyOn(db.scheduleDao, 'remove').mockImplementationOnce(
        async (...args) => {
          await schedules.update(row.id, { prompt: 'saved meanwhile' });
          return remove(...args);
        },
      );

      await press(true);

      expect((await schedules.read(row.id)).prompt).toBe('saved meanwhile');
      expect(deliverOwnedCardVerdict.mock.calls[0]!.slice(4)).toEqual([
        refusal,
        { kind: 'not-saved', cause: 'write-failed' },
      ]);
    });

    it('tells the card when the schedule was deleted after the press', async () => {
      const row = await db.seedSchedule(projectId, { name: 'Weekly' });
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      await press(true);
      await schedules.remove(row.id);

      await built.fires.claimDue();

      await vi.waitFor(() =>
        expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(2),
      );
      expect(deliverOwnedCardVerdict.mock.calls[1]!.slice(2)).toEqual([
        true,
        'The user approved your run_now proposal for the schedule "Weekly", but it was not started: its schedule or project was deleted.',
        'its schedule or project was deleted',
        { kind: 'not-saved', cause: 'write-failed' },
      ]);
    });

    it('tells its own thread, and never one copied from another profile, that the run cannot start', async () => {
      await db.seedRun('copied', { projectId, profileId: 'another' });
      const row = await db.seedSchedule(projectId, { name: 'Weekly' });
      for (const runId of ['copied', 'chat-1']) {
        await service.propose(runId, { action: 'run_now', scheduleId: row.id });
      }
      for (const [
        index,
        [, , , answer],
      ] of raiseOwnedCard.mock.calls.entries()) {
        (answer as DeferredCardResponder)(true);
        await vi.waitFor(() =>
          expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(index + 1),
        );
      }
      const [fire] = await db.firesOf(row.id);
      built.startProjectRun.mockRejectedValueOnce(new Error('no CLI found'));

      await expect(built.fires.start(fire!.id, START)).rejects.toThrow(
        'no CLI found',
      );

      await vi.waitFor(() =>
        expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(3),
      );
      expect(
        deliverOwnedCardVerdict.mock.calls
          .slice(2)
          .map((call) => String(call[0])),
      ).toEqual(['chat-1']);
    });

    it('closes the card as not applied when the run cannot start', async () => {
      const row = await db.seedSchedule(projectId, { name: 'Weekly' });
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      await press(true);
      const [fire] = await db.firesOf(row.id);
      built.startProjectRun.mockRejectedValueOnce(new Error('no CLI found'));

      await expect(built.fires.start(fire!.id, START)).rejects.toThrow(
        'no CLI found',
      );

      await vi.waitFor(() =>
        expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(2),
      );
      expect(deliverOwnedCardVerdict.mock.calls[1]!.slice(2)).toEqual([
        true,
        'The user approved your run_now proposal for the schedule "Weekly", but it was not started: no CLI found.',
        'no CLI found',
        { kind: 'not-saved', cause: 'write-failed' },
      ]);
    });

    it.each(changes)(
      'starts no run when its %s changed between the press and the start, and closes the card as not applied',
      async (_what, change) => {
        const row = await db.seedSchedule(projectId, {
          name: 'Weekly',
          approval: 'ask',
        });
        await service.propose('chat-1', {
          action: 'run_now',
          scheduleId: row.id,
        });
        await press(true);
        const [fire] = await db.firesOf(row.id);
        await schedules.update(row.id, change);

        await expect(built.fires.start(fire!.id, START)).rejects.toMatchObject({
          errorCode: 'SCHEDULE_CHANGED',
        });

        expect(built.startProjectRun).not.toHaveBeenCalled();
        expect(await db.firesOf(row.id)).toMatchObject([
          { state: 'skipped', reason: refusal, runId: null },
        ]);
        await vi.waitFor(() =>
          expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(2),
        );
        const [requested, lapsed] = deliverOwnedCardVerdict.mock.calls;
        expect(lapsed!.slice(0, 3)).toEqual(requested!.slice(0, 3));
        expect(lapsed![3]).toContain(`it was not started: ${refusal}`);
        expect(lapsed!.slice(4)).toEqual([
          refusal,
          { kind: 'not-saved', cause: 'write-failed' },
        ]);
      },
    );

    it('closes every card that asked for the same run', async () => {
      const row = await db.seedSchedule(projectId);
      const responders: DeferredCardResponder[] = [];
      for (let card = 0; card < 2; card += 1) {
        await service.propose('chat-1', {
          action: 'run_now',
          scheduleId: row.id,
        });
        responders.push(respond!);
      }
      for (const [index, answer] of responders.entries()) {
        answer(true);
        await vi.waitFor(() =>
          expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(index + 1),
        );
      }
      const [fire] = await db.firesOf(row.id);
      await schedules.update(row.id, { prompt: 'a new prompt' });

      await built.fires.start(fire!.id, START).catch(() => undefined);

      await vi.waitFor(() =>
        expect(deliverOwnedCardVerdict).toHaveBeenCalledTimes(4),
      );
      const cards = deliverOwnedCardVerdict.mock.calls.map(
        (call) => call[1] as string,
      );
      expect(cards.slice(2)).toEqual(cards.slice(0, 2));
    });

    it('runs what the card showed when only the name and the repeat changed', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      await schedules.update(row.id, { name: 'Renamed' });
      await press(true);
      await schedules.update(row.id, { repeat: { ...daily, time: '10:00' } });
      const [fire] = await db.firesOf(row.id);

      await built.fires.start(fire!.id, START);

      expect(built.startProjectRun).toHaveBeenCalledWith(
        expect.objectContaining({ prompt: 'tidy the repo' }),
      );
      expect(deliverOwnedCardVerdict).toHaveBeenCalledOnce();
    });

    it("runs the schedule as it stands once the user's own Run now joins the approved run", async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('chat-1', {
        action: 'run_now',
        scheduleId: row.id,
      });
      await press(true);
      await schedules.update(row.id, { prompt: 'a new prompt' });
      const fire = await built.fires.runNow(row.id);

      await built.fires.start(fire.id, START);

      expect(built.startProjectRun).toHaveBeenCalledWith(
        expect.objectContaining({ prompt: 'a new prompt' }),
      );
    });
  });

  it.each(['delete', 'run_now'] as const)(
    'takes only the schedule id for %s',
    async (action) => {
      const row = await db.seedSchedule(projectId);

      for (const request of [
        { action },
        { action, scheduleId: row.id, name: 'Other' },
        { action, scheduleId: row.id, project: 'Board' },
      ]) {
        expect(await service.propose('chat-1', request)).toMatchObject({
          status: 'refused',
          code: 'SCHEDULE_INVALID',
        });
      }
      expect(
        await service.propose('chat-1', { action, scheduleId: 'gone' }),
      ).toMatchObject({ status: 'refused', code: 'SCHEDULE_NOT_FOUND' });
      expect(raiseOwnedCard).not.toHaveBeenCalled();
      expect(await schedules.list()).toHaveLength(1);
      expect(await db.firesOf(row.id)).toEqual([]);
    },
  );

  describe('readOne', () => {
    it('answers one schedule of any project with its whole prompt', async () => {
      const other = (await db.seedProject({ name: 'Other' })).id;
      const prompt = 'x'.repeat(20_000);
      const row = await db.seedSchedule(other, { prompt });

      expect(await service.readOne(row.id)).toMatchObject({
        status: 'read',
        projectName: 'Other',
        schedule: { id: row.id, prompt },
      });
      expect(await service.readOne('gone')).toMatchObject({
        status: 'refused',
        code: 'SCHEDULE_NOT_FOUND',
      });
    });
  });

  describe('in a team run', () => {
    beforeEach(async () => {
      await db.seedRun('team-run', { projectId, teamId: 'crew' });
    });

    const cardIds = (): string[] =>
      approvals.listByRun('team-run').map((entry) => entry.requestId);

    const rows = async (kind: string): Promise<Record<string, unknown>[]> =>
      (await db.itemDao.getByRun('team-run'))
        .filter((item) => item.kind === kind)
        .map((item) => JSON.parse(item.payload) as Record<string, unknown>);

    const wokenWith = async (count: number): Promise<string[]> => {
      await vi.waitFor(() => expect(wakeLead).toHaveBeenCalledTimes(count));
      return wakeLead.mock.calls.map((call) => String(call[3]));
    };

    it('stands its card with the lead, changes only the named field on Approve and tells the lead', async () => {
      const row = await db.seedSchedule(projectId, {
        name: 'Daily update',
        enabled: false,
      });

      expect(
        await service.propose('team-run', {
          action: 'update',
          scheduleId: row.id,
          prompt: 'read the knowledge document',
        }),
      ).toMatchObject({ status: 'shown' });

      expect(raiseOwnedCard).not.toHaveBeenCalled();
      expect(await rows('approval_request')).toMatchObject([
        {
          nodeId: 'lead',
          toolName: 'propose_schedule',
          input: {
            before: { prompt: 'tidy the repo' },
            proposed: { prompt: 'read the knowledge document' },
          },
        },
      ]);
      expect((await schedules.read(row.id)).prompt).toBe('tidy the repo');

      approvals.resolve('team-run', cardIds()[0]!, true);

      expect(await wokenWith(1)).toEqual([
        expect.stringContaining('it was changed'),
      ]);
      expect(await schedules.read(row.id)).toMatchObject({
        name: 'Daily update',
        prompt: 'read the knowledge document',
        enabled: false,
      });
      expect(await rows('approval_verdict')).toMatchObject([{ allow: true }]);
      expect(deliverOwnedCardVerdict).not.toHaveBeenCalled();
    });

    it('changes nothing on Reject and hands the note to the lead', async () => {
      const row = await db.seedSchedule(projectId);
      await service.propose('team-run', {
        action: 'delete',
        scheduleId: row.id,
      });

      approvals.resolve('team-run', cardIds()[0]!, false, 'keep it');

      expect(await wokenWith(1)).toEqual([
        expect.stringMatching(/declined[^]*keep it/),
      ]);
      expect(await schedules.list()).toHaveLength(1);
    });

    it('creates, pauses and resumes from the lead', async () => {
      await service.propose('team-run', create());
      approvals.resolve('team-run', cardIds()[0]!, true);
      await wokenWith(1);
      const { id } = (await schedules.list())[0]!;

      await service.propose('team-run', { action: 'pause', scheduleId: id });
      approvals.resolve('team-run', cardIds()[0]!, true);
      await wokenWith(2);
      expect((await schedules.read(id)).enabled).toBe(false);

      await service.propose('team-run', { action: 'resume', scheduleId: id });
      approvals.resolve('team-run', cardIds()[0]!, true);
      await wokenWith(3);
      expect((await schedules.read(id)).enabled).toBe(true);
    });

    it('stands two cards at once, answered in either order, each told once', async () => {
      const first = await db.seedSchedule(projectId, { name: 'First' });
      const second = await db.seedSchedule(projectId, { name: 'Second' });
      for (const { id } of [first, second]) {
        await service.propose('team-run', {
          action: 'update',
          scheduleId: id,
          prompt: 'new text',
        });
      }
      const [firstCard, secondCard] = cardIds();

      expect(approvals.resolve('team-run', secondCard!, true)).toBe(true);
      await wokenWith(1);
      expect((await schedules.read(first.id)).prompt).toBe('tidy the repo');
      expect((await schedules.read(second.id)).prompt).toBe('new text');

      expect(approvals.resolve('team-run', firstCard!, true)).toBe(true);
      expect(approvals.resolve('team-run', firstCard!, true)).toBe(false);
      const told = await wokenWith(2);
      expect(told[0]).toContain('"Second"');
      expect(told[1]).toContain('"First"');
    });

    it('takes the card back when the run is archived while it is raised, so a press does nothing', async () => {
      const row = await db.seedSchedule(projectId);
      isArchived.mockResolvedValueOnce(false).mockResolvedValue(true);

      expect(
        await service.propose('team-run', {
          action: 'delete',
          scheduleId: row.id,
        }),
      ).toMatchObject({ status: 'refused', code: 'CARD_NOT_SHOWN' });

      const [card] = await rows('approval_request');
      expect(await rows('unanswerable')).toMatchObject([{ id: card!.id }]);
      expect(approvals.resolve('team-run', String(card!.id), true)).toBe(false);
      expect(await schedules.list()).toHaveLength(1);
    });
  });
});
