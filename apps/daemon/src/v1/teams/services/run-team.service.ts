import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import {
  assertTeamRun,
  isAgentChatRun,
  librarySlugOf,
} from '../../agents/utils/run-kind';
import { HomeAsks } from '../../machines/services/home-asks.service';
import type { Run } from '../../runs/entity/run.entity';
import type { AgentKind } from '../../runs/runs.types';
import type {
  RunTeamSnapshotWire,
  SetRunMemberConnectionsRequest,
  Team,
  TeamMember,
} from '../teams.types';
import { type AccountSwitches, accountSwitchesOf } from '../utils/agent-pool';
import { accountOf, sameAccount } from '../utils/member-account';
import { accountSwitchesIn } from '../utils/team-overlay';
import {
  parseTeamSnapshot,
  readTeamSnapshot,
  teamSnapshotOf,
} from '../utils/team-snapshot';
import { isUnattendedApproval, membersThatAsk } from '../utils/unattended';
import { CliProfilesService } from './cli-profiles.service';
import { TeamStoreService } from './team-store.service';

/**
 * The ONE answer to "which team does this existing run run" — its snapshot,
 * never the library's current copy.
 *
 * Every reader of an existing run's team goes through here — a follow-up pass,
 * the agents panel, the terminal handoff, a task's settle — because each one
 * that read the library on its own was a place an edit reached a run it must
 * not.
 *
 * A run made before runs kept a copy is FROZEN on its first read: the library
 * copy as it is at that moment is written onto the run and used from then on.
 * Chosen over refusing such a run (a live run could not be continued) and over
 * reading the library for it forever (the defect, kept for every run that
 * already exists).
 *
 * Only an EMPTY column is frozen. A copy this build cannot read is refused
 * with `TEAM_SNAPSHOT_UNREADABLE` rather than re-frozen: it is still the
 * team the run started with, and overwriting it with today's library copy
 * would run a different team under the old run's name — and destroy the only
 * record of the original while doing it.
 */
