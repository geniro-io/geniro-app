import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { isChatTeamId } from '../../agents/utils/run-kind';
import { MemberCommitDao } from '../dao/member-commit.dao';
import type { MemberCommitsInputWire } from '../stats.types';

function memberIdsOf(teamSnapshot: string | null): Set<string> {
  try {
    const team: unknown = JSON.parse(teamSnapshot ?? 'null');
    const members =
      typeof team === 'object' && team !== null
        ? (team as { members?: unknown }).members
        : undefined;
    return new Set(
      Array.isArray(members)
        ? members.flatMap((member: unknown) =>
            typeof member === 'object' &&
            member !== null &&
            typeof (member as { id?: unknown }).id === 'string'
              ? [(member as { id: string }).id]
              : [],
          )
        : [],
    );
  } catch {
    return new Set();
  }
}

/** Records the commits a team run's members made, as the desktop app read them. */
@Injectable()
export class MemberCommitsService {
  constructor(
    private readonly em: EntityManager,
    private readonly runs: RunDao,
    private readonly commits: MemberCommitDao,
  ) {}

  async record(input: MemberCommitsInputWire): Promise<number> {
    const run = await this.runs.getById(input.runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', 'no such run');
    }
    if (run.teamId === null || isChatTeamId(run.teamId)) {
      throw new BadRequestException(
        'NOT_A_LIBRARY_TEAM_RUN',
        'commits are counted for runs of a library team only',
      );
    }
    const members = memberIdsOf(run.teamSnapshot);
    const stranger = input.commits.find(
      (commit) => !members.has(commit.memberId),
    );
    if (stranger !== undefined) {
      throw new BadRequestException(
        'UNKNOWN_MEMBER',
        `${stranger.memberId} is no member of this run's team`,
      );
    }
    const teamSlug = run.teamId;
    await this.commits.record(
      input.commits.map((commit) => ({
        runId: run.id,
        teamSlug,
        memberId: commit.memberId,
        sha: commit.sha,
        committedAt: new Date(commit.committedAt),
      })),
    );
    return input.commits.length;
  }
}
