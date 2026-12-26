import { NotFoundException } from '@packages/common';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NO_CALL_INDEX } from '../../agents/__tests__/no-call-index';
import { notifyBrokerForSpecs } from '../../agents/__tests__/notify-broker';
import type { RunWire } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { NotifyBroker } from '../../agents/services/notify.broker';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { itemToWire } from '../../agents/utils/item-wire';
import { readUserFlag, writeUserFlag } from '../../agents/utils/user-flag';
import type { MemoryEventBus } from '../../memory/services/memory-events.bus';
import type { MemoryFindingsService } from '../../memory/services/memory-findings.service';
import type { ShareService } from '../../shares/services/share.service';
import type { ShareEventBus } from '../../shares/services/share-events.bus';
import { commandCenterDb } from '../__tests__/command-center-db';
import { CommandCenterDoneDismissalDao } from '../dao/command-center-done-dismissal.dao';
import { CommandCenterNoticeDao } from '../dao/command-center-notice.dao';
import { finishKeyHash } from '../utils/finish-key';
import type { CommandCenterService } from './command-center.service';
import type { CommandCenterEventBus } from './command-center-events.bus';
import { CommandCenterNoticesService } from './command-center-notices.service';

const MANAGER = 'manager-1';

type Db = Awaited<ReturnType<typeof commandCenterDb>>;
type ShareRow = {
  id: string;
  destinationId: string;
  destinationName: string;
  signIn: { cli: string; label: string } | null;
  status: string;
};

function shareRow(id: string, destinationId: string, status: string): ShareRow {
  return {
    id,
    destinationId,
    destinationName: `${destinationId} bucket`,
    signIn:
      destinationId === 'gcloud'
        ? { cli: 'gcloud', label: 'Google Cloud' }
        : null,
    status,
  };
}

