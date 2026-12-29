import { text } from 'node:stream/consumers';

import type { EntityManager } from '@mikro-orm/sqlite';
import { NotFoundException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import { AgentKind } from '../../runs/runs.types';
import type { ChatExportWire, ChatTotalsWire, ItemWire } from '../chat.types';
import {
  CHAT_EXPORT_FORMAT_VERSION,
  ChatExportWireSchema,
} from '../chat.types';
import type { NodeStateDao } from '../dao/node-state.dao';
import type { RunDao } from '../dao/run.dao';
import type { WallTurnDao } from '../dao/wall-turn.dao';
import type { ChatService } from './chat.service';
import { ChatExportService } from './chat-export.service';
import type { ChatMetricsService } from './chat-metrics.service';
import type { ChatWaterfallService } from './chat-waterfall.service';
import type { RunKindRowsCache } from './run-kind-rows.cache';

const TOTALS: ChatTotalsWire = {
  turns: 2,
  costedTurns: 2,
  costUsd: 0.42,
  estimatedCostUsd: null,
  inputTokens: 100,
  outputTokens: 200,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  thinkingTokens: null,
  workedMs: 1234,
};

/**
 * A tool CALL and its RESULT, which is the pair the whole feature exists for —
 * the ask was "полностью с тул колами". Their payloads are nested objects, so a
 * projection that re-encoded them (or flattened them to a string) fails the
 * wire round-trip below rather than shipping a file nobody can read a tool call
 * out of.
 */
const ITEMS: ItemWire[] = [
  {
    id: 'i-1',
    runId: 'run-1',
    memberId: null,
    seq: 0,
    kind: 'message',
    role: 'user',
    payload: { text: 'do the thing' },
    createdAt: '2026-08-28T10:00:00.000Z',
  },
  {
    id: 'i-2',
    runId: 'run-1',
    memberId: null,
    seq: 1,
    kind: 'tool_call',
    role: 'assistant',
    payload: { id: 'toolu_1', name: 'Bash', input: { command: 'ls -la' } },
    createdAt: '2026-08-28T10:00:01.000Z',
  },
  {
    id: 'i-3',
    runId: 'run-1',
    memberId: null,
    seq: 2,
    kind: 'tool_result',
    role: 'assistant',
    payload: { id: 'toolu_1', output: 'total 0\n', isError: false },
    createdAt: '2026-08-28T10:00:02.000Z',
  },
];

function build(
  opts: {
    runExists?: boolean;
    lastMetricsReading?: string | null;
    modelParameters?: string | null;
    nodes?: unknown[];
    wallByNode?: Map<string, number>;
    teamId?: string | null;
    lanes?: unknown[];
    usageRows?: unknown[];
    pages?: ItemWire[][];
  } = {},
) {
  const historyPages = vi.fn(async function* () {
    yield* opts.pages ?? [ITEMS];
  });
  const fold = vi.fn().mockResolvedValue({ lanes: opts.lanes ?? [] });
  const service = new ChatExportService(
    { fork: () => ({}) } as unknown as EntityManager,
    {
      getById: () =>
        Promise.resolve(
          opts.runExists === false
            ? null
            : {
                id: 'run-1',
                teamId: opts.teamId ?? null,
                status: 'completed',
                title: 'A thread',
                agentKind: AgentKind.Claude,
                location: null,
                cwd: '/proj',
                startSha: 'a'.repeat(40),
                startDirty: false,
                model: 'claude-opus-5',
                approval: 'ask',
                effort: 'high',
                contextWindow: '1m',
                autoCompactPercent: null,
                modelParameters:
                  'modelParameters' in opts
                    ? opts.modelParameters
                    : '{"optimize_for":"balanced"}',
                contextTokens: 42_000,
                contextWindowTokens: 1_000_000,
                configDir: '/home/u/.claude-work',
                groupId: null,
                customInstructions: 'always answer in Russian',
                replyLanguage: 'Russian',
                taskInstructions: 'label block and report ask',
                teamInstructions: null,
                projectInstructions: 'Project: Billing\n\nUse pnpm.',
                memoryIndex: 'Memory index …\n- m1 [user] Terse (global)',
                knowledgeIndex:
                  'Knowledge index …\n- guide — Guide. When: now.',
                nativeMemoryOff: false,
                agentOptions: null,
                lastMetricsReading:
                  'lastMetricsReading' in opts
                    ? opts.lastMetricsReading
                    : '{"atSeq":2,"takenAt":"2026-08-28T10:00:03.000Z"}',
                pendingContext: null,
                createdAt: new Date('2026-08-28T09:00:00.000Z'),
                updatedAt: new Date('2026-08-28T10:00:02.000Z'),
              },
        ),
    } as unknown as RunDao,
    {
      listByRun: () =>
        Promise.resolve(
          opts.nodes ?? [
            {
              memberId: 'agent',
              status: 'completed',
              agentKind: AgentKind.Claude,
              model: 'claude-opus-5',
              agentSessionId: 'sess-1',
              startedAt: 1,
              endedAt: 2,
              error: null,
            },
          ],
        ),
    } as unknown as NodeStateDao,
    { historyPages } as unknown as ChatService,
    {
      readTotals: () => Promise.resolve(TOTALS),
    } as unknown as ChatMetricsService,
    {
      nodeSums: () => Promise.resolve(opts.wallByNode ?? new Map()),
    } as unknown as WallTurnDao,
    { fold } as unknown as ChatWaterfallService,
    {
      rowsOf: () => Promise.resolve(opts.usageRows ?? []),
    } as unknown as RunKindRowsCache,
  );
  return { service, historyPages, fold };
}

async function exported(service: ChatExportService): Promise<ChatExportWire> {
  return JSON.parse(
    await text(await service.export('run-1')),
  ) as ChatExportWire;
}

describe('ChatExportService', () => {
  it('exports a document the wire schema accepts, with the whole transcript', async () => {
    const { service } = build();

    const doc = await exported(service);

    // The SCHEMA is the assertion, not a hand-listed field set: it is what the
    // route serializes through, so a shape this parses is a shape the daemon
    // will actually serve.
    expect(() => ChatExportWireSchema.parse(doc)).not.toThrow();
    expect(doc.formatVersion).toBe(CHAT_EXPORT_FORMAT_VERSION);
    expect(doc.items).toHaveLength(3);
    expect(doc.totals).toEqual(TOTALS);
    expect(doc.nodes[0]?.agentSessionId).toBe('sess-1');
  });

  it('joins the transcript of any number of pages into one list, an empty page among them', async () => {
    const [first, ...rest] = ITEMS;

    const paged = build({ pages: [[], [first!], [], rest] });
    const empty = build({ pages: [] });

    expect((await exported(paged.service)).items).toEqual(ITEMS);
    expect((await exported(empty.service)).items).toEqual([]);
  });

  it('breaks the answer off when a page cannot be read, rather than ending a shorter document', async () => {
    const { service, historyPages } = build();
    historyPages.mockImplementation(async function* () {
      yield ITEMS;
      throw new Error('disk I/O error');
    });

    await expect(exported(service)).rejects.toThrow('disk I/O error');
  });

  it("serves each member's worked time as the nodes route does: CLI time plus failed turns, less card time, plus the wall clock", async () => {
    const { service } = build({
      nodes: [
        {
          memberId: 'builder',
          status: 'completed',
          agentKind: AgentKind.Claude,
          model: null,
          agentSessionId: null,
          startedAt: 1,
          endedAt: 2,
          error: null,
          workedMs: 5_400_000,
          heldMs: 1_800_000,
          unfinishedMs: 1_200_000,
        },
      ],
      wallByNode: new Map([['builder', 60_000]]),
    });

    const doc = await exported(service);

    expect(doc.nodes[0]?.workedMs).toBe(4_860_000);
  });

  it('asks for the transcript UNWINDOWED', async () => {
    const { service, historyPages } = build();

    await exported(service);

    // The page-size argument being absent is the whole guarantee: passing one
    // would export the window a screen holds and say nothing about the rest.
    expect(historyPages).toHaveBeenCalledWith('run-1');
  });

  it('keeps a tool call and its result verbatim, payloads structured', async () => {
    const { service } = build();

    const doc = await exported(service);

    const call = doc.items.find((item) => item.kind === 'tool_call');
    const result = doc.items.find((item) => item.kind === 'tool_result');
    expect(call?.payload).toEqual({
      id: 'toolu_1',
      name: 'Bash',
      input: { command: 'ls -la' },
    });
    expect(result?.payload).toEqual({
      id: 'toolu_1',
      output: 'total 0\n',
      isError: false,
    });
  });

  it("leaves a published page's serving key out of the file", async () => {
    const { service } = build({
      pages: [
        [
          {
            id: 'i-4',
            runId: 'run-1',
            memberId: null,
            seq: 3,
            kind: 'show_artifact',
            role: null,
            payload: {
              artifactId: 'a-1',
              version: 2,
              title: 'Report',
              key: 'f'.repeat(64),
            },
            createdAt: '2026-08-28T10:00:03.000Z',
          },
        ],
      ],
    });

    const doc = await exported(service);

    expect(doc.items[0]?.payload).toEqual({
      artifactId: 'a-1',
      version: 2,
      title: 'Report',
    });
    expect(JSON.stringify(doc)).not.toContain('f'.repeat(64));
  });

  it('carries the run fields the chat wire has never exposed', async () => {
    const { service } = build();

    const doc = await exported(service);

    // The four `RunWireSchema` withholds — what the turns actually ran under.
    expect(doc.run.customInstructions).toBe('always answer in Russian');
    expect(doc.run.replyLanguage).toBe('Russian');
    expect(doc.run.taskInstructions).toBe('label block and report ask');
    expect(doc.run.projectInstructions).toBe('Project: Billing\n\nUse pnpm.');
    expect(doc.run.memoryIndex).toBe(
      'Memory index …\n- m1 [user] Terse (global)',
    );
    expect(doc.run.knowledgeIndex).toBe(
      'Knowledge index …\n- guide — Guide. When: now.',
    );
    expect(doc.run.nativeMemoryOff).toBe(false);
    expect(doc.run.agentOptions).toBeNull();
    expect(doc.run.pendingContext).toBeNull();
    expect(doc.run.lastMetricsReading).toEqual({
      atSeq: 2,
      takenAt: '2026-08-28T10:00:03.000Z',
    });
    expect(doc.run.modelParameters).toEqual({ optimize_for: 'balanced' });
  });

  it('reports an unreadable stored reading as absent rather than failing', async () => {
    const { service } = build({ lastMetricsReading: 'not json{' });

    const doc = await exported(service);

    // The defensive branch, entered: a column that cannot be parsed must cost
    // the user that one field, never the export of the conversation around it.
    expect(doc.run.lastMetricsReading).toBeNull();
    expect(doc.items).toHaveLength(3);
  });

  it("takes each member's turns and spend from its waterfall lane, failed turns included", async () => {
    const { service } = build({
      teamId: 'crew',
      nodes: [
        {
          memberId: 'builder',
          status: 'completed',
          agentKind: AgentKind.Claude,
          model: null,
          agentSessionId: null,
          startedAt: 1,
          endedAt: 2,
          error: null,
          workedMs: null,
        },
      ],
      lanes: [
        {
          memberId: 'builder',
          agentKind: AgentKind.Claude,
          costUsd: 4.2,
          estimatedCostUsd: null,
          turns: 3,
          toolCalls: 0,
          delegateToolCalls: 0,
          workedMs: null,
        },
      ],
    });

    const doc = await exported(service);

    expect(doc.nodes[0]).toMatchObject({
      turns: 3,
      costUsd: 4.2,
      estimatedCostUsd: null,
    });
  });

  it('gives a member with no lane no turns and no spend', async () => {
    const { service } = build({
      teamId: 'crew',
      nodes: [
        {
          memberId: 'idle',
          status: 'completed',
          agentKind: AgentKind.Claude,
          model: null,
          agentSessionId: null,
          startedAt: null,
          endedAt: null,
          error: null,
          workedMs: null,
        },
      ],
    });

    const doc = await exported(service);

    expect(doc.nodes[0]).toMatchObject({
      turns: 0,
      costUsd: null,
      estimatedCostUsd: null,
    });
  });

  it("takes each call's spend from the daemon's turns, a failed one included", async () => {
    const { service } = build({
      teamId: 'crew',
      usageRows: [
        {
          seq: 4,
          memberId: 'engineer',
          payload: JSON.stringify({
            callId: 'call-3',
            usage: { costUsd: 0.5, durationMs: 1_000 },
          }),
        },
        {
          seq: 5,
          memberId: 'engineer',
          payload: JSON.stringify({
            callId: 'call-3',
            usage: { costUsd: 0.2, durationMs: 500 },
          }),
        },
      ],
    });

    const doc = await exported(service);

    expect(doc.calls).toHaveLength(1);
    expect(doc.calls[0]).toMatchObject({ callId: 'call-3', turns: 2 });
    expect(doc.calls[0]?.costUsd).toBeCloseTo(0.7);
    expect(doc.calls[0]?.estimatedCostUsd).toBeNull();
  });

  it('reads no waterfall and carries no calls for a 1:1 chat', async () => {
    const { service, fold } = build();

    const doc = await exported(service);

    expect(fold).not.toHaveBeenCalled();
    expect(doc.calls).toEqual([]);
  });

  it('404s on a run that does not exist', async () => {
    const { service } = build({ runExists: false });

    await expect(service.export('nope')).rejects.toThrow(NotFoundException);
  });
});
