import { describe, expect, it } from 'vitest';

import type { Team, TeamOverlay } from '../teams.types';
import { poolMembersOf } from './agent-pool';
import { applyTeamOverlay } from './team-overlay';
import { parseTeamOverlayYaml } from './team-overlay-yaml';

const TEAM: Team = {
  name: 'Dev',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      agent: 'claude',
      approval: 'ask',
      model: 'opus',
      effort: 'high',
      configDir: '/profiles/claude-home',
      autoCompactPercent: 80,
      instructions: 'Plan the work.',
      mcpDisabled: ['linear'],
      pool: [
        { agent: 'claude', model: 'sonnet' },
        { agent: 'codex', model: 'gpt-5' },
      ],
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      agent: 'cursor-agent',
      approval: 'auto',
      model: 'composer',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [
    { id: 'b1', title: 'Shared', text: 'Be brief.', audience: 'everyone' },
  ],
  stages: [
    {
      id: 'build',
      title: 'Build',
      goal: 'It builds',
      howToWork: 'Write the code.',
    },
  ],
};

function apply(overlay: TeamOverlay) {
  return applyTeamOverlay(TEAM, overlay, 'project:p1');
}

describe('applyTeamOverlay', () => {
  it('member override beats allMembers beats team', () => {
    const { team } = apply({
      allMembers: { claude: { effort: 'low', model: 'haiku' } },
      members: { lead: { settings: { effort: 'max' } } },
    });
    const lead = team.members[0]!;

    expect(lead.effort).toBe('max');
    expect(lead.model).toBe('haiku');
    expect(lead.configDir).toBe('/profiles/claude-home');
    expect(team.members[1]!.model).toBe('composer');
  });

  it('agent override resets the whole Model group', () => {
    const { team } = apply({
      allMembers: { codex: { effort: 'medium' } },
      members: { lead: { settings: { agent: 'codex' } } },
    });
    const lead = team.members[0]!;

    expect(lead.agent).toBe('codex');
    expect(lead.model).toBeUndefined();
    expect(lead.configDir).toBeUndefined();
    expect(lead.autoCompactPercent).toBeUndefined();
    expect(lead.effort).toBe('medium');
    expect(lead.approval).toBe('ask');
  });

  it('drops the team’s context window and model parameters when the overlay picks another model', () => {
    const team: Team = {
      ...TEAM,
      members: [
        {
          ...TEAM.members[0]!,
          contextWindow: '1m',
          modelParameters: { fast: 'on' },
        },
        TEAM.members[1]!,
      ],
    };

    const picked = applyTeamOverlay(
      team,
      { members: { lead: { settings: { model: 'haiku' } } } },
      'p1',
    ).team.members[0]!;
    const same = applyTeamOverlay(
      team,
      { members: { lead: { settings: { model: 'opus', effort: 'low' } } } },
      'p1',
    ).team.members[0]!;

    expect(picked.model).toBe('haiku');
    expect(picked.contextWindow).toBeUndefined();
    expect(picked.modelParameters).toBeUndefined();
    expect(same).toMatchObject({
      contextWindow: '1m',
      modelParameters: { fast: 'on' },
    });
  });

  it('drops an allMembers window too when the member’s own override picks another model', () => {
    const member = applyTeamOverlay(
      TEAM,
      {
        allMembers: { claude: { model: 'opus', contextWindow: '1m' } },
        members: { lead: { settings: { model: 'sonnet' } } },
      },
      'p1',
    ).team.members[0]!;

    expect(member.model).toBe('sonnet');
    expect(member.contextWindow).toBeUndefined();
  });

  it('applies allMembers to the team pool entries of that kind only', () => {
    const { team } = apply({
      allMembers: { claude: { configDir: '/profiles/work' } },
    });
    const pool = team.members[0]!.pool!;

    expect(pool[0]!.configDir).toBe('/profiles/work');
    expect(pool[1]!.configDir).toBeUndefined();
  });

  it('a member pool override replaces the whole pool and allMembers leaves it alone', () => {
    const { team } = apply({
      allMembers: { claude: { configDir: '/profiles/work' } },
      members: {
        lead: { pool: [{ agent: 'claude', configDir: '/profiles/claude-2' }] },
      },
    });

    expect(team.members[0]!.pool).toEqual([
      { agent: 'claude', configDir: '/profiles/claude-2' },
    ]);
  });

  it('an empty pool override leaves the member with no pool', () => {
    const { team } = apply({ members: { lead: { pool: [] } } });

    expect(team.members[0]!.pool).toEqual([]);
  });

  it('a member MCP override replaces the team’s switches whole, and [] runs every server', () => {
    expect(
      apply({ members: { lead: { mcpDisabled: ['figma', 'github'] } } }).team
        .members[0]!.mcpDisabled,
    ).toEqual(['figma', 'github']);
    expect(
      apply({ members: { lead: { mcpDisabled: [] } } }).team.members[0]!
        .mcpDisabled,
    ).toBeUndefined();
    expect(apply({}).team.members[0]!.mcpDisabled).toEqual(['linear']);
  });

  it('replaces what single accounts have off whole, and still holds to the lists of a pool written before accounts had any', () => {
    const work = { agent: 'claude' as const, configDir: '/profiles/work' };
    const under = (overlay: TeamOverlay) =>
      poolMembersOf(
        applyTeamOverlay(
          {
            ...TEAM,
            members: [
              {
                ...TEAM.members[0]!,
                pool: [work],
                mcpByAccount: [{ ...work, mcpDisabled: ['notion'] }],
              },
            ],
          },
          overlay,
          'p1',
        ).team.members[0]!,
      ).at(-1)!.mcpDisabled;
    expect(under({})).toEqual(['linear', 'notion']);
    expect(under({ members: { lead: { mcpByAccount: [] } } })).toEqual([
      'linear',
    ]);
    expect(
      under({
        members: { lead: { pool: [{ ...work, mcpDisabled: ['slack'] }] } },
      }),
    ).toEqual(['linear', 'notion', 'slack']);
  });

  it('a member allow-list override replaces the team’s, null clears it, omitted keeps it', () => {
    const withAllowed = (overlay: TeamOverlay) =>
      applyTeamOverlay(
        {
          ...TEAM,
          members: [{ ...TEAM.members[0]!, mcpAllowed: ['notes'] }],
        },
        overlay,
        'p1',
      ).team.members[0]!.mcpAllowed;
    expect(
      withAllowed({ members: { lead: { mcpAllowed: ['figma'] } } }),
    ).toEqual(['figma']);
    expect(withAllowed({ members: { lead: { mcpAllowed: [] } } })).toEqual([]);
    expect(
      withAllowed({ members: { lead: { mcpAllowed: null } } }),
    ).toBeUndefined();
    expect(withAllowed({})).toEqual(['notes']);
  });

  it('a member registry override replaces the team’s, [] runs every registry server', () => {
    const withRegistry = (overlay: TeamOverlay) =>
      applyTeamOverlay(
        {
          ...TEAM,
          members: [
            { ...TEAM.members[0]!, mcpRegistryDisabled: ['global/notes'] },
          ],
        },
        overlay,
        'p1',
      ).team.members[0]!.mcpRegistryDisabled;
    expect(
      withRegistry({
        members: { lead: { mcpRegistryDisabled: ['project/p1/figma'] } },
      }),
    ).toEqual(['project/p1/figma']);
    expect(
      withRegistry({ members: { lead: { mcpRegistryDisabled: [] } } }),
    ).toBeUndefined();
    expect(withRegistry({})).toEqual(['global/notes']);
  });

  it('an agent override keeps the member’s MCP switches', () => {
    const { team } = apply({
      members: { lead: { settings: { agent: 'codex' } } },
    });

    expect(team.members[0]!.mcpDisabled).toEqual(['linear']);
  });

  it('appends extra instructions and leaves the stages as the team has them', () => {
    const { team } = apply({
      members: { lead: { extraInstructions: 'Use the staging DB.' } },
    });

    expect(team.members[0]!.instructions).toBe(
      'Plan the work.\n\nUse the staging DB.',
    );
    expect(team.stages).toEqual(TEAM.stages);
  });

  it('drops entries for a removed member and reports them as orphans', () => {
    const { team, orphans } = apply({
      members: { gone: { settings: { effort: 'low' } } },
      instructionBlocks: [
        { id: 'o1', title: 'P', text: 'Hi', audience: ['lead', 'gone'] },
      ],
    });

    expect(orphans).toEqual([
      'members.gone',
      'instructionBlocks.o1.audience.gone',
    ]);
    expect(team.members.map((m) => m.id)).toEqual(['lead', 'reviewer']);
    expect(team.instructionBlocks[1]!.audience).toEqual(['lead']);
  });

  it('files the based team’s blocks under its scope, never colliding with the base’s', () => {
    const { team } = apply({
      instructionBlocks: [
        {
          id: 'b1',
          title: 'Same id',
          text: 'Project text',
          audience: 'everyone',
        },
      ],
    });

    expect(team.instructionBlocks.map((b) => b.id)).toEqual([
      'b1',
      'project:p1:b1',
    ]);
  });

  it('leaves the shared team untouched', () => {
    apply({ members: { lead: { settings: { effort: 'max' } } } });

    expect(TEAM.members[0]!.effort).toBe('high');
  });
});

