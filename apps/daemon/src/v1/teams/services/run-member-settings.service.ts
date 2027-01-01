import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { HOST_NOUN } from '../../../utils/host-noun';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { readTeamDepartures } from '../../agents/utils/chat-team';
import { resolveValidConfigDir } from '../../agents/utils/resolve-config-dir';
import {
  assertTeamRun,
  isChatRun,
  type TeamRun,
} from '../../agents/utils/run-kind';
import type { Run } from '../../runs/entity/run.entity';
import type {
  RunTeamSnapshotWire,
  SetRunMemberApprovalRequest,
  SetRunMemberApprovalResult,
  SetRunMemberAutoCompactRequest,
  SetRunMemberAutoCompactResult,
  SetRunMemberSettingsRequest,
  SetRunMemberSettingsResult,
  Team,
  TeamMember,
} from '../teams.types';
import { heldTo } from '../utils/approval-order';
import {
  cliSettingsChanged,
  poolMemberPicked,
  sessionMoveOf,
  withApproval,
  withAutoCompact,
  withCliSettings,
} from '../utils/run-member-settings';
import { triggerMemberId } from '../utils/team-roster';
import { runTeamHashOf } from '../utils/team-snapshot';
import { shownNameOf } from './chat-team.service';
import { RunTeamService } from './run-team.service';
import { TeamExecutorService } from './team-executor.service';
import { TeamHealthService } from './team-health.service';

/**
 * The user's own change of one member's CLI, model, effort, profile
 * (`PUT /v1/teams/runs/:runId/members/:memberId/settings`) or auto-compact
 * threshold (`…/auto-compact`) in a running team, for that run only:
 * the run's team copy through `TeamExecutorService.changeRunTeam`, never the
 * library file, an overlay or the run's base copy. The lead is changed like
 * any member, so a run whose accounts are spent goes on on another one. A
 * pick that names another member of the agent pool moves the conversation to
 * that member as it stands; any other pick rewrites pool member 1.
 */
