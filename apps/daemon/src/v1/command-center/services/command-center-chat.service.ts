import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';

import type { RunWire } from '../../agents/chat.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatService } from '../../agents/services/chat.service';
import type { RunAgentCopy } from '../../agents/utils/run-agent-copy';
import {
  MANAGER_TITLE,
  UNTITLED_THREAD,
} from '../../agents/utils/thread-message-text';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { machineSilentSince } from '../../machines/utils/machine-state';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { TeamMember } from '../../teams/teams.types';
import { accountSwitchesOf } from '../../teams/utils/agent-pool';
import {
  memberApprovalOf,
  stricterApproval,
} from '../../teams/utils/approval-order';
import {
  PERMISSION_END_TOLD_MS,
  type RosterReason,
  type StartCommandCenterChatInput,
} from '../command-center.types';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { StandingPermissionDao } from '../dao/standing-permission.dao';
import type { CommandCenterRosterEntry } from '../entity/command-center-roster.entity';
import type { StandingPermission } from '../entity/standing-permission.entity';
import { composeManagerBrief } from '../utils/manager-brief';
import { ensureManagerFolder } from '../utils/manager-folder';
import { composeStatusSuffix, type StatusLine } from '../utils/status-suffix';
import { CommandCenterService } from './command-center.service';
import { CommandCenterEventBus } from './command-center-events.bus';
import { CommandCenterStartGroupsService } from './command-center-start-groups.service';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function copyOf(agent: TeamMember): RunAgentCopy {
  return {
    name: agent.name,
    agent: agent.agent,
    instructions: agent.instructions,
    character: agent.character,
    ...accountSwitchesOf(agent, agent),
  };
}

/** Of a thread's permissions, oldest first, what it goes by as far as anybody here knows. */
function permissionStateOf(
  rows: readonly StandingPermission[],
  now: number,
): StatusLine['permission'] {
  const open = rows.filter(
    ({ endedAt, endAskedAt, expiresAt }) =>
      endedAt === null && (endAskedAt !== null || expiresAt.getTime() > now),
  );
  const row = open.findLast(({ unconfirmed }) => !unconfirmed) ?? open.at(-1);
  if (row !== undefined) {
    return row.endAskedAt === null
      ? {
          until: row.expiresAt.toISOString(),
          ...(row.unconfirmed ? { unconfirmed: true } : {}),
        }
      : { endedAt: row.endAskedAt.toISOString(), unheard: true };
  }
  const last = rows.at(-1);
  return last === undefined
    ? null
    : { endedAt: (last.endedAt ?? last.expiresAt).toISOString() };
}

/** One roster row with the thread it names, as it stands now. */
export interface RosterThread {
  entry: CommandCenterRosterEntry;
  run: RunWire | null;
  /** Whether the thread has finished: its board column is `done` and it did not fail. */
  done: boolean;
}

/** What the manager's chat holds of the user's plugins (`v1/plugins`, which imports this module). */
export interface PluginMessagesSource {
  /** The plugin messages still open here, for each turn's prompt; null for none. */
  reference: (managerRunId: string) => Promise<string | null>;
  opened: (managerRunId: string) => Promise<void>;
}

/**
 * The command center's manager: one ordinary chat for the whole app, hidden
 * from the sidebar (`Run.commandCenter`), and the roster of threads it
 * manages. The roster follows the board's active set, which a thread leaves
 * only when it is archived or deleted. Every change to it rewrites the brief,
 * which respawns the manager's CLI and costs its prompt cache, so statuses,
 * which move all the time, ride each turn's prompt instead.
 */
