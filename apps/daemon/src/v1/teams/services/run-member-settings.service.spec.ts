import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import type { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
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

const everyRunOwned = {
  assertOwns: () => undefined,
} as unknown as ProfileIdentityService;

function build(
  run: Partial<Run> = {},
  ofTeam: Team = team,
  onMember = 1,
  profiles = everyRunOwned,
  fromCard = false,
) {
  const stored = {
    id: 'run-1',
    teamId: 'builders',
    archivedAt: null,
    teamDeparted: null,
    teamSnapshot: JSON.stringify(ofTeam),
    ...run,
  } as unknown as Run;
  const em = { fork: () => em } as unknown as EntityManager;
  const changeRunTeam = vi.fn(async () => ({
    status: 'changed' as const,
    reaches: 'now' as const,
    team: ofTeam,
    departed: [],
    freshSessions: ['lead'],
  }));
  const setOwnPoolMember = vi.fn(
    async (_run: string, _id: string, member: number) => ({
      member,
      applied: 'now' as const,
    }),
  );
  const ownPoolMember = vi.fn(async () => onMember);
  let missing: string[] = [];
  let profileReason: string | null = null;
  const service = new RunMemberSettingsService(
    em,
    { getById: vi.fn(async () => stored) } as unknown as RunDao,
    {
      teamOf: vi.fn(async () => ofTeam),
      snapshotOfRun: async () => ({ team: ofTeam, profileNames: {} }),
    } as unknown as RunTeamService,
    {
      changeRunTeam,
      setOwnPoolMember,
      ownPoolMember,
      worksForCard: async () => fromCard,
      hasLivePass: () => true,
    } as unknown as TeamExecutorService,
    { missingClis: vi.fn(async () => missing) } as unknown as TeamHealthService,
    {
      for: () => ({
        getConfig: () => ({
          identity: { shortName: 'Claude' },
          configDir: { unavailableReason: profileReason },
        }),
      }),
    } as unknown as AgentAdapterRegistry,
    profiles,
  );
  return {
    service,
    changeRunTeam,
    setOwnPoolMember,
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

  it('refuses a run copied in from another profile even when the request would change nothing', async () => {
    const profiles = profileOwning('own-profile');
    await profiles.ownId();
    const t = build({ profileId: 'another-profile' }, team, 1, profiles);

    await expect(
      t.service.change('run-1', 'lead', {
        agent: 'claude',
        model: 'opus',
        effort: null,
        configDir: null,
      }),
    ).rejects.toMatchObject({ errorCode: 'RUN_FROM_ANOTHER_PROFILE' });
    await expect(
      t.service.changeAutoCompact('run-1', 'lead', {
        autoCompactPercent: null,
      }),
    ).rejects.toMatchObject({ errorCode: 'RUN_FROM_ANOTHER_PROFILE' });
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

const workProfile = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-work-')));
const personalProfile = realpathSync(
  mkdtempSync(join(tmpdir(), 'geniro-personal-')),
);

const pooled: Team = {
  ...team,
  members: [
    {
      ...team.members[0]!,
      configDir: workProfile,
      pool: [{ agent: 'claude', model: 'opus', configDir: personalProfile }],
    },
    team.members[1]!,
  ],
} as unknown as Team;

const pick = (configDir: string | null) => ({
  agent: 'claude' as const,
  model: 'opus',
  effort: null,
  configDir,
});

describe('RunMemberSettingsService on a pooled member', () => {
  it('moves a conversation held by pool member 2 back to member 1 when the pick matches member 1', async () => {
    const t = build({}, pooled, 2);

    const result = await t.service.change('run-1', 'lead', pick(workProfile));

    expect(result).toEqual({ changed: true, session: 'fresh', reaches: 'now' });
    expect(t.setOwnPoolMember).toHaveBeenCalledWith('run-1', 'lead', 1);
    expect(t.changeRunTeam).not.toHaveBeenCalled();
  });

  it('moves back to member 1 as it stands when only its profile is picked from member 2', async () => {
    const own: Team = {
      ...pooled,
      members: [
        {
          ...pooled.members[0]!,
          model: 'sonnet',
          effort: 'low',
          pool: [
            {
              agent: 'claude',
              model: 'opus',
              effort: 'high',
              configDir: personalProfile,
            },
          ],
        },
        pooled.members[1]!,
      ],
    } as unknown as Team;
    const t = build({}, own, 2);

    const result = await t.service.change('run-1', 'lead', {
      agent: 'claude',
      model: 'opus',
      effort: 'high',
      configDir: workProfile,
    });

    expect(result).toEqual({ changed: true, session: 'fresh', reaches: 'now' });
    expect(t.setOwnPoolMember).toHaveBeenCalledWith('run-1', 'lead', 1);
    expect(t.changeRunTeam).not.toHaveBeenCalled();
  });

  it('answers unchanged when member 1 already holds the conversation', async () => {
    const t = build({}, pooled, 1);

    const result = await t.service.change('run-1', 'lead', pick(workProfile));

    expect(result).toEqual({ changed: false, session: 'same', reaches: 'now' });
    expect(t.setOwnPoolMember).not.toHaveBeenCalled();
  });

  it('reports a new session for a change made while pool member 2 holds the conversation', async () => {
    const t = build({}, pooled, 2);
    const other = mkdtempSync(join(tmpdir(), 'geniro-profile-'));

    const result = await t.service.change('run-1', 'lead', pick(other));

    expect(result).toEqual({ changed: true, session: 'fresh', reaches: 'now' });
    expect(t.changeRunTeam).toHaveBeenCalledOnce();
  });
});

describe('RunMemberSettingsService auto-compact', () => {
  const storedLead = (t: ReturnType<typeof build>) =>
    (t.changeRunTeam.mock.calls[0] as unknown as [string, Team])[1].members[0]!;

  it('writes the threshold onto every slot of the member’s pool, moving no conversation', async () => {
    const t = build({}, pooled, 2);

    const result = await t.service.changeAutoCompact('run-1', 'lead', {
      autoCompactPercent: 80,
    });

    expect(result).toEqual({ changed: true, reaches: 'now' });
    expect(storedLead(t)).toEqual({
      ...pooled.members[0]!,
      autoCompactPercent: 80,
      pool: [{ ...pooled.members[0]!.pool![0]!, autoCompactPercent: 80 }],
    });
    expect(t.setOwnPoolMember).not.toHaveBeenCalled();
  });

  it('turns it off on every slot, and writes nothing when each already holds the pick', async () => {
    const compacting = {
      ...pooled,
      members: [
        {
          ...pooled.members[0]!,
          autoCompactPercent: 70,
          pool: [{ ...pooled.members[0]!.pool![0]!, autoCompactPercent: 90 }],
        },
        pooled.members[1]!,
      ],
    };
    const off = build({}, compacting);

    await off.service.changeAutoCompact('run-1', 'lead', {
      autoCompactPercent: null,
    });

    expect(storedLead(off)).toEqual(pooled.members[0]);

    const same = build({}, pooled);
    await expect(
      same.service.changeAutoCompact('run-1', 'lead', {
        autoCompactPercent: null,
      }),
    ).resolves.toEqual({ changed: false, reaches: 'now' });
    expect(same.changeRunTeam).not.toHaveBeenCalled();
  });

  describe('how a chat asks, changed after it started', () => {
    const chat: Team = {
      ...team,
      triggers: [{ kind: 'first-message', member: 'lead' }],
      instructionBlocks: [],
    };

    it('takes the mode for the agent leading the chat, and holds the agents it called to it', async () => {
      const t = build({ teamId: 'agent:rosa', teamOrigin: 'agent' }, chat);

      await expect(
        t.service.changeApproval('run-1', 'lead', { approval: 'ask' }),
      ).resolves.toEqual({ changed: true, reaches: 'now' });

      const [, next] = t.changeRunTeam.mock.calls[0] as unknown as [
        string,
        Team,
      ];
      expect(next.members.map(({ approval }) => approval)).toEqual([
        'ask',
        'ask',
      ]);
    });

    it('never makes a called agent freer than it was', async () => {
      const asking: Team = {
        ...chat,
        members: chat.members.map((one) => ({ ...one, approval: 'ask' })),
      };
      const t = build({ teamId: 'agent:rosa', teamOrigin: 'agent' }, asking);

      await t.service.changeApproval('run-1', 'lead', { approval: 'auto' });

      const [, next] = t.changeRunTeam.mock.calls[0] as unknown as [
        string,
        Team,
      ];
      expect(next.members.map(({ approval }) => approval)).toEqual([
        'auto',
        'ask',
      ]);
    });

    it('neither offers nor takes another mode in a chat a board card started, whose agent works in Auto', async () => {
      const run = { teamId: 'agent:rosa', teamOrigin: 'agent' as const };
      const card = build(run, chat, 1, everyRunOwned, true);

      await expect(
        card.service.changeApproval('run-1', 'lead', { approval: 'ask' }),
      ).rejects.toMatchObject({ errorCode: 'APPROVAL_NOT_CHANGED_HERE' });
      expect(card.changeRunTeam).not.toHaveBeenCalled();
      expect(await card.service.teamOfRun('run-1')).toMatchObject({
        leadTakesApproval: false,
      });
      expect(await build(run, chat).service.teamOfRun('run-1')).toMatchObject({
        leadTakesApproval: true,
      });
    });

    it('goes by its CLI’s name for every client once a chat leads other agents', async () => {
      const [lead, dev] = chat.members;
      const { service } = build(
        { teamId: 'chat:run-1', teamOrigin: 'chat' },
        {
          ...chat,
          members: [
            { ...lead!, id: SINGLE_AGENT_NODE, name: 'This chat' },
            dev!,
          ],
        },
      );

      const { team: shown } = await service.teamOfRun('run-1');

      expect(shown.members.map(({ name }) => name)).toEqual(['Claude', 'Dev']);
    });

    it('refuses a saved team and any agent but the lead', async () => {
      await expect(
        build({ teamOrigin: null }, chat).service.changeApproval(
          'run-1',
          'lead',
          { approval: 'ask' },
        ),
      ).rejects.toMatchObject({ errorCode: 'APPROVAL_NOT_CHANGED_HERE' });
      await expect(
        build(
          { teamId: 'agent:rosa', teamOrigin: 'agent' },
          chat,
        ).service.changeApproval('run-1', 'dev', { approval: 'ask' }),
      ).rejects.toMatchObject({ errorCode: 'APPROVAL_NOT_CHANGED_HERE' });
    });
  });
});