describe('team overlay YAML', () => {
  it('reads an overlay file, a member’s empty switches included', () => {
    expect(
      parseTeamOverlayYaml(
        'members:\n  lead:\n    settings:\n      effort: max\n    mcpRegistryDisabled:\n      - global/notes\n  reviewer:\n    mcpDisabled: []\n    mcpRegistryDisabled: []\n',
      ),
    ).toEqual({
      members: {
        lead: {
          settings: { effort: 'max' },
          mcpRegistryDisabled: ['global/notes'],
        },
        reviewer: { mcpDisabled: [], mcpRegistryDisabled: [] },
      },
    });
  });

  it('reads a file written with stage addenda, dropping them', () => {
    expect(
      parseTeamOverlayYaml(
        'members:\n  lead:\n    extraInstructions: Hi\nstages:\n  build:\n    howToWorkAddendum: Run the suite.\n',
      ),
    ).toEqual({ members: { lead: { extraInstructions: 'Hi' } } });
  });

  it('reads an empty file as an empty overlay and refuses a malformed one', () => {
    expect(parseTeamOverlayYaml('')).toEqual({});
    expect(() => parseTeamOverlayYaml('members: [1')).toThrow(
      /YAML parse error/,
    );
    expect(() =>
      parseTeamOverlayYaml('allMembers:\n  gemini: { model: x }\n'),
    ).toThrow();
  });
});
