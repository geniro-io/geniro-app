import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { Run } from '../../runs/entity/run.entity';
import type { Team } from '../teams.types';
import { runTeamHashOf } from '../utils/team-snapshot';
import { RunMemberSettingsService } from './run-member-settings.service';
import type { RunTeamService } from './run-team.service';
import type { TeamExecutorService } from './team-executor.service';
import type { TeamHealthService } from './team-health.service';

const team: Team = {
  name: 'Builders',
  members: [
    {
      id: 'lead',
      name: 'Manager',
      agent: 'claude',
      model: 'opus',
      approval: 'auto',
      instructions: 'Lead.',
    },
    {
      id: 'dev',
      name: 'Dev',
      agent: 'claude',
      approval: 'auto',
      instructions: 'Build.',
    },
  ],
  trigger: { memberId: 'lead' },
} as unknown as Team;

function build(run: Partial<Run> = {}) {
  const stored = {
    id: 'run-1',
    teamId: 'builders',
    archivedAt: null,
    teamDeparted: null,
    teamSnapshot: JSON.stringify(team),
    ...run,
  } as unknown as Run;
  const em = { fork: () => em } as unknown as EntityManager;
  const changeRunTeam = vi.fn(async () => ({
    status: 'changed' as const,
    reaches: 'now' as const,
    team,
    departed: [],
    freshSessions: ['lead'],
  }));
  let missing: string[] = [];
  let profileReason: string | null = null;
  const service = new RunMemberSettingsService(
    em,
    { getById: vi.fn(async () => stored) } as unknown as RunDao,
    { teamOf: vi.fn(async () => team) } as unknown as RunTeamService,
    { changeRunTeam } as unknown as TeamExecutorService,
    { missingClis: vi.fn(async () => missing) } as unknown as TeamHealthService,
    {
      for: () => ({
        getConfig: () => ({ configDir: { unavailableReason: profileReason } }),
      }),
    } as unknown as AgentAdapterRegistry,
  );
  return {
    service,
    changeRunTeam,
    stored,
    setMissing: (next: string[]) => {
      missing = next;
    },
    setProfileReason: (next: string | null) => {
      profileReason = next;
    },
  };
}

describe('RunMemberSettingsService', () => {
  it('moves the lead to another profile on the run’s own copy, pinned to that copy', async () => {
    const t = build();
    const work = mkdtempSync(join(tmpdir(), 'geniro-profile-'));

    const result = await t.service.change('run-1', 'lead', {
      agent: 'claude',
      model: 'opus',
      effort: null,
      configDir: work,
    });

    expect(result).toEqual({ changed: true, session: 'carry', reaches: 'now' });
    expect(t.changeRunTeam).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({
        members: [
          expect.objectContaining({
            id: 'lead',
            configDir: realpathSync(work),
          }),
          team.members[1],
        ],
      }),
      runTeamHashOf(t.stored.teamSnapshot),
      [],
    );
  });

  it('answers unchanged and writes nothing when the settings are already the member’s', async () => {
    const t = build();

    const result = await t.service.change('run-1', 'lead', {
      agent: 'claude',
      model: 'opus',
      effort: null,
      configDir: null,
    });

    expect(result).toEqual({ changed: false, session: 'same', reaches: 'now' });
    expect(t.changeRunTeam).not.toHaveBeenCalled();
  });

  it('refuses a CLI this Mac does not have, an archived run, a departed member and an unknown one', async () => {
    const t = build();
    t.setMissing(['codex']);
    await expect(
      t.service.change('run-1', 'lead', {
        agent: 'codex',
        model: null,
        effort: null,
        configDir: null,
      }),
    ).rejects.toMatchObject({ code: 'CLI_NOT_INSTALLED' });

    await expect(
      build({ archivedAt: new Date() }).service.change('run-1', 'lead', {
        agent: 'claude',
        model: 'sonnet',
        effort: null,
        configDir: null,
      }),
    ).rejects.toMatchObject({ code: 'RUN_ARCHIVED' });

    await expect(
      build({
        teamDeparted: JSON.stringify([{ memberId: 'dev', leftAt: 'x' }]),
      }).service.change('run-1', 'dev', {
        agent: 'claude',
        model: 'sonnet',
        effort: null,
        configDir: null,
      }),
    ).rejects.toMatchObject({ code: 'MEMBER_DEPARTED' });

    await expect(
      t.service.change('run-1', 'ghost', {
        agent: 'claude',
        model: null,
        effort: null,
        configDir: null,
      }),
    ).rejects.toMatchObject({ code: 'NODE_NOT_FOUND' });
    expect(t.changeRunTeam).not.toHaveBeenCalled();
  });

  it('refuses a profile for a CLI that cannot take one', async () => {
    const t = build();
    t.setProfileReason('this CLI keeps one account');

    await expect(
      t.service.change('run-1', 'lead', {
        agent: 'claude',
        model: 'opus',
        effort: null,
        configDir: tmpdir(),
      }),
    ).rejects.toMatchObject({ code: 'CONFIG_DIR_UNSUPPORTED' });
  });

  it('says why when the run’s team moved under the change', async () => {
    const t = build();
    t.changeRunTeam.mockResolvedValueOnce({
      status: 'refused',
      reason: 'the team changed since the card was raised',
    } as never);

    await expect(
      t.service.change('run-1', 'lead', {
        agent: 'claude',
        model: 'sonnet',
        effort: null,
        configDir: null,
      }),
    ).rejects.toMatchObject({ code: 'RUN_TEAM_NOT_CHANGED' });
  });
});
