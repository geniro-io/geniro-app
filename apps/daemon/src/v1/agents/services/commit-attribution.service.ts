import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { ProjectDao } from '../../projects/dao/project.dao';
import type { Run } from '../../runs/entity/run.entity';
import { RunDao } from '../dao/run.dao';
import {
  type CommitAttributionMode,
  type CommitAttributionSettings,
  commitIdentityEnv,
  DEFAULT_COMMIT_ATTRIBUTION,
  isCommitAttributionMode,
  readCommitAttributionSnapshot,
  resolveCommitAttributionMode,
} from '../utils/commit-identity';
import { isAgentChatRun } from '../utils/run-kind';

/** Until Electron has pushed the user's settings, the app level marks nothing: a commit is never rewritten, so a guess must not mark one. */
const APP_SETTINGS_UNKNOWN: CommitAttributionSettings = {
  ...DEFAULT_COMMIT_ATTRIBUTION,
  mode: 'off',
};

/** The member of a team copy whose turn is starting, as far as its commits need it. */
export interface CommitMemberOfTeam {
  id: string;
  name: string;
  commitEmail?: string;
  agent?: string | null;
  model?: string | null;
}

interface TeamCopy {
  name: string;
  members: CommitMemberOfTeam[];
}

function teamCopyOf(snapshot: string | null): TeamCopy | null {
  if (snapshot === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(snapshot);
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const { name, members } = value as Record<string, unknown>;
    if (typeof name !== 'string' || !Array.isArray(members)) {
      return null;
    }
    return {
      name,
      members: members.filter(
        (member): member is CommitMemberOfTeam =>
          typeof member === 'object' &&
          member !== null &&
          typeof (member as CommitMemberOfTeam).id === 'string' &&
          typeof (member as CommitMemberOfTeam).name === 'string',
      ),
    };
  } catch {
    return null;
  }
}

/**
 * How a team run's members mark their commits: resolved once when the run is
 * created (the project's choice, else the team's, else the app's), stored on
 * the run, and turned into each member process's env.
 */
@Injectable()
export class CommitAttributionService {
  private appSettings: () => CommitAttributionSettings | null = () => null;

  constructor(
    private readonly em: EntityManager,
    private readonly projects: ProjectDao,
    private readonly runs: RunDao,
  ) {}

  /** Installed by `AppSettingsModule`: the copy of settings.json Electron main pushes. */
  useAppSettings(read: () => CommitAttributionSettings | null): void {
    this.appSettings = read;
  }

  /** The JSON `Run.commitIdentity` holds for a team run created now. */
  async snapshot(
    projectId: string | null,
    teamMode: CommitAttributionMode | undefined,
  ): Promise<string> {
    const app = this.appSettings() ?? APP_SETTINGS_UNKNOWN;
    const project =
      projectId === null
        ? null
        : await this.projects.getById(projectId, this.em.fork());
    const projectMode = isCommitAttributionMode(project?.commitAttribution)
      ? project.commitAttribution
      : null;
    return JSON.stringify({
      ...app,
      mode: resolveCommitAttributionMode(
        app.mode,
        projectMode,
        teamMode ?? null,
      ),
    } satisfies CommitAttributionSettings);
  }

  /** The team a run's commits name: the one its team is based on, so a based team's commits keep the name and address the base's have. */
  teamOf(
    run: Pick<
      Run,
      'teamId' | 'teamOrigin' | 'teamSnapshot' | 'teamBaseSnapshot'
    >,
  ): { name: string; slug: string } {
    if (isAgentChatRun(run)) {
      return { name: '', slug: 'chat' };
    }
    const slug = run.teamId ?? '';
    return {
      name: teamCopyOf(run.teamBaseSnapshot ?? run.teamSnapshot)?.name ?? slug,
      slug,
    };
  }

  /** The env one member's turn spawns with; empty for a run that marks nothing. */
  envFor(
    snapshot: string | null,
    team: { name: string; slug: string },
    member: CommitMemberOfTeam,
  ): Record<string, string> {
    const settings = readCommitAttributionSnapshot(snapshot);
    if (settings === null) {
      return {};
    }
    return commitIdentityEnv(settings, {
      memberId: member.id,
      memberName: member.name,
      teamName: team.name,
      teamSlug: team.slug,
      commitEmail: member.commitEmail ?? null,
      agent: member.agent ?? null,
      model: member.model ?? null,
    });
  }

  /** The same env for a command a member's script runs (`sh.run`), read off the run. */
  async envForRun(
    runId: string,
    memberId: string | null,
  ): Promise<Record<string, string>> {
    if (memberId === null) {
      return {};
    }
    const run = await this.runs.getById(runId, this.em.fork());
    if (run === null || run.commitIdentity === null || run.teamId === null) {
      return {};
    }
    const team = teamCopyOf(run.teamSnapshot);
    const member = team?.members.find((entry) => entry.id === memberId);
    if (team === null || member === undefined) {
      return {};
    }
    return this.envFor(run.commitIdentity, this.teamOf(run), member);
  }
}