@Injectable()
export class RunTeamService implements OnModuleInit {
  private readonly logger = new Logger(RunTeamService.name);
  private readonly copies = new KeyedChain();
  /** By run and member, the questions of its Mac still out, and the newest one that was answered. */
  private readonly asking = new Map<
    string,
    { out: number; asked: number; answered: number }
  >();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly store: TeamStoreService,
    /** Names the profiles the copy names. Optional for the positional specs. */
    @Optional() private readonly cliProfiles?: CliProfilesService,
    @Optional() private readonly home?: HomeAsks,
  ) {}

  onModuleInit(): void {
    this.home?.answers('connections', (runId, { member }) =>
      this.switchesHere(runId, member),
    );
  }

  /**
   * The team a run runs. The run object passed in is updated too
   * when this freezes it, so a caller holding it sees the same copy.
   */
  async teamOf(
    run: Pick<Run, 'id' | 'teamSnapshot'> & { teamId: string },
    em?: EntityManager,
  ): Promise<Team> {
    const kept = parseTeamSnapshot(run.teamSnapshot);
    if (kept.state === 'readable') {
      return kept.team;
    }
    if (kept.state === 'unreadable') {
      throw new ConflictException(
        'TEAM_SNAPSHOT_UNREADABLE',
        `The copy of the team run ${run.id} started with cannot be read by this version (${kept.reason}). It is left as it is rather than replaced by the library's current '${run.teamId}', which may not be the team this run ran.`,
      );
    }
    if (librarySlugOf(run.teamId) === null) {
      throw new ConflictException(
        'TEAM_SNAPSHOT_UNREADABLE',
        `The team of run ${run.id} lives only in its own copy, and that copy is missing.`,
      );
    }
    const { team } = await this.store.get(run.teamId);
    const snapshot = teamSnapshotOf(team);
    // Freezing a copy on first READ is not activity in the run — see
    // `RunDao.updateWithoutActivity`.
    await this.runDao.updateWithoutActivity(
      run.id,
      { teamSnapshot: snapshot },
      em,
    );
    run.teamSnapshot = snapshot;
    return team;
  }

  /**
   * Whether a thread may stop and wait for a person's approval: a chat in any
   * mode but `auto`, a team run with a member that asks or a team copy this
   * build cannot read.
   */
  async mayAsk(run: Run, em?: EntityManager): Promise<boolean> {
    if (run.teamId === null) {
      return !isUnattendedApproval(run.approval);
    }
    try {
      const team = await this.teamOf(assertTeamRun(run, run.id), em);
      return membersThatAsk(team).length > 0;
    } catch {
      return true;
    }
  }

  /**
   * The connection switches `member` runs under on `account`, as they stand
   * NOW: those of the saved team or agent it is of, which a chat follows from
   * its next turn, else those of the run's own copy — a team kept nowhere else,
   * a member that joined here, a file that is gone or does not read.
   */
  async connectionSwitchesOf(
    runId: string,
    member: TeamMember,
  ): Promise<AccountSwitches> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (!run || run.teamId === null) {
      return accountSwitchesOf(member, member);
    }
    if (run.home) {
      return this.switchesAtHome(run, member, em);
    }
    const saved = await this.savedMemberOf(run, member.id).catch(
      (error: unknown) => {
        this.logger.warn(
          `run ${runId} keeps its own copy of the MCP servers of ${member.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
        return null;
      },
    );
    const kept =
      saved ??
      (await this.teamOf(assertTeamRun(run, runId), em)).members.find(
        ({ id }) => id === member.id,
      ) ??
      member;
    return accountSwitchesOf(kept, member);
  }

  /**
   * Those of the Geniro the chat was started from, which keeps the saved team
   * or agent. The run's own copy holds the last it said, for while it is away.
   * An answer a later question overtook says what was so before: asked again.
   */
  private async switchesAtHome(
    run: Run,
    member: TeamMember,
    em: EntityManager,
  ): Promise<AccountSwitches> {
    if (this.home?.isConnected(run.id) !== true) {
      return this.heldSwitchesOf(run, member, em);
    }
    const key = `${run.id}::${member.id}`;
    const asking = this.asking.get(key) ?? {
      out: 0,
      asked: 0,
      answered: 0,
    };
    this.asking.set(key, asking);
    asking.out += 1;
    try {
      let turn: number;
      let switches: AccountSwitches | null;
      do {
        asking.asked += 1;
        turn = asking.asked;
        ({ switches } = await this.home.ask(run.id, {
          kind: 'connections',
          member: { id: member.id, agent: member.agent },
        }));
        await this.keepNewest(run.id, member, { asking, turn, switches });
      } while (turn < asking.answered);
      if (switches !== null) {
        return switches;
      }
    } catch (error) {
      this.logger.warn(
        `run ${run.id} goes on with the connections it knew for ${member.id}: ${String(error)}`,
      );
    } finally {
      asking.out -= 1;
      if (asking.out === 0) {
        this.asking.delete(key);
      }
    }
    const now = this.em.fork();
    return this.heldSwitchesOf(await this.require(run.id, now), member, now);
  }

  private async heldSwitchesOf(
    run: Run,
    member: TeamMember,
    em: EntityManager,
  ): Promise<AccountSwitches> {
    const team = await this.teamOf(assertTeamRun(run, run.id), em);
    return accountSwitchesOf(
      team.members.find(({ id }) => id === member.id) ?? member,
      member,
    );
  }

  private keepNewest(
    runId: string,
    member: TeamMember,
    {
      asking,
      turn,
      switches,
    }: {
      asking: { answered: number };
      turn: number;
      switches: AccountSwitches | null;
    },
  ): Promise<void> {
    return this.changing(runId, async () => {
      if (turn < asking.answered) {
        return;
      }
      if (switches !== null) {
        await this.keepAnswer(runId, member, switches);
      }
      asking.answered = turn;
    });
  }

  private async keepAnswer(
    runId: string,
    member: TeamMember,
    switches: AccountSwitches,
  ): Promise<void> {
    const em = this.em.fork();
    const run = await this.require(runId, em);
    const held = await this.heldSwitchesOf(run, member, em);
    if (JSON.stringify(switches) !== JSON.stringify(held)) {
      await this.keepConnections(run, member.id, {
        mcpDisabled: switches.mcpDisabled ?? [],
        mcpRegistryDisabled: switches.mcpRegistryDisabled ?? [],
        mcpAllowed: switches.mcpAllowed,
        mcpByAccount: [],
      });
    }
  }

  private async require(runId: string, em: EntityManager): Promise<Run> {
    return assertTeamRun(await this.runDao.getById(runId, em), runId);
  }

  /** One change of a run's own copy of its team at a time: each writes the whole copy, so it reads it first in here. */
  changing<T>(runId: string, change: () => Promise<T>): Promise<T> {
    return this.copies.run(runId, change);
  }

  private async switchesHere(
    runId: string,
    { id, agent }: { id: string; agent: AgentKind },
  ): Promise<{ switches: AccountSwitches | null }> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const saved =
      run === null ? null : await this.savedMemberOf(run, id).catch(() => null);
    return {
      switches: saved === null ? null : accountSwitchesOf(saved, { agent }),
    };
  }

  private async savedMemberOf(
    run: Run,
    memberId: string,
  ): Promise<TeamMember | null> {
    if (run.home) {
      return null;
    }
    if (isAgentChatRun(run)) {
      if (run.agentId !== memberId || !hasOneMember(run)) {
        return null;
      }
      const { agents } = await this.store.files();
      return {
        id: memberId,
        ...this.store.agents.wireOf(agents, memberId).agent,
      };
    }
    const slug = run.teamChild ?? librarySlugOf(run.teamId);
    return slug === null
      ? null
      : (this.store
          .wireOf(await this.store.files(), slug)
          .team.members.find(({ id }) => id === memberId) ?? null);
  }

  /**
   * `next` as the run's own copy is to hold it. A chat with one saved agent
   * follows that agent's file; a second one makes it a team kept in this chat
   * alone, so the first keeps from then on what its file says at that moment.
   */
  async asKeptHere(run: Run, next: Team): Promise<Team> {
    const { agentId } = run;
    if (
      !isAgentChatRun(run) ||
      agentId === null ||
      !hasOneMember(run) ||
      next.members.length < 2
    ) {
      return next;
    }
    const saved = await this.savedMemberOf(run, agentId).catch(() => null);
    return saved === null
      ? next
      : {
          ...next,
          members: next.members.map((member) =>
            member.id === agentId
              ? {
                  ...member,
                  mcpDisabled: saved.mcpDisabled,
                  mcpRegistryDisabled: saved.mcpRegistryDisabled,
                  mcpAllowed: saved.mcpAllowed,
                  mcpByAccount:
                    saved.mcpByAccount ??
                    (saved.pool ?? []).flatMap(accountSwitchesIn),
                }
              : member,
          ),
        };
  }

  /** Writes the connection switches of one member of the run's own copy, for a member no saved team or agent holds. */
  async setConnections(
    runId: string,
    memberId: string,
    { mcpAllowed, ...switches }: SetRunMemberConnectionsRequest,
  ): Promise<void> {
    await this.changing(runId, () =>
      this.setConnectionsNow(runId, memberId, {
        ...switches,
        mcpAllowed: mcpAllowed ?? undefined,
      }),
    );
  }

  private async setConnectionsNow(
    runId: string,
    memberId: string,
    switches: Partial<TeamMember>,
  ): Promise<void> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    const team = await this.teamOf(run, em);
    if (!team.members.some(({ id }) => id === memberId)) {
      throw new NotFoundException(
        'TEAM_MEMBER_NOT_FOUND',
        `run ${runId} has no member '${memberId}'`,
      );
    }
    if ((await this.savedMemberOf(run, memberId).catch(() => null)) !== null) {
      throw new ConflictException(
        'CONNECTIONS_SAVED_ELSEWHERE',
        `the MCP servers of '${memberId}' are those of its saved team or agent, and change there`,
      );
    }
    await this.keepConnections(run, memberId, switches);
  }

  /** Only inside {@link changing}, with `run` read there. */
  private async keepConnections(
    run: Run,
    memberId: string,
    switches: Partial<TeamMember>,
  ): Promise<void> {
    const team = await this.teamOf(assertTeamRun(run, run.id));
    await this.runDao.updateWithoutActivity(
      run.id,
      {
        teamSnapshot: teamSnapshotOf({
          ...team,
          members: team.members.map((member) =>
            member.id === memberId ? { ...member, ...switches } : member,
          ),
        }),
      },
      this.em.fork(),
    );
  }

  /** The members with the connection switches each runs under now, account by account, in place of the ones copied at the start. */
  private async withConnectionsNow(
    run: Run,
    members: readonly TeamMember[],
  ): Promise<TeamMember[]> {
    return Promise.all(
      members.map(async (member) => {
        const saved = await this.savedMemberOf(run, member.id).catch(
          () => null,
        );
        const here = spelledAs(member, saved ?? member);
        return saved === null
          ? here
          : {
              ...here,
              mcpDisabled: saved.mcpDisabled,
              mcpRegistryDisabled: saved.mcpRegistryDisabled,
              mcpAllowed: undefined,
              mcpByAccount: [here, ...(here.pool ?? [])].map(
                ({ agent, configDir }) => ({
                  agent,
                  configDir,
                  ...accountSwitchesOf(saved, { agent, configDir }),
                }),
              ),
            };
      }),
    );
  }

  /** The run's copy as `GET /v1/teams/runs/:runId/team` answers it. */
  async snapshotOfRun(
    runId: string,
  ): Promise<Omit<RunTeamSnapshotWire, 'leadTakesApproval'>> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    const team = await this.teamOf(run, em);
    const members = await this.withConnectionsNow(run, team.members);
    const folders = members.flatMap((member) => [
      member.configDir,
      ...(member.pool ?? []).map((pool) => pool.configDir),
    ]);
    const profileNames: Record<string, string> = {};
    for (const folder of folders) {
      if (folder && this.cliProfiles !== undefined) {
        profileNames[folder] = this.cliProfiles.cardNameOf(folder);
      }
    }
    return {
      team: {
        ...team,
        members,
      },
      profileNames,
    };
  }
}

/** Whether the run's copy has only ever had one agent: one taken out stays in it. */
function hasOneMember(run: Run): boolean {
  return (readTeamSnapshot(run.teamSnapshot)?.members.length ?? 1) === 1;
}

/**
 * `member` naming each of its accounts as `kept`, where its switches are
 * kept, names the same folder: a chat holds a changed account by its real path,
 * and who reads both compares the words alone.
 */
function spelledAs(member: TeamMember, kept: TeamMember): TeamMember {
  const known = [...(kept.mcpByAccount ?? []), kept, ...(kept.pool ?? [])];
  const spelled = <T extends { agent: AgentKind; configDir?: string }>(
    holder: T,
  ): T => {
    const named = known.find((entry) =>
      sameAccount(accountOf(entry), accountOf(holder)),
    )?.configDir;
    return named === undefined ? holder : { ...holder, configDir: named };
  };
  return {
    ...spelled(member),
    ...(member.pool === undefined ? {} : { pool: member.pool.map(spelled) }),
  };
}
