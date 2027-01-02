import { NotFoundException } from '@packages/common';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  HostRowWire,
  HostWake,
  HostWakeOwner,
  RunStatusEvent,
  ThreadListFilter,
} from '../../agents/chat.types';
import type { ItemDao } from '../../agents/dao/item.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import type { HostWakeBus } from '../../agents/services/host-wake.bus';
import type { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import type { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import type { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import {
  noHomeAsks,
  noMachineActs,
} from '../../machines/__tests__/no-machine-acts';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { Run } from '../../runs/entity/run.entity';
import type {
  TeamExecutorService,
  ThreadMessageJoin,
} from './team-executor.service';
import { ThreadDeliveryService } from './thread-delivery.service';

const rows = vi.hoisted(() => ({
  written: [] as {
    runId: string;
    memberId: string | null;
    payload: HostRowWire;
  }[],
}));

vi.mock('../../agents/utils/persist-item', () => ({
  persistItemAndEmit: async (
    _deps: unknown,
    _em: unknown,
    row: { runId: string; memberId: string | null; payload: HostRowWire },
  ) => {
    rows.written.push(row);
  },
}));

const SENDER = 'sender';
const TARGET = 'target';

const from: HostWakeOwner = {
  target: 'chat',
  runId: SENDER,
  memberId: 'agent',
  conversationId: null,
  caller: 'agent',
};

interface Row {
  id: string;
  fromRunId: string;
  fromTitle: string;
  fromMember: string | null;
  text: string;
  wake: boolean;
  wokeAt: Date | null;
  wakes: number;
  reason: string | null;
  status: 'waiting' | 'delivered' | 'cancelled';
  deliveryId: string | null;
}

function runOf(extra: Partial<Run> = {}): Run {
  return {
    id: TARGET,
    title: 'Target',
    status: 'completed',
    teamId: null,
    agentKind: 'claude',
    archivedAt: null,
    projectId: null,
    cwd: '/tmp',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    editsTeamSlug: null,
    editsProjectId: null,
    analysisSourceRunId: null,
    analysisTeamSlug: null,
    promptCacheExpiresAt: null,
    promptCacheTtlMs: null,
    contextTokens: null,
    contextWindowTokens: null,
    ...extra,
  } as Run;
}

function harness(
  target: Partial<Run> = {},
  opts: {
    interrupts?: boolean;
    running?: boolean;
    wakes?: number;
    joins?: number;
  } = {},
) {
  const runs = new Map<string, Run>([
    [TARGET, runOf(target)],
    [SENDER, runOf({ id: SENDER, title: 'Sender' })],
  ]);
  const messages: Row[] = [];
  const credits: {
    fromRunId: string;
    toRunId: string;
    until: Date;
    spent: boolean;
  }[] = [];
  let nextId = 0;
  const inbox = {
    onTurnStarted: () => undefined,
    accept: vi.fn(
      async (draft: {
        text: string;
        from: HostWakeOwner;
        toRunId: string;
        replyCreditUntil?: Date | null;
      }) => {
        if (draft.replyCreditUntil) {
          credits.push({
            fromRunId: draft.from.runId,
            toRunId: draft.toRunId,
            until: draft.replyCreditUntil,
            spent: false,
          });
        }
        const row: Row = {
          id: `m${(nextId += 1)}`,
          fromRunId: draft.from.runId,
          fromTitle: 'Sender',
          fromMember: null,
          text: draft.text,
          wake: true,
          wokeAt: null,
          wakes: 0,
          reason: null,
          status: 'waiting',
          deliveryId: null,
        };
        messages.push(row);
        return row;
      },
    ),
    listOwed: vi.fn(async () =>
      messages.filter(
        (row) =>
          row.status === 'waiting' &&
          (row.reason === null ||
            row.reason === 'running_turn' ||
            row.reason === 'question' ||
            row.reason === 'sender_opted_out'),
      ),
    ),
    owedRunIds: vi.fn(async () =>
      messages.some((row) => row.status === 'waiting') ? [TARGET] : [],
    ),
    markDelivered: vi.fn(
      async (_run: string, ids: string[], deliveryId: string | null) => {
        for (const row of messages) {
          if (ids.includes(row.id)) {
            row.status = 'delivered';
            row.deliveryId = deliveryId;
          }
        }
      },
    ),
    returnDropped: vi.fn(async (ids: string[]) => {
      const back = messages.filter(
        (row) => row.deliveryId !== null && ids.includes(row.deliveryId),
      );
      for (const row of back) {
        row.status = 'waiting';
        row.deliveryId = null;
        row.reason = 'running_turn';
      }
      return {
        deliveryIds: ids.filter(() => back.length > 0),
        titles: back.map((row) => row.fromTitle),
      };
    }),
    setReason: vi.fn(
      async (_run: string, ids: string[], reason: string | null) => {
        for (const row of messages) {
          if (ids.includes(row.id)) {
            row.reason = reason;
          }
        }
      },
    ),
    markWoken: vi.fn(async (_run: string, { id }: { id: string }) => {
      const row = messages.find((message) => message.id === id);
      if (row) {
        row.wokeAt = new Date();
        row.wakes += 1;
      }
    }),
    waitingMessage: vi.fn(async (_run: string, messageId: string) => {
      const row = messages.find(
        (message) => message.id === messageId && message.status === 'waiting',
      );
      if (row === undefined) {
        throw new NotFoundException('THREAD_MESSAGE_NOT_FOUND', 'gone');
      }
      return row;
    }),
    spendReplyCredit: vi.fn(async (fromRunId: string, toRunId: string) => {
      const credit = credits.find(
        (row) =>
          row.fromRunId === fromRunId &&
          row.toRunId === toRunId &&
          !row.spent &&
          row.until.getTime() > Date.now(),
      );
      if (credit === undefined) {
        return false;
      }
      credit.spent = true;
      return true;
    }),
    awaitingRepliesFrom: vi.fn(
      async (fromRunId: string) =>
        new Set(
          credits
            .filter(
              (row) =>
                row.fromRunId === fromRunId &&
                !row.spent &&
                row.until.getTime() > Date.now(),
            )
            .map((row) => row.toRunId),
        ),
    ),
    wakesInLastHour: vi.fn(async () => opts.wakes ?? 0),
    joinsInLastHour: vi.fn(async () => opts.joins ?? 0),
  };
  const chats = {
    sendMessage: vi.fn(async () => ({})),
    awaitsCardAnswer: vi.fn(() => false),
  };
  const approvals = {
    awaitingFor: vi.fn((): 'question' | 'approval' | null => null),
    onAnswered: () => undefined,
  };
  let turnEnded: (runId: string, caller: string) => void = () => undefined;
  const executor = {
    joinThreadMessage: vi.fn(
      async (_run: string, _join: ThreadMessageJoin) => 'idle',
    ),
    wakeLeadForThreadMessage: vi.fn(async () => 'woken'),
    threadLeadCaller: vi.fn(async () => 'lead'),
    memberNameOf: vi.fn(async () => 'Lead'),
    leadCacheFacts: vi.fn(async () => null),
    onConversationTurnEnded: (
      listener: (runId: string, caller: string) => void,
    ) => {
      turnEnded = listener;
      return () => undefined;
    },
  };
  const listThreads = vi.fn(async (filter: ThreadListFilter) => ({
    runs: [...runs.values()]
      .filter((run) => run.id !== filter.excludeRunId)
      .map((run) => ({
        run,
        lastActivityAt: run.id === TARGET ? new Date(5_000) : null,
        lastUserMessageAt: null,
      })),
    next: filter.limit < runs.size - 1 ? { rank: 1, sortAt: 7, id: 'x' } : null,
  }));
  const published: HostWake[] = [];
  const statuses = new Subject<RunStatusEvent>();
  const service = new ThreadDeliveryService(
    { fork: () => ({}) } as never,
    {
      getById: async (id: string) => runs.get(id) ?? null,
      listThreads,
    } as unknown as RunDao,
    {
      listAll: async () => [{ id: 'p1', name: 'One' }],
    } as unknown as ProjectDao,
    inbox as unknown as ThreadInboxService,
    chats as unknown as ChatService,
    approvals as unknown as ApprovalRegistry,
    executor as unknown as TeamExecutorService,
    { has: () => opts.running === true } as unknown as ProcessRegistry,
    {
      all: () =>
        new Map([
          [
            'claude',
            {
              getConfig: () => ({
                followUp: {
                  unavailableReason: null,
                  interrupts: opts.interrupts === true,
                },
              }),
            },
          ],
        ]),
    } as unknown as AgentAdapterRegistry,
    {
      publish: (wake: HostWake) => {
        published.push(wake);
      },
    } as unknown as HostWakeBus,
    { allStatuses: () => statuses.asObservable() } as unknown as AgentEventBus,
    {} as ItemDao,
    {} as ItemCallIndexService,
    { reserve: async () => 1 } as unknown as ItemSeqAllocator,
    noMachineActs(),
    noHomeAsks(),
  );
  service.onModuleInit();
  return {
    service,
    runs,
    credits,
    listThreads,
    messages,
    inbox,
    chats,
    approvals,
    executor,
    published,
    settle: async (status: RunStatusEvent['status'], runId = TARGET) => {
      statuses.next({ runId, status });
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    },
    endTurn: async (caller: string) => {
      turnEnded(TARGET, caller);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    },
    send: (text = 'hello') => service.send({ from, toRunId: TARGET, text }),
    storeQuiet: (id = 'quiet') => {
      const row: Row = {
        id,
        fromRunId: SENDER,
        fromTitle: 'Sender',
        fromMember: null,
        text: 'hello',
        wake: false,
        wokeAt: null,
        wakes: 0,
        reason: 'sender_opted_out',
        status: 'waiting',
        deliveryId: null,
      };
      messages.push(row);
      return row;
    },
  };
}

beforeEach(() => {
  rows.written.length = 0;
});

describe('ThreadDeliveryService.send stamps the sender row with the origin it is given', () => {
  it('writes the origin on the sender system row as its top-level scriptCallId', async () => {
    const h = harness();

    await h.service.send({
      from,
      toRunId: TARGET,
      text: 'hello',
      origin: { scriptCallId: 'x1#3' },
    });

    const sender = rows.written.find((row) => row.runId === SENDER);
    expect(sender?.payload.threadMessageSent).toBeDefined();
    expect(sender?.payload).toMatchObject({ scriptCallId: 'x1#3' });
  });

  it('writes the sender row with no scriptCallId for a message sent outside any script', async () => {
    const h = harness();

    await h.service.send({ from, toRunId: TARGET, text: 'hello' });

    const sender = rows.written.find((row) => row.runId === SENDER);
    expect(sender?.payload.threadMessageSent).toBeDefined();
    expect(sender?.payload).not.toHaveProperty('scriptCallId');
  });

  it('keeps the origin out of the message the receiving thread is handed', async () => {
    const h = harness();

    await h.service.send({
      from,
      toRunId: TARGET,
      text: 'hello',
      origin: { scriptCallId: 'x1#3' },
    });

    const [draft] = h.inbox.accept.mock.calls[0] ?? [];
    expect(draft).not.toHaveProperty('origin');
    expect(draft).not.toHaveProperty('scriptCallId');
  });
});
