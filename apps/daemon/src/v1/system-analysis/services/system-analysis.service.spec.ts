import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import type { ChatService } from '../../agents/services/chat.service';
import type { MemoryService } from '../../memory/services/memory.service';
import type { TeamRecommendationDao } from '../../stats/dao/team-recommendation.dao';
import type { UsageEventDao } from '../../stats/dao/usage-event.dao';
import {
  SYSTEM_DIGEST_REUSE_MS,
  SYSTEM_SCOPE_WAIT_MS,
} from '../system-analysis.types';
import {
  SystemAnalysisService,
  systemDigestOf,
} from './system-analysis.service';
import { SystemAnalysisEventBus } from './system-analysis-events.bus';
import type {
  DigestBuild,
  DigestGathering,
  FoldedDigest,
  SystemDigestPeriod,
  SystemDigestService,
} from './system-digest.service';

type Gathering = DigestGathering & { label: string };

function buildOf(label: string, runIds: string[]): DigestBuild {
  return {
    digest: {
      period: { from: label, to: label, days: 7 },
      totals: {
        threadsWithSignals: runIds.length,
        flags: 0,
        failedToolCalls: 0,
        systemThreads: 0,
      },
      threads: [],
      flags: [],
      goneFlags: [],
    },
    runs: runIds.map((runId) => ({ runId, snapshotSeq: 1, working: false })),
  };
}

describe('systemDigestOf', () => {
  it('reads a digest frozen before failed tool calls were split and signed', () => {
    const { digest } = buildOf('2026-11-17T08:00:00.000Z', ['r1']);
    const older = {
      ...digest,
      threads: [
        {
          runId: 'r1',
          title: 'r1',
          kind: 'chat' as const,
          teamSlug: null,
          projectId: null,
          archived: false,
          lastActivityAt: '2026-11-17T07:00:00.000Z',
          score: 3,
          signals: {
            workFlags: 0,
            disagreementFlags: 0,
            outcome: null,
            unmetGoals: 0,
            refusedApprovals: 0,
            corrections: 0,
            analysisRefusals: 0,
            failedToolCalls: 3,
          },
          failedTools: [{ tool: 'Bash', mcpServer: null, failures: 3 }],
          snapshotSeq: 40,
        },
      ],
    };

    expect(systemDigestOf({ analysisDigest: JSON.stringify(older) })).toEqual(
      older,
    );
  });
});

describe('SystemAnalysisService.list', () => {
  const AT = new Date('2026-11-24T08:36:00.000Z');
  const item = (over: Record<string, unknown> = {}) => ({
    cardSeq: 2,
    applyAction: null,
    outcome: null,
    selectedAt: null,
    ...over,
  });

  async function rowOf(
    runStatus: string,
    card: Record<string, unknown>[],
    usage: { runId: string; costUsd: number | null }[] = [],
  ) {
    const em = { fork: () => em } as unknown as EntityManager;
    const service = new SystemAnalysisService(
      em,
      {} as SystemDigestService,
      {
        listSystemAnalyses: () =>
          Promise.resolve([
            {
              run: { id: 'a1', status: runStatus, analysisDigest: null },
              wire: { id: 'a1', createdAt: AT.toISOString() },
            },
          ]),
      } as unknown as ChatService,
      {
        rowsOfChat: () => Promise.resolve(card),
      } as unknown as TeamRecommendationDao,
      { enabled: false } as MemoryService,
      new SystemAnalysisEventBus(),
      {
        rowsByRuns: () => Promise.resolve(usage),
      } as unknown as UsageEventDao,
    );
    return (await service.list({ limit: 3 })).analyses[0]!;
  }

  it('waits for the user only while a report has nothing decided on it', async () => {
    const statusOf = async (
      runStatus: string,
      card: Record<string, unknown>[],
    ) => (await rowOf(runStatus, card)).status;

    expect(await statusOf('completed', [item()])).toBe('waiting');
    expect(await statusOf('cancelled', [item()])).toBe('waiting');
    expect(await statusOf('completed', [])).toBe('empty');
    expect(await statusOf('cancelled', [])).toBe('stopped');
    expect(await statusOf('failed', [])).toBe('failed');
  });

  it('counts what the analysis agent applied once the picked items were sent to it', async () => {
    expect(
      await rowOf('completed', [
        item({ selectedAt: AT, outcome: 'applied' }),
        item({ selectedAt: AT, outcome: 'skipped' }),
        item(),
      ]),
    ).toMatchObject({ status: 'applied', applied: 1 });
  });

  it('sums what the analysis cost, and tells unmeasured from free', async () => {
    expect(
      (
        await rowOf(
          'completed',
          [],
          [
            { runId: 'a1', costUsd: 1.5 },
            { runId: 'a1', costUsd: null },
            { runId: 'a1', costUsd: 0.34 },
          ],
        )
      ).costUsd,
    ).toBeCloseTo(1.84);
    expect(
      (await rowOf('completed', [], [{ runId: 'a1', costUsd: null }])).costUsd,
    ).toBeNull();
  });
});