describe('CommandCenterNoticesService', () => {
  let db: Db;
  let managerRunId: string | null;
  let copiedManager: boolean;
  let finished: Map<string, RunWire>;
  let shares: ShareRow[];
  let findingIds: string[];
  let shareChanges: Subject<unknown>;
  let memoryChanges: Subject<unknown>;
  let boardChanges: Subject<{ reason: string }>;
  let deleted: Subject<string>;
  let publishChanged: ReturnType<typeof vi.fn>;
  let services: CommandCenterNoticesService[];
  let make: (
    notices?: RunNoticeWriter,
    parts?: {
      flags?: NotifyBroker;
      dismissals?: CommandCenterDoneDismissalDao;
    },
  ) => CommandCenterNoticesService;
  let service: CommandCenterNoticesService;
  let boardRead: <T>(answer: T) => Promise<T>;

  beforeEach(async () => {
    boardRead = (answer) => Promise.resolve(answer);
    db = await commandCenterDb();
    await db.seedRun(MANAGER);
    managerRunId = MANAGER;
    copiedManager = false;
    finished = new Map();
    shares = [];
    findingIds = [];
    shareChanges = new Subject();
    memoryChanges = new Subject();
    boardChanges = new Subject();
    deleted = new Subject();
    publishChanged = vi.fn();
    services = [];
    const itemDao = new ItemDao(db.em);
    const realNotices = () =>
      new RunNoticeWriter(
        db.em,
        new RunDao(db.em),
        itemDao,
        new AgentEventBus(),
        NO_CALL_INDEX,
        new ItemSeqAllocator(db.em, itemDao),
      );
    make = (notices = realNotices(), parts = {}) => {
      const made = new CommandCenterNoticesService(
        notices,
        {
          managerRunId: vi.fn(() => Promise.resolve(managerRunId)),
          ownedManagerRunId: vi.fn(() =>
            Promise.resolve(copiedManager ? null : managerRunId),
          ),
          activeThreads: vi.fn((runIds: readonly string[]) =>
            boardRead({
              managerRunId,
              runs: runIds.flatMap((id) => {
                const run = finished.get(id);
                return run === undefined ? [] : [run];
              }),
            }),
          ),
          columnsOf: vi.fn((runs: readonly RunWire[]) =>
            Promise.resolve(new Map(runs.map((run) => [run.id, 'done']))),
          ),
        } as unknown as CommandCenterService,
        new CommandCenterNoticeDao(db.em),
        parts.dismissals ?? new CommandCenterDoneDismissalDao(db.em),
        itemDao,
        new ThreadAnswerService(db.em, itemDao),
        {
          list: vi.fn(() => Promise.resolve(shares)),
        } as unknown as ShareService,
        {
          open: vi.fn(() => Promise.resolve(findingIds.map((id) => ({ id })))),
        } as unknown as MemoryFindingsService,
        { allChanges: () => shareChanges } as unknown as ShareEventBus,
        { allChanges: () => memoryChanges } as unknown as MemoryEventBus,
        {
          allChanges: () => boardChanges,
          publishChanged,
        } as unknown as CommandCenterEventBus,
        { allDeleted: () => deleted } as unknown as AgentEventBus,
        parts.flags,
      );
      made.onModuleInit();
      services.push(made);
      return made;
    };
    service = make();
  });

  afterEach(async () => {
    for (const made of services) {
      made.onModuleDestroy();
    }
    await db.orm.close(true);
  });

  async function noticeRows(): Promise<
    {
      message: string;
      woke: boolean;
      settingsNotice: { noticeId: string; kind: string; key: string };
    }[]
  > {
    const rows = await new ItemDao(db.em).rowsOfKinds(MANAGER, ['system']);
    return rows
      .map((row) => itemToWire(row).payload as Record<string, unknown>)
      .filter((payload) => payload.settingsNotice !== undefined) as never;
  }

  const listed = async (
    made: CommandCenterNoticesService = service,
  ): Promise<
    Awaited<ReturnType<CommandCenterNoticesService['list']>>['notices']
  > => (await made.list()).notices;

  const update = (...versions: string[]) => ({
    readings: [
      {
        kind: 'agent-updates' as const,
        items: versions.map((version) => `claude@${version}`),
        unsettled: [],
      },
    ],
  });

  it('writes one chat row for a new agent update, named by its notice', async () => {
    await service.report(update('1.4.0'));

    const rows = await noticeRows();
    const [notice] = await listed();
    expect(rows).toEqual([
      expect.objectContaining({
        message: 'Agent updates are available',
        woke: false,
        settingsNotice: {
          noticeId: notice!.id,
          kind: 'agent-updates',
          key: 'agent-updates:claude',
        },
      }),
    ]);
    expect(notice).toMatchObject({
      kind: 'agent-updates',
      items: ['claude@1.4.0'],
      resolvedAt: null,
      dismissedAt: null,
    });
    expect(publishChanged).toHaveBeenCalledWith([MANAGER], 'notices');
  });

  it('writes no second row for a reading it already announced, from either of two windows at once', async () => {
    await Promise.all([
      service.report(update('1.4.0')),
      service.report(update('1.4.0')),
    ]);
    await service.report(update('1.4.0'));

    expect(await noticeRows()).toHaveLength(1);
  });

  it('writes no second row after a restart', async () => {
    await service.report(update('1.4.0'));
    const restarted = make();

    await restarted.report(update('1.4.0'));

    expect(await noticeRows()).toHaveLength(1);
  });

  it('keeps one row while an undismissed update moves to a newer version', async () => {
    await service.report(update('1.4.0'));
    await service.report(update('1.5.0'));

    expect(await noticeRows()).toHaveLength(1);
    expect((await listed())[0]!.items).toEqual(['claude@1.5.0']);
  });

  it('resolves a notice once its reason goes and opens a new row when it comes back', async () => {
    await service.report({
      readings: [{ kind: 'agent-sign-in', items: ['claude:'], unsettled: [] }],
    });
    await service.report({
      readings: [{ kind: 'agent-sign-in', items: [], unsettled: [] }],
    });
    await service.report({
      readings: [{ kind: 'agent-sign-in', items: ['claude:'], unsettled: [] }],
    });

    const notices = await listed();
    expect(notices).toHaveLength(2);
    expect(notices.map((entry) => entry.key)).toEqual([
      'agent-sign-in:claude:',
      'agent-sign-in:claude:',
    ]);
    expect(notices[0]!.resolvedAt).not.toBeNull();
    expect(notices[1]!.resolvedAt).toBeNull();
    expect(await noticeRows()).toHaveLength(2);
  });

  it('leaves the kinds a report did not read alone', async () => {
    await service.report(update('1.4.0'));
    await service.report({
      readings: [{ kind: 'agent-sign-in', items: [], unsettled: [] }],
    });

    expect((await listed())[0]!.resolvedAt).toBeNull();
  });

  it('keeps a dismissal across a restart and writes nothing for the items it showed', async () => {
    await service.report(update('1.4.0'));
    const [notice] = await listed();

    const dismissed = await service.dismiss(notice!.id);
    await make().report(update('1.4.0'));

    expect(dismissed.dismissedAt).not.toBeNull();
    expect((await listed(make()))[0]!.dismissedAt).not.toBeNull();
    expect(await noticeRows()).toHaveLength(1);
  });

  it('leaves a notice open while its reading is not known, a check under way or a restart', async () => {
    const unknown = {
      readings: [
        { kind: 'agent-updates' as const, items: [], unsettled: ['claude@'] },
        {
          kind: 'agent-sign-in' as const,
          items: [],
          unsettled: ['claude:'],
        },
      ],
    };
    await service.report(update('1.4.0'));
    await service.report({
      readings: [{ kind: 'agent-sign-in', items: ['claude:'], unsettled: [] }],
    });

    await service.report(unknown);
    await make().report(unknown);
    await service.report(update('1.4.0'));

    const notices = await listed();
    expect(notices).toHaveLength(2);
    expect(notices.every((entry) => entry.resolvedAt === null)).toBe(true);
    expect(await noticeRows()).toHaveLength(2);
  });

  it('keeps a dismissed update away when a check of the same version runs again', async () => {
    await service.report(update('1.4.0'));
    await service.dismiss((await listed())[0]!.id);

    await service.report({
      readings: [
        { kind: 'agent-updates', items: [], unsettled: ['claude@1.4.0'] },
      ],
    });
    await service.report(update('1.4.0'));

    const notices = await listed();
    expect(notices).toHaveLength(1);
    expect(notices[0]!.resolvedAt).toBeNull();
    expect(notices[0]!.dismissedAt).not.toBeNull();
    expect(await noticeRows()).toHaveLength(1);
  });

  it('opens a new row when a dismissed update is followed by a newer version', async () => {
    await service.report(update('1.4.0'));
    await service.dismiss((await listed())[0]!.id);

    await service.report(update('1.5.0'));

    const notices = await listed();
    expect(notices).toHaveLength(2);
    expect(notices[0]).toMatchObject({ items: ['claude@1.4.0'] });
    expect(notices[0]!.resolvedAt).not.toBeNull();
    expect(notices[1]).toMatchObject({
      items: ['claude@1.5.0'],
      resolvedAt: null,
      dismissedAt: null,
    });
    expect(await noticeRows()).toHaveLength(2);
  });

  it('answers NOTICE_NOT_FOUND for a notice it never had', async () => {
    const error: unknown = await service
      .dismiss('nope')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(JSON.stringify(error)).toContain('NOTICE_NOT_FOUND');
  });

  it('announces shares waiting on a sign-in once per place, on their change', async () => {
    shares = [
      shareRow('s1', 'gcloud', 'awaiting-sign-in'),
      shareRow('s2', 'gcloud', 'awaiting-sign-in'),
      shareRow('s3', 'aws', 'live'),
    ];

    await service.review('share-sign-in');

    expect((await noticeRows()).map((row) => row.settingsNotice.key)).toEqual([
      'share-sign-in:gcloud',
    ]);
    expect((await listed())[0]).toMatchObject({
      items: ['s1', 's2'],
      label: 'Google Cloud',
    });

    shares = [];
    await service.review('share-sign-in');
    expect((await listed())[0]!.resolvedAt).not.toBeNull();
  });

  it('keeps a storage notice counting only the shares that still wait, named as its place is called, in one row', async () => {
    shares = [
      shareRow('s1', 'aws', 'awaiting-sign-in'),
      shareRow('s2', 'aws', 'awaiting-sign-in'),
    ];
    await service.review('share-sign-in');
    expect((await listed())[0]).toMatchObject({
      items: ['s1', 's2'],
      label: 'aws bucket',
    });

    shares = [
      shareRow('s1', 'aws', 'live'),
      shareRow('s2', 'aws', 'awaiting-sign-in'),
    ];
    await service.review('share-sign-in');

    expect(await noticeRows()).toHaveLength(1);
    expect((await listed())[0]).toMatchObject({
      items: ['s2'],
      label: 'aws bucket',
      resolvedAt: null,
    });
  });

  it('announces memory conflicts as one notice of their finding ids', async () => {
    findingIds = ['f1', 'f2'];

    await service.review('memory-conflicts');

    expect(await listed()).toEqual([
      expect.objectContaining({
        kind: 'memory-conflicts',
        key: 'memory-conflicts',
        items: ['f1', 'f2'],
      }),
    ]);
  });

  it('writes nothing while there is no manager chat', async () => {
    managerRunId = null;

    await service.report(update('1.4.0'));

    expect(await listed()).toEqual([]);
  });

  it('opens no notice and writes no row in a manager chat copied from another profile', async () => {
    copiedManager = true;
    findingIds = ['finding-1'];

    await service.report(update('1.4.0'));
    await service.review('memory-conflicts');

    expect(await listed()).toEqual([]);
    expect(await new ItemDao(db.em).maxSeq(MANAGER)).toBe(-1);
  });

  it('opens no notice whose chat row could not be written, so the next reading opens it again', async () => {
    const failing = make({
      info: vi.fn(() => Promise.resolve(false)),
    } as unknown as RunNoticeWriter);

    await failing.report(update('1.4.0'));
    expect(await listed(failing)).toEqual([]);

    await service.report(update('1.4.0'));
    expect(await noticeRows()).toHaveLength(1);
  });

  it('gives each CLI update and each signed-out account a row of its own', async () => {
    await service.report({
      readings: [
        { kind: 'agent-updates', items: ['claude@2.0.0'], unsettled: [] },
      ],
    });
    await service.report({
      readings: [
        {
          kind: 'agent-updates',
          items: ['claude@2.0.0', 'codex@0.9.0'],
          unsettled: [],
        },
        {
          kind: 'agent-sign-in',
          items: ['claude:', 'claude:/cfg/work'],
          unsettled: [],
        },
      ],
    });

    expect((await noticeRows()).map((row) => row.settingsNotice.key)).toEqual([
      'agent-updates:claude',
      'agent-updates:codex',
      'agent-sign-in:claude:',
      'agent-sign-in:claude:/cfg/work',
    ]);
  });

  it('reviews shares and memory conflicts on their own change announces and on a roster change', async () => {
    shares = [shareRow('s1', 'gcloud', 'awaiting-sign-in')];
    shareChanges.next({});
    await vi.waitFor(async () => {
      expect(await listed()).toHaveLength(1);
    });

    findingIds = ['f1'];
    memoryChanges.next({});
    await vi.waitFor(async () => {
      expect(await listed()).toHaveLength(2);
    });

    const review = vi.spyOn(service, 'review');
    boardChanges.next({ reason: 'status' });
    expect(review).not.toHaveBeenCalled();

    boardChanges.next({ reason: 'roster' });
    expect(review.mock.calls).toEqual([
      ['share-sign-in'],
      ['memory-conflicts'],
    ]);
  });

  it('reviews shares and memory conflicts once at bootstrap', async () => {
    findingIds = ['f1'];

    service.onApplicationBootstrap();

    await vi.waitFor(async () => {
      expect(await listed()).toEqual([
        expect.objectContaining({ kind: 'memory-conflicts' }),
      ]);
    });
  });

  it('drops its notices with the manager run', async () => {
    await service.report(update('1.4.0'));

    deleted.next(MANAGER);
    await vi.waitFor(async () => {
      expect(await new CommandCenterNoticeDao(db.em).list(MANAGER)).toEqual([]);
    });
  });

  it('keeps a report made while there is no manager chat and writes its rows once one joins the roster', async () => {
    managerRunId = null;
    await service.report(update('1.4.0'));
    expect(await noticeRows()).toEqual([]);

    managerRunId = MANAGER;
    boardChanges.next({ reason: 'roster' });

    await vi.waitFor(async () => {
      expect((await noticeRows()).map((row) => row.settingsNotice.key)).toEqual(
        ['agent-updates:claude'],
      );
    });
    expect((await listed())[0]!.items).toEqual(['claude@1.4.0']);
  });

  describe('Done cards', () => {
    const done = (runId: string) => ({
      runId,
      title: runId,
      handle: 't1',
      summary: null,
      pullRequest: null,
    });

    async function doneRowSeq(...runIds: string[]): Promise<number> {
      const writer = new RunNoticeWriter(
        db.em,
        new RunDao(db.em),
        new ItemDao(db.em),
        new AgentEventBus(),
        NO_CALL_INDEX,
        new ItemSeqAllocator(db.em, new ItemDao(db.em)),
      );
      await writer.info(MANAGER, 'done', { threadDone: runIds.map(done) });
      const rows = await new ItemDao(db.em).rowsOfKinds(MANAGER, ['system']);
      return Math.max(...rows.map((row) => row.seq));
    }

    function finish(runId: string, attentionAt: string): RunWire {
      const run = {
        id: runId,
        outcome: null,
        goals: [],
        attentionAt,
      } as unknown as RunWire;
      finished.set(runId, run);
      return run;
    }

    it('records a dismissed Done card and the finish it showed for every device, and announces it', async () => {
      const seq = await doneRowSeq('thread-a', 'thread-b');
      const run = finish('thread-b', '2026-11-28T10:00:00.000Z');

      const answer = await service.dismissDone('thread-b', seq);

      const recorded = {
        runId: 'thread-b',
        throughSeq: seq,
        finishKey: finishKeyHash(run),
        dismissedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      };
      expect(answer.doneDismissals).toEqual([recorded]);
      expect((await make().list()).doneDismissals).toEqual([recorded]);
      expect(publishChanged).toHaveBeenCalledWith([MANAGER], 'notices');
    });

    it('moves a thread forward to its newer finish and never back to an older one', async () => {
      const first = await doneRowSeq('thread-a');
      const second = await doneRowSeq('thread-a');

      await service.dismissDone('thread-a', second);
      publishChanged.mockClear();
      await service.dismissDone('thread-a', first);

      expect((await service.list()).doneDismissals).toEqual([
        expect.objectContaining({
          runId: 'thread-a',
          throughSeq: second,
          finishKey: null,
        }),
      ]);
      expect(publishChanged).not.toHaveBeenCalled();
    });

    it("dismisses a finished thread's finish with no seq through every Done row written so far", async () => {
      await doneRowSeq('thread-a');
      const run = finish('thread-a', '2026-11-28T10:00:00.000Z');
      const newest = await new ItemDao(db.em).maxSeq(MANAGER);

      await service.dismissDone('thread-a', null);

      expect((await service.list()).doneDismissals).toEqual([
        expect.objectContaining({
          runId: 'thread-a',
          throughSeq: newest,
          finishKey: finishKeyHash(run),
        }),
      ]);
      expect(publishChanged).toHaveBeenCalledWith([MANAGER], 'notices');
    });

    it('records a new finish of a dismissed thread when it is dismissed again', async () => {
      finish('thread-a', '2026-11-28T10:00:00.000Z');
      await service.dismissDone('thread-a', null);
      publishChanged.mockClear();
      await service.dismissDone('thread-a', null);
      expect(publishChanged).not.toHaveBeenCalled();

      const again = finish('thread-a', '2026-11-28T12:00:00.000Z');
      await service.dismissDone('thread-a', null);

      expect((await service.list()).doneDismissals).toEqual([
        expect.objectContaining({ finishKey: finishKeyHash(again) }),
      ]);
      expect(publishChanged).toHaveBeenCalledWith([MANAGER], 'notices');
    });

    it('refuses a dismissal with no seq of a thread that is not finished on the board', async () => {
      await expect(
        service.dismissDone('thread-a', null),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect((await service.list()).doneDismissals).toEqual([]);
    });

    it('refuses a seq that is not a Done row of that thread', async () => {
      const seq = await doneRowSeq('thread-a');

      await expect(service.dismissDone('thread-b', seq)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(
        service.dismissDone('thread-a', seq + 50),
      ).rejects.toBeInstanceOf(NotFoundException);
      managerRunId = null;
      await expect(service.dismissDone('thread-a', seq)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      managerRunId = MANAGER;
      expect((await service.list()).doneDismissals).toEqual([]);
    });

    it('dismisses with no manager chat, keeps it for a manager created later, and drops it with the thread', async () => {
      const run = finish('thread-a', '2026-11-28T10:00:00.000Z');
      managerRunId = null;

      const answer = await service.dismissDone(
        'thread-a',
        null,
        finishKeyHash(run),
      );

      const recorded = expect.objectContaining({
        runId: 'thread-a',
        throughSeq: 0,
        finishKey: finishKeyHash(run),
      });
      expect(answer.doneDismissals).toEqual([recorded]);
      expect(publishChanged).toHaveBeenCalledWith(['thread-a'], 'notices');
      managerRunId = MANAGER;
      expect((await service.list()).doneDismissals).toEqual([recorded]);

      deleted.next('thread-a');
      await vi.waitFor(async () => {
        expect((await service.list()).doneDismissals).toEqual([]);
      });
    });

    it("reads a manager's dismissal and an earlier one without it as one, keeping the further Done row and the newer finish", async () => {
      const seq = await doneRowSeq('thread-a');
      finish('thread-a', '2026-11-28T10:00:00.000Z');
      await service.dismissDone('thread-a', seq);
      managerRunId = null;
      const again = finish('thread-a', '2026-11-28T12:00:00.000Z');
      await service.dismissDone('thread-a', null);
      managerRunId = MANAGER;

      expect((await service.list()).doneDismissals).toEqual([
        expect.objectContaining({
          throughSeq: seq,
          finishKey: finishKeyHash(again),
        }),
      ]);
    });

    it('leaves a thread whose finish is another than the one the user saw, and has the board read again', async () => {
      const seen = finishKeyHash(
        finish('thread-a', '2026-11-28T10:00:00.000Z'),
      );
      finish('thread-a', '2026-11-28T12:00:00.000Z');

      await service.dismissDone('thread-a', null, seen);

      expect((await service.list()).doneDismissals).toEqual([]);
      expect(publishChanged).toHaveBeenCalledWith(['thread-a'], 'notices');

      finished.delete('thread-a');
      await expect(
        service.dismissDone('thread-a', null, seen),
      ).resolves.toEqual(expect.objectContaining({ doneDismissals: [] }));
    });

    /** Holds back the next board read's answer, its snapshot already taken. */
    function holdNextRead(): { taken: Promise<void>; release: () => void } {
      let took!: () => void;
      let release!: () => void;
      const taken = new Promise<void>((resolve) => {
        took = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      boardRead = async (answer) => {
        boardRead = (next) => Promise.resolve(next);
        took();
        await gate;
        return answer;
      };
      return { taken, release };
    }

    /** Lets every call that can finish do so. */
    async function drain(): Promise<void> {
      for (let turn = 0; turn < 50; turn += 1) {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }
    }

    it('records the newer dismissal when an earlier, slower one finishes after it', async () => {
      const first = finishKeyHash(
        finish('thread-a', '2026-11-28T10:00:00.000Z'),
      );
      const slow = holdNextRead();
      const earlier = service.dismissDone('thread-a', null, first);
      await slow.taken;
      const second = finishKeyHash(
        finish('thread-a', '2026-11-28T12:00:00.000Z'),
      );
      const later = service.dismissDone('thread-a', null, second);
      await drain();
      slow.release();
      await Promise.all([earlier, later]);

      expect((await service.list()).doneDismissals).toEqual([
        expect.objectContaining({ finishKey: second }),
      ]);
    });

    it('leaves the Done row of a finish that came while a slow dismissal was reading', async () => {
      await doneRowSeq('thread-a');
      const seen = finishKeyHash(
        finish('thread-a', '2026-11-28T10:00:00.000Z'),
      );
      const slow = holdNextRead();
      const dismissing = service.dismissDone('thread-a', null, seen);
      await slow.taken;
      finish('thread-a', '2026-11-28T12:00:00.000Z');
      const newRow = await doneRowSeq('thread-a');
      slow.release();
      await dismissing;

      const [recorded] = (await service.list()).doneDismissals;
      expect(recorded!.throughSeq).toBeLessThan(newRow);
    });

    it('lowers the flag it was read with and leaves one raised while it was recording', async () => {
      const runDao = new RunDao(db.em);
      const flagAt = (seq: number) => ({
        message: `ask ${seq}`,
        seq,
        at: '2026-11-28T10:00:00.000Z',
        memberId: null,
        action: null,
      });
      await db.seedRun('thread-a', {
        userFlag: writeUserFlag(flagAt(3)),
      });
      finished.set('thread-a', {
        ...finish('thread-a', '2026-11-28T10:00:00.000Z'),
        flag: flagAt(3),
      });
      const flags = notifyBrokerForSpecs(undefined, {
        userFlagOf: (runId: string) => runDao.userFlagOf(runId, db.em.fork()),
        clearUserFlag: (runId: string) =>
          runDao.clearUserFlag(runId, db.em.fork()),
      });
      const dismissals = new CommandCenterDoneDismissalDao(db.em);
      const record = dismissals.dismiss.bind(dismissals);
      let raised: number | null = null;
      vi.spyOn(dismissals, 'dismiss').mockImplementation(async (...args) => {
        if (raised !== null) {
          await runDao.updateWithoutActivity(
            'thread-a',
            { userFlag: writeUserFlag(flagAt(raised)) },
            db.em.fork(),
          );
        }
        return record(...args);
      });
      const made = make(undefined, { flags, dismissals });
      const standing = async (): Promise<number | undefined> =>
        readUserFlag(await runDao.userFlagOf('thread-a', db.em.fork()))?.seq;

      raised = 8;
      await made.dismissDone('thread-a', null);
      expect(await standing()).toBe(8);

      finished.set('thread-a', {
        ...finished.get('thread-a')!,
        flag: flagAt(8),
      });
      raised = null;
      await made.dismissDone('thread-a', null);
      expect(await standing()).toBeUndefined();
    });

    it('drops its dismissals with the manager run', async () => {
      await service.dismissDone('thread-a', await doneRowSeq('thread-a'));

      deleted.next(MANAGER);
      await vi.waitFor(async () => {
        expect(
          await new CommandCenterDoneDismissalDao(db.em).list(MANAGER),
        ).toEqual([]);
      });
    });
  });
});
