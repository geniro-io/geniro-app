import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import {
  type RunAgentRow,
  RunAgentRowSchema,
  type RunCallState,
  type RunItemEvent,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { RunStateService } from '../../agents/services/run-state.service';
import { UsersWordsService } from '../../agents/services/users-words.service';
import {
  type PendingAgentCall,
  readPendingCalls,
} from '../../agents/utils/chat-team';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import type { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { triggerMemberId } from '../utils/team-roster';
import { readTeamSnapshot } from '../utils/team-snapshot';
import { startableChatReason } from './chat-team.service';

/** How long a burst of rows is gathered before the chat's agents are read again. */
const GATHER_MS = 150;

const MOVING: ReadonlySet<ItemKind> = new Set<ItemKind>([
  'call_started',
  'call_result',
  'message',
  'approval_request',
  'approval_verdict',
  'unanswerable',
  'system',
  'status',
  'turn_complete',
]);

/** A row as the column keeps it: one that never began has no call to say when it ended. */
const StoredRowSchema = RunAgentRowSchema.extend({
  endedAt: z.string().optional(),
});
type StoredRow = z.infer<typeof StoredRowSchema>;

function readStored(column: string | null): StoredRow[] {
  try {
    const parsed = z
      .array(StoredRowSchema)
      .safeParse(JSON.parse(column ?? '[]'));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/**
 * The agents under an ordinary chat in the list (`Run.agentRows`), and their
 * one writer. A row is a conversation of the chat's lead with an agent; which
 * stand: every one still going, and those over since the user last typed here.
 */
@Injectable()
export class RunAgentRowsService implements OnModuleInit {
  private readonly logger = new Logger(RunAgentRowsService.name);
  private readonly turns = new KeyedChain();
  private readonly followed = new Set<string>();
  private readonly gathering = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly state: RunStateService,
    private readonly words: UsersWordsService,
    private readonly bus: AgentEventBus,
    private readonly profiles: ProfileIdentityService,
  ) {}

  onModuleInit(): void {
    this.bus.all().subscribe((event) => this.noteItem(event));
    this.bus.allStatuses().subscribe(({ runId, status, callsWaiting }) => {
      if (status !== null || callsWaiting !== undefined) {
        this.soon(runId);
      }
    });
    this.bus.allDeleted().subscribe((runId) => {
      this.followed.delete(runId);
      clearTimeout(this.gathering.get(runId));
      this.gathering.delete(runId);
    });
  }

  /** After listen: rows as the previous daemon left them, read against what its stop closed. */
  async restore(): Promise<void> {
    const runs = await this.runDao.listRunsWithAgentRows(this.em.fork());
    for (const { id } of await this.profiles.ownedOf(runs)) {
      await this.refresh(id);
    }
  }

  /** Read this chat's agents again and tell every client when what they show changed. */
  refresh(runId: string): Promise<void> {
    return this.turns.run(runId, () => this.write(runId, []));
  }

  /** An accepted start that ended without beginning: refused for good, or taken back. */
  ended(
    runId: string,
    call: PendingAgentCall,
    status: 'failed' | 'cancelled',
    line: string | null,
  ): Promise<void> {
    return this.turns.run(runId, () =>
      this.write(runId, [
        {
          ...waitingRow(call),
          launchId: null,
          hold: null,
          status,
          line,
          endedAt: new Date().toISOString(),
        },
      ]),
    );
  }

  private noteItem({ runId, item }: RunItemEvent): void {
    if (item.kind === 'call_started') {
      this.followed.add(runId);
    }
    if (
      MOVING.has(item.kind) &&
      (item.kind !== 'message' || item.role === 'user')
    ) {
      this.soon(runId);
    }
  }

  private soon(runId: string): void {
    if (!this.followed.has(runId) || this.gathering.has(runId)) {
      return;
    }
    this.gathering.set(
      runId,
      setTimeout(() => {
        this.gathering.delete(runId);
        void this.refresh(runId).catch((error: unknown) => {
          this.logger.error(
            `run ${runId}: its agents were not read again: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }, GATHER_MS).unref(),
    );
  }

  private async write(
    runId: string,
    over: readonly StoredRow[],
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      return;
    }
    const before = readStored(run.agentRows);
    const rows =
      run.archivedAt !== null || startableChatReason(run) !== null
        ? []
        : await this.rowsOf(run, [...before, ...over]);
    if (rows.length > 0) {
      this.followed.add(runId);
    }
    if (JSON.stringify(rows) === JSON.stringify(before)) {
      return;
    }
    await this.runDao.updateWithoutActivity(
      runId,
      { agentRows: rows.length === 0 ? null : JSON.stringify(rows) },
      em,
    );
    this.bus.publishRunStatus({
      runId,
      status: null,
      agentRows: rows.map((row) => RunAgentRowSchema.parse(row)),
    });
  }

  private async rowsOf(
    run: Run,
    before: readonly StoredRow[],
  ): Promise<StoredRow[]> {
    const since = await this.userSpokeAt(run.id);
    const stands = (endedAt: string | null | undefined): boolean =>
      endedAt === null || endedAt === undefined || Date.parse(endedAt) > since;
    const waiting = readPendingCalls(run.pendingAgentCalls).map(waitingRow);
    const begun = (await this.conversationsOf(run)).flatMap((calls) => {
      const newest = calls.at(-1)!;
      const out = calls.findLast(({ endedAt }) => endedAt === null);
      return stands((out ?? newest).endedAt) ? [this.begunRow(run, calls)] : [];
    });
    const begunIds = new Set(begun.map(({ id }) => id));
    const live = [
      ...begun,
      ...waiting.filter(({ id }) => !begunIds.has(id)),
      ...before.filter(
        ({ endedAt, id }) =>
          endedAt !== undefined && !begunIds.has(id) && stands(endedAt),
      ),
    ];
    const byId = new Map(live.map((row) => [row.id, row]));
    const order = [...new Set([...before.map(({ id }) => id), ...byId.keys()])];
    return order.flatMap((id) => byId.get(id) ?? []);
  }

  private async userSpokeAt(runId: string): Promise<number> {
    const typed = await this.words.lastTyped(runId);
    if (typed !== null) {
      return typed.typedAt;
    }
    const said = await this.itemDao.latestUserMessage(runId, this.em.fork());
    return said === null ? 0 : said.createdAt.getTime();
  }

  /** The lead's own conversations with the agents it called, oldest first. */
  private async conversationsOf(run: Run): Promise<RunCallState[][]> {
    const team = readTeamSnapshot(run.teamSnapshot);
    if (run.teamId === null || team === null) {
      return [];
    }
    const lead = triggerMemberId(team);
    const byCall = new Map<string, RunCallState[]>();
    const conversations: RunCallState[][] = [];
    for (const call of await this.state.callsOf(run.id)) {
      if (call.callerConversationId !== null || call.callerMemberId !== lead) {
        continue;
      }
      const conversation =
        call.thread === null ? undefined : byCall.get(call.thread);
      if (conversation === undefined) {
        const opened = [call];
        conversations.push(opened);
        byCall.set(call.callId, opened);
      } else {
        conversation.push(call);
        byCall.set(call.callId, conversation);
      }
    }
    return conversations;
  }

  private begunRow(run: Run, calls: readonly RunCallState[]): StoredRow {
    const first = calls[0]!;
    const call =
      calls.findLast(({ endedAt }) => endedAt === null) ?? calls.at(-1)!;
    const waits = call.activity?.waitsFor.map(({ kind }) => kind) ?? [];
    const name = readTeamSnapshot(run.teamSnapshot)?.members.find(
      ({ id }) => id === call.calleeMemberId,
    )?.name;
    return {
      id: first.launchId ?? first.callId,
      launchId: null,
      callId: call.callId,
      memberId: call.calleeMemberId,
      name: name ?? call.calleeMemberId ?? 'Agent',
      title: call.title ?? '',
      status: call.status,
      activity:
        call.activity === null
          ? null
          : { state: call.activity.state, waitsFor: call.activity.waitsFor },
      awaiting: waits.includes('user-question')
        ? 'answer'
        : waits.includes('approval')
          ? 'approval'
          : waits.includes('terminal')
            ? 'terminal'
            : null,
      hold: null,
      line: call.line,
      startedAt: call.startedAt,
    };
  }
}

function waitingRow(call: PendingAgentCall): RunAgentRow {
  return {
    id: call.launchId,
    launchId: call.launchId,
    callId: null,
    memberId: null,
    name: call.name,
    title: call.title,
    status: 'pending',
    activity: null,
    awaiting: null,
    hold: call.hold ?? null,
    line: null,
    startedAt: null,
  };
}