describe('SystemAnalysisService — the digest a start reads', () => {
  let gather: ReturnType<
    typeof vi.fn<(period: SystemDigestPeriod) => Promise<Gathering>>
  >;
  let fold: ReturnType<
    typeof vi.fn<
      (gathering: Gathering, maxThreads: number) => Promise<FoldedDigest>
    >
  >;
  let complete: ReturnType<
    typeof vi.fn<(folded: FoldedDigest) => Promise<DigestBuild>>
  >;
  let runsOf: (label: string) => string[];
  let createChat: ReturnType<typeof vi.fn>;
  let sendMessage: ReturnType<typeof vi.fn>;
  let deleteChat: ReturnType<typeof vi.fn>;
  let findSystemAnalysis: ReturnType<typeof vi.fn>;
  let service: SystemAnalysisService;
  let builds: number;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-24T08:36:00.000Z'));
    builds = 0;
    runsOf = () => ['r1'];
    gather = vi.fn((period: SystemDigestPeriod) => {
      builds += 1;
      return Promise.resolve({
        period,
        candidates: [],
        flags: [],
        goneRunIds: new Set<string>(),
        label: `build-${builds}-${period.days}d`,
      });
    });
    fold = vi.fn((gathering: Gathering) =>
      Promise.resolve({
        period: gathering.period,
        digest: buildOf(gathering.label, runsOf(gathering.label)).digest,
      }),
    );
    complete = vi.fn((folded: FoldedDigest) =>
      Promise.resolve({
        digest: folded.digest,
        runs: runsOf(folded.digest.period.from).map((runId) => ({
          runId,
          snapshotSeq: 1,
          working: false,
        })),
      }),
    );
    const build = async (period: SystemDigestPeriod, maxThreads: number) =>
      complete(await fold(await gather(period), maxThreads));
    createChat = vi.fn(() => Promise.resolve({ id: 'analysis-1' } as RunWire));
    sendMessage = vi.fn(() => Promise.resolve());
    deleteChat = vi.fn(() => Promise.resolve());
    findSystemAnalysis = vi.fn(() => Promise.resolve(null));
    const chats = {
      createChat,
      sendMessage,
      delete: deleteChat,
      findSystemAnalysis,
    } as unknown as ChatService;
    service = new SystemAnalysisService(
      {} as EntityManager,
      { build, gather, fold, complete } as unknown as SystemDigestService,
      chats,
      {} as TeamRecommendationDao,
      { enabled: false } as MemoryService,
      new SystemAnalysisEventBus(),
      {} as UsageEventDao,
      join(tmpdir(), 'geniro-system-analysis-spec'),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const frozenDigest = (): string =>
    (
      createChat.mock.calls[0]?.[0] as {
        analysisSystem: { digest: string };
      }
    ).analysisSystem.digest;

  it('starts from the build the scope read just made for the same period, without folding the period again', async () => {
    await service.scope(7);
    vi.setSystemTime(Date.now() + 30_000);

    await service.start({ agentKind: 'claude', days: 7 });

    expect(gather).toHaveBeenCalledTimes(1);
    expect(frozenDigest()).toContain('build-1-7d');
  });

  it('builds afresh once the scope read is older than the reuse window', async () => {
    await service.scope(7);
    vi.setSystemTime(Date.now() + SYSTEM_DIGEST_REUSE_MS);

    await service.start({ agentKind: 'claude', days: 7 });

    expect(gather).toHaveBeenCalledTimes(2);
    expect(frozenDigest()).toContain('build-2-7d');
  });

  it('does not hand one build to two starts', async () => {
    await service.scope(7);
    await service.start({ agentKind: 'claude', days: 7 });

    await service.start({ agentKind: 'claude', days: 7 });

    expect(gather).toHaveBeenCalledTimes(2);
  });

  it('builds afresh when the scope build it joined fails after the press', async () => {
    let failScope: (error: Error) => void = () => undefined;
    gather.mockImplementationOnce(
      () =>
        new Promise<Gathering>((_resolve, reject) => {
          failScope = reject;
        }),
    );
    const scope = service.scope(7).catch((error: unknown) => error);

    const started = service.start({ agentKind: 'claude', days: 7 });
    failScope(new Error('database is locked'));

    await expect(started).resolves.toMatchObject({ id: 'analysis-1' });
    expect(await scope).toBeInstanceOf(Error);
    expect(gather).toHaveBeenCalledTimes(2);
  });

  it('still refuses a start whose reused build pinned no thread', async () => {
    runsOf = (label) => (label === 'build-1-7d' ? [] : ['r1']);
    await service.scope(7);

    await expect(
      service.start({ agentKind: 'claude', days: 7 }),
    ).rejects.toMatchObject({ code: 'SYSTEM_ANALYSIS_NOTHING' });
    expect(gather).toHaveBeenCalledTimes(1);
    expect(createChat).not.toHaveBeenCalled();
  });

  it('answers the scope once the period is ranked, and pins its threads only for the start that takes it', async () => {
    await expect(service.scope(7)).resolves.toMatchObject({
      scope: { period: { from: 'build-1-7d' }, maxThreads: 100 },
    });
    expect(complete).not.toHaveBeenCalled();

    await service.start({ agentKind: 'claude', days: 7 });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(gather).toHaveBeenCalledTimes(1);
  });

  it('ranks the kept reading again for another thread limit of the same period, without reading the store again', async () => {
    await service.scope(7);

    await expect(service.scope(7, 10)).resolves.toMatchObject({
      scope: { maxThreads: 10 },
    });
    await service.start({ agentKind: 'claude', days: 7, maxThreads: 10 });

    expect(gather).toHaveBeenCalledTimes(1);
    expect(fold).toHaveBeenLastCalledWith(expect.anything(), 10);
    expect(frozenDigest()).toContain('build-1-7d');
  });

  it('joins a scope read of the same period and limit that is still being answered, reading the store once', async () => {
    const [first, second] = await Promise.all([
      service.scope(7),
      service.scope(7),
    ]);

    expect(gather).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('reads the store again for the same thread limit, so a second read of a period is fresh', async () => {
    await service.scope(7);

    await service.scope(7);

    expect(gather).toHaveBeenCalledTimes(2);
  });

  describe('a reading that outlasts one request', () => {
    let finish: (days: number) => void;
    let fail: (days: number, error: Error) => void;

    beforeEach(() => {
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2026-11-24T08:36:00.000Z'));
      const running = new Map<
        number,
        { resolve: () => void; reject: (error: Error) => void }
      >();
      gather.mockImplementation((period: SystemDigestPeriod) => {
        builds += 1;
        const label = `build-${builds}-${period.days}d`;
        return new Promise<Gathering>((resolve, reject) => {
          running.set(period.days, {
            resolve: () =>
              resolve({
                period,
                candidates: [],
                flags: [],
                goneRunIds: new Set<string>(),
                label,
              }),
            reject,
          });
        });
      });
      finish = (days) => running.get(days)?.resolve();
      fail = (days, error) => running.get(days)?.reject(error);
    });

    const waitedOut = async (days: number, readingId?: string) => {
      const asked = service.scope(days, undefined, readingId);
      await vi.advanceTimersByTimeAsync(SYSTEM_SCOPE_WAIT_MS);
      return asked;
    };

    it('says it is still read inside the wait, and hands the same reading to whoever asks for it again', async () => {
      const first = await waitedOut(7);
      expect(first).toEqual({ readingId: expect.any(String), scope: null });

      const again = service.scope(7, undefined, first.readingId);
      finish(7);

      await expect(again).resolves.toMatchObject({
        readingId: first.readingId,
        scope: { period: { from: 'build-1-7d' } },
      });
      expect(gather).toHaveBeenCalledTimes(1);
    });

    it('keeps a result nobody was waiting for when it came, for the request that names it', async () => {
      const { readingId } = await waitedOut(7);
      await vi.advanceTimersByTimeAsync(SYSTEM_DIGEST_REUSE_MS);
      finish(7);
      await vi.advanceTimersByTimeAsync(SYSTEM_DIGEST_REUSE_MS - 1);

      await expect(
        service.scope(7, undefined, readingId),
      ).resolves.toMatchObject({
        readingId,
        scope: { period: { from: 'build-1-7d' } },
      });
      expect(gather).toHaveBeenCalledTimes(1);
    });

    it('keeps two periods read at once apart, so neither throws the other out', async () => {
      const week = await waitedOut(7);
      const month = await waitedOut(30);
      finish(7);
      finish(30);

      const answers = await Promise.all([
        service.scope(7, undefined, week.readingId),
        service.scope(30, undefined, month.readingId),
      ]);

      expect(answers.map(({ scope }) => scope?.period.from)).toEqual([
        'build-1-7d',
        'build-2-30d',
      ]);
      expect(gather).toHaveBeenCalledTimes(2);
    });

    it('hands the failure of the reading to the request waiting on it, and reads afresh after it', async () => {
      const { readingId } = await waitedOut(7);
      const waiting = service.scope(7, undefined, readingId);
      fail(7, new Error('database is locked'));
      await expect(waiting).rejects.toThrow('database is locked');

      const retried = service.scope(7, undefined, readingId);
      finish(7);

      await expect(retried).resolves.toMatchObject({
        scope: { period: { from: 'build-2-7d' } },
      });
    });
  });

  it('answers the run as it reads after the brief was sent, not the copy taken before it', async () => {
    createChat.mockResolvedValueOnce({
      id: 'analysis-1',
      status: 'pending',
    });
    findSystemAnalysis.mockResolvedValueOnce({
      id: 'analysis-1',
      status: 'running',
    });

    const answer = await service.start({ agentKind: 'claude', days: 7 });

    expect(answer).toMatchObject({ id: 'analysis-1', status: 'running' });
    expect(findSystemAnalysis).toHaveBeenCalledWith('analysis-1');
    expect(findSystemAnalysis.mock.invocationCallOrder[0] ?? 0).toBeGreaterThan(
      sendMessage.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('answers the created run when its re-read finds none', async () => {
    createChat.mockResolvedValueOnce({
      id: 'analysis-1',
      status: 'pending',
    });

    await expect(
      service.start({ agentKind: 'claude', days: 7 }),
    ).resolves.toMatchObject({ id: 'analysis-1', status: 'pending' });
  });

  it('deletes the run and throws when its brief does not send', async () => {
    sendMessage.mockRejectedValueOnce(new Error('the brief was refused'));

    await expect(
      service.start({ agentKind: 'claude', days: 7 }),
    ).rejects.toThrow('the brief was refused');
    expect(deleteChat).toHaveBeenCalledWith('analysis-1');
    expect(findSystemAnalysis).not.toHaveBeenCalled();
  });
});