@Injectable()
export class RunMemberSettingsService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly runTeams: RunTeamService,
    private readonly executor: TeamExecutorService,
    private readonly health: TeamHealthService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly profiles: ProfileIdentityService,
  ) {}

  async change(
    runId: string,
    memberId: string,
    request: SetRunMemberSettingsRequest,
  ): Promise<SetRunMemberSettingsResult> {
    const { run, team, member } = await this.memberOf(runId, memberId);
    const picked = {
      agent: request.agent,
      model: request.model,
      effort: request.effort,
      configDir: this.configDirOf(request),
    };
    const updated = withCliSettings(member, picked);
    const runningOn = member.pool?.length
      ? await this.executor.ownPoolMember(runId, member)
      : 1;
    const other =
      runningOn === 1 ? null : poolMemberPicked(member, runningOn, picked);
    if (other !== null) {
      await this.executor.setOwnPoolMember(runId, memberId, other);
      return {
        changed: true,
        session: 'fresh',
        reaches: this.executor.hasLivePass(runId) ? 'now' : 'next-pass',
      };
    }
    if (!cliSettingsChanged(member, updated)) {
      return { changed: false, session: 'same', reaches: 'now' };
    }
    const next = replaceMember(team, updated);
    if ((await this.health.missingClis(next)).includes(request.agent)) {
      throw new BadRequestException(
        'CLI_NOT_INSTALLED',
        `${request.agent} is not installed on this ${HOST_NOUN}`,
      );
    }
    return {
      changed: true,
      session: runningOn === 1 ? sessionMoveOf(member, updated) : 'fresh',
      reaches: await this.write(run, next),
    };
  }

  /**
   * The threshold is the member's rather than one account's, so every pool slot
   * of the run's copy takes it and no conversation moves.
   */
  async changeAutoCompact(
    runId: string,
    memberId: string,
    request: SetRunMemberAutoCompactRequest,
  ): Promise<SetRunMemberAutoCompactResult> {
    const { run, team, member } = await this.memberOf(runId, memberId);
    const updated = withAutoCompact(member, request.autoCompactPercent);
    if (updated === member) {
      return { changed: false, reaches: 'now' };
    }
    return {
      changed: true,
      reaches: await this.write(run, replaceMember(team, updated)),
    };
  }

  /**
   * How a chat asks, changed after it started: its lead takes the mode, and no
   * agent it called stays freer than it.
   */
  async changeApproval(
    runId: string,
    memberId: string,
    { approval }: SetRunMemberApprovalRequest,
  ): Promise<SetRunMemberApprovalResult> {
    const { run, team, member } = await this.memberOf(runId, memberId);
    if (!isChatRun(run) || triggerMemberId(team) !== memberId) {
      throw new BadRequestException(
        'APPROVAL_NOT_CHANGED_HERE',
        'only the agent leading a chat can be told to ask differently: a saved team keeps what each of its agents was given',
      );
    }
    if (await this.executor.worksForCard(run)) {
      throw new BadRequestException(
        'APPROVAL_NOT_CHANGED_HERE',
        'a board card started this chat, and a card’s agent always works on its own (Auto)',
      );
    }
    if (
      [member, ...(member.pool ?? [])].every(
        (slot) => (slot.approval ?? member.approval) === approval,
      )
    ) {
      return { changed: false, reaches: 'now' };
    }
    return {
      changed: true,
      reaches: await this.write(run, {
        ...team,
        members: team.members.map((entry) =>
          entry.id === memberId
            ? withApproval(entry, approval)
            : heldTo(entry, approval),
        ),
      }),
    };
  }

  /** The run's own team copy, and whether its lead can be told to ask differently. */
  async teamOfRun(runId: string): Promise<RunTeamSnapshotWire> {
    const copy = await this.runTeams.snapshotOfRun(runId);
    const run = assertTeamRun(
      await this.runDao.getById(runId, this.em.fork()),
      runId,
    );
    return {
      ...copy,
      team: {
        ...copy.team,
        members: copy.team.members.map((member) => ({
          ...member,
          name: shownNameOf(member, this.adapters),
        })),
      },
      leadTakesApproval:
        isChatRun(run) && !(await this.executor.worksForCard(run)),
    };
  }

  /** The member as the run's own team copy holds it, when that copy may still be changed. */
  private async memberOf(
    runId: string,
    memberId: string,
  ): Promise<{ run: TeamRun; team: Team; member: TeamMember }> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    this.profiles.assertOwns(run);
    if (run.archivedAt !== null) {
      throw new ConflictException(
        'RUN_ARCHIVED',
        "this run is archived — unarchive it to change an agent's settings",
      );
    }
    const team = await this.runTeams.teamOf(run, em);
    const member = team.members.find((entry) => entry.id === memberId);
    if (member === undefined) {
      throw new NotFoundException(
        'NODE_NOT_FOUND',
        `this run's team has no member: ${memberId}`,
      );
    }
    if (
      readTeamDepartures(run.teamDeparted).some(
        (left) => left.memberId === memberId,
      )
    ) {
      throw new ConflictException(
        'MEMBER_DEPARTED',
        `${member.name ?? member.id} has left this run's team`,
      );
    }
    return { run, team, member };
  }

  private async write(run: Run, next: Team): Promise<'now' | 'next-pass'> {
    const outcome = await this.executor.changeRunTeam(
      run.id,
      next,
      runTeamHashOf(run.teamSnapshot),
      [],
    );
    if (outcome.status === 'refused') {
      throw new ConflictException(
        'RUN_TEAM_NOT_CHANGED',
        `the agent's settings were not changed: ${outcome.reason}`,
      );
    }
    return outcome.reaches;
  }

  /** The profile folder asked for, canonical, held to what that CLI can take. */
  private configDirOf(request: SetRunMemberSettingsRequest): string | null {
    if (request.configDir === null) {
      return null;
    }
    const reason = this.adapters.for(request.agent).getConfig()
      .configDir.unavailableReason;
    if (reason !== null) {
      throw new BadRequestException('CONFIG_DIR_UNSUPPORTED', reason);
    }
    return resolveValidConfigDir(request.configDir);
  }
}

function replaceMember(team: Team, updated: TeamMember): Team {
  return {
    ...team,
    members: team.members.map((entry) =>
      entry.id === updated.id ? updated : entry,
    ),
  };
}