@Injectable()
export class CommandCenterChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommandCenterChatService.name);
  private opening: Promise<RunWire> | null = null;
  private subscription: Subscription | null = null;
  private userInstructions = '';
  private pluginMessages: PluginMessagesSource | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly agents: AgentEventBus,
    private readonly roster: CommandCenterRosterDao,
    private readonly board: CommandCenterService,
    private readonly events: CommandCenterEventBus,
    private readonly library: TeamOverlayService,
    private readonly links: MachineLinks,
    private readonly groups: CommandCenterStartGroupsService,
    private readonly permissions: StandingPermissionDao,
  ) {}

  onModuleInit(): void {
    this.chats.useCommandCenter({
      brief: (managerRunId) => this.briefFor(managerRunId),
      statusSuffix: async (chatRunId, turn) => {
        const manages = (await this.board.managerRunId()) === chatRunId;
        const parts = [
          manages ? await this.statusSuffixFor(chatRunId) : null,
          manages ? await this.pluginReference(chatRunId) : null,
          await this.groups.turnNote(chatRunId, turn),
        ].filter((part) => part !== null);
        return parts.length === 0 ? null : parts.join('\n\n');
      },
      standingCardIds: (chatRunId) => this.groups.standingCardIds(chatRunId),
    });
    this.subscription = this.agents.allDeleted().subscribe((runId) => {
      void this.roster.deleteOf(runId).catch((error: unknown) => {
        this.logger.warn(
          `roster of ${runId} not dropped with it: ${messageOf(error)}`,
        );
      });
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  usePluginMessages(source: PluginMessagesSource): void {
    this.pluginMessages = source;
  }

  private async pluginReference(managerRunId: string): Promise<string | null> {
    try {
      return (await this.pluginMessages?.reference(managerRunId)) ?? null;
    } catch (error) {
      this.logger.warn(
        `the manager was not told of its plugin messages: ${messageOf(error)}`,
      );
      return null;
    }
  }

  /**
   * The manager chat: the one that exists, or a new one. The composer
   * settings apply only to a chat being created.
   */
  open(input: StartCommandCenterChatInput): Promise<RunWire> {
    if (this.opening !== null) {
      return this.opening;
    }
    const started = this.openOnce(input)
      .then(async (run) => {
        await this.pluginMessages?.opened(run.id);
        return run;
      })
      .finally(() => {
        this.opening = null;
      });
    this.opening = started;
    return started;
  }

  /** **Destructive and irreversible**: discard the manager chat and its roster. */
  reset(): Promise<{ deleted: number }> {
    return this.chats.deleteCommandCenterChats();
  }

  /**
   * The user's standing instructions for the manager, pushed by Electron main
   * from settings.json; read into the brief before each manager turn.
   */
  setInstructions(instructions: string): string {
    this.userInstructions = instructions;
    return this.userInstructions;
  }

  /**
   * Put threads on a manager's roster now, for a reason other than activity,
   * with the manager's note when it gave one, watched when it asked to hear
   * when they finish.
   */
  async addToRoster(
    managerRunId: string,
    threadRunIds: readonly string[],
    reason: RosterReason,
    note: string | null = null,
    watch = false,
  ): Promise<void> {
    const joined = await this.roster.join(
      managerRunId,
      threadRunIds,
      reason,
      new Date(),
    );
    if (watch) {
      await this.roster.setWatch(managerRunId, threadRunIds, true);
    }
    if (note !== null) {
      for (const threadRunId of threadRunIds) {
        await this.roster.setNote(managerRunId, threadRunId, note);
      }
    }
    if (joined || note !== null) {
      this.events.publishChanged([...threadRunIds], 'roster');
    }
  }

  /**
   * The roster's threads as they stand, after bringing it in line with the
   * board — with `projectId`, a project's own chat's, which holds that
   * project's threads alone.
   */
  async rosterThreads(
    managerRunId: string,
    projectId: string | null = null,
  ): Promise<RosterThread[]> {
    const active = await this.syncRoster(managerRunId, projectId);
    const rows = (await this.roster.listOf(managerRunId)).filter(
      (row) => row.leftAt === null,
    );
    const known = new Map(active.map((run) => [run.id, run]));
    const missing = rows
      .map((row) => row.threadRunId)
      .filter((id) => !known.has(id));
    if (missing.length > 0) {
      const [chats, teams] = await Promise.all([
        this.chats.listChats('all', { runIds: missing }),
        this.executor.listRuns('all', { runIds: missing }),
      ]);
      for (const run of [...chats, ...teams]) {
        known.set(run.id, run);
      }
    }
    const runs = rows.flatMap((row) => {
      const run = known.get(row.threadRunId);
      return run === undefined ? [] : [run];
    });
    const columns = await this.board.columnsOf(runs);
    return rows.map((entry) => ({
      entry,
      run: known.get(entry.threadRunId) ?? null,
      done:
        columns.get(entry.threadRunId) === 'done' &&
        known.get(entry.threadRunId)?.status !== 'failed',
    }));
  }

  private async openOnce(input: StartCommandCenterChatInput): Promise<RunWire> {
    const folder = ensureManagerFolder();
    const existing = await this.chats.findCommandCenterChat();
    if (existing !== null) {
      await this.chats.refreshTeamInstructions(
        existing.id,
        await this.briefFor(existing.id),
      );
      const moved = await this.chats.moveChatFolder(existing.id, folder);
      return moved
        ? ((await this.chats.findCommandCenterChat()) ?? existing)
        : existing;
    }
    const { agentId, ...chips } = input;
    const agent = agentId === undefined ? null : await this.agentOf(agentId);
    const copy = agent === null ? null : copyOf(agent);
    return this.chats.createChat({
      ...chips,
      ...(agent === null
        ? {
            approval:
              input.approval === 'plan'
                ? input.approval
                : this.chats.offeredApproval(input.agentKind, input.approval),
          }
        : this.settingsOf(agent, input)),
      ...(agent === null || copy === null
        ? {}
        : { agent: { id: agent.id, copy } }),
      cwd: folder,
      title: MANAGER_TITLE,
      projectId: null,
      groupId: null,
      commandCenter: true,
      teamInstructions: composeManagerBrief([], this.userInstructions, copy),
    });
  }

  /** The saved agent as the manager would run it. Refuses one that is gone, does not read or lives in one project. */
  private async agentOf(agentId: string): Promise<TeamMember> {
    const { team } = await this.library.agentAlone(agentId, null);
    return team.members[0]!;
  }

  /**
   * The agent's own model, account and compaction in place of the ones sent,
   * and the stricter of its approvals and the manager's: neither side is made
   * freer by the other. Reading alone is stricter than any agent's own, so
   * `plan` goes through as sent, and a CLI without it refuses the chat.
   */
  private settingsOf(
    agent: TeamMember,
    input: StartCommandCenterChatInput,
  ): Pick<
    StartCommandCenterChatInput,
    | 'agentKind'
    | 'model'
    | 'approval'
    | 'effort'
    | 'contextWindow'
    | 'autoCompactPercent'
    | 'modelParameters'
    | 'configDir'
  > {
    const own = this.chats.offeredApproval(agent.agent, input.approval);
    return {
      agentKind: agent.agent,
      model: agent.model,
      effort: agent.effort,
      contextWindow: agent.contextWindow,
      autoCompactPercent: agent.autoCompactPercent,
      modelParameters: agent.modelParameters,
      configDir: agent.configDir,
      approval:
        input.approval === 'plan'
          ? input.approval
          : stricterApproval(
              agent.approval,
              memberApprovalOf(this.chats.initialApproval(agent.agent, own)),
            ),
    };
  }

  /** Bring the roster in line with the board's active set and answer that set. */
  async syncRoster(
    managerRunId: string,
    projectId: string | null = null,
  ): Promise<RunWire[]> {
    const { runs: active } = await this.board.activeThreads();
    const runs =
      projectId === null
        ? active
        : active.filter((run) => run.project?.id === projectId);
    const rows = await this.roster.listOf(managerRunId);
    const onRoster = new Set(
      rows.filter((row) => row.leftAt === null).map((row) => row.threadRunId),
    );
    const activeIds = new Set(runs.map((run) => run.id));
    const additions = runs
      .map((run) => run.id)
      .filter((id) => !onRoster.has(id));
    const removals = [...onRoster].filter((id) => !activeIds.has(id));
    const now = new Date();
    const added = await this.roster.join(managerRunId, additions, 'auto', now);
    if (removals.length > 0) {
      await this.roster.leave(managerRunId, removals, now);
    }
    if (added || removals.length > 0) {
      this.events.publishChanged([...additions, ...removals], 'roster');
    }
    return runs;
  }

  private async briefFor(managerRunId: string): Promise<string> {
    const agent = await this.chats.followSavedAgent(managerRunId, async (id) =>
      copyOf(await this.agentOf(id)),
    );
    const threads = await this.rosterThreads(managerRunId);
    return composeManagerBrief(
      threads.map(({ entry, run }) => ({
        handle: entry.handle,
        title: run?.title ?? UNTITLED_THREAD,
        project: run?.project?.name ?? null,
        reason: entry.reason,
        note: entry.note,
      })),
      this.userInstructions,
      agent,
    );
  }

  private async statusSuffixFor(managerRunId: string): Promise<string | null> {
    const threads = await this.rosterThreads(managerRunId);
    const runs = threads.flatMap(({ run }) => (run === null ? [] : [run]));
    const now = Date.now();
    const [cards, permissions] = await Promise.all([
      this.board.cardsOf(managerRunId, runs, now),
      this.permissions.listOf(
        runs.map(({ id }) => id),
        new Date(now - PERMISSION_END_TOLD_MS),
      ),
    ]);
    const byRun = new Map(cards.map((card) => [card.run.id, card]));
    return composeStatusSuffix(
      threads.flatMap(({ entry, run }) => {
        const card = run === null ? undefined : byRun.get(run.id);
        if (card === undefined) {
          return [];
        }
        const pullRequest = card.run.pullRequests.find((pr) => pr.opened);
        const last = card.run.lastActivityAt;
        const since = card.run.machine
          ? machineSilentSince(card.run.machine, this.links.all())
          : null;
        return [
          {
            handle: entry.handle,
            column: card.column,
            pullRequest: pullRequest?.number ?? null,
            lastActivityAt: last === null ? null : Date.parse(last),
            awaitingReply: card.contact.awaitingReply,
            silentSince: since === null ? null : Date.parse(since),
            permission: permissionStateOf(
              permissions.filter(
                ({ threadRunId }) => threadRunId === card.run.id,
              ),
              now,
            ),
          },
        ];
      }),
      now,
    );
  }
}
