import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { assertTeamRun, librarySlugOf } from '../../agents/utils/run-kind';
import type { Run } from '../../runs/entity/run.entity';
import type { RunTeamSnapshotWire, Team } from '../teams.types';
import { parseTeamSnapshot, teamSnapshotOf } from '../utils/team-snapshot';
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
export class RunTeamService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly store: TeamStoreService,
    /** Names the profiles the copy names. Optional for the positional specs. */
    @Optional() private readonly cliProfiles?: CliProfilesService,
  ) {}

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

  /** The run's copy as `GET /v1/teams/runs/:runId/team` answers it. */
  async snapshotOfRun(
    runId: string,
  ): Promise<Omit<RunTeamSnapshotWire, 'leadTakesApproval'>> {
    const em = this.em.fork();
    const run = assertTeamRun(await this.runDao.getById(runId, em), runId);
    const team = await this.teamOf(run, em);
    const folders = team.members.flatMap((member) => [
      member.configDir,
      ...(member.pool ?? []).map((pool) => pool.configDir),
    ]);
    const profileNames: Record<string, string> = {};
    for (const folder of folders) {
      if (folder && this.cliProfiles !== undefined) {
        profileNames[folder] = this.cliProfiles.cardNameOf(folder);
      }
    }
    return { team, profileNames };
  }
}
