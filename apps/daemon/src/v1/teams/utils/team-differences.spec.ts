import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import type { Team, TeamChanges } from '../teams.types';
import { teamDifferencesOf } from './team-differences';

const RULES = {
  id: 'rules',
  title: 'Rules',
  text: 'Be brief.',
  audience: 'everyone' as const,
};
const base = teamOf(
  [
    member('lead', { configDir: '/accounts/main' }),
    member('qa', { configDir: '/accounts/main', model: 'sonnet' }),
    member('docs', { configDir: '/accounts/main' }),
  ],
  { name: 'Dev Team', instructionBlocks: [RULES] },
);
const changed = (
  edit: (entry: Team['members'][number]) => Partial<Team['members'][number]>,
  over: Partial<Team> = {},
): Team => ({
  ...base,
  members: base.members.map((entry) => ({ ...entry, ...edit(entry) })),
  ...over,
});
const differencesOf = (team: Team, changes: TeamChanges = {}) =>
  teamDifferencesOf(base, team, changes);
const NONE = {
  accounts: 0,
  apps: [],
  models: 0,
  backups: null,
  otherwise: 0,
  added: [],
  leftOut: [],
  lead: null,
  instructions: 0,
};

describe('what a team runs differently from the one it follows', () => {
  it('counts nothing for one that changes nothing, a value set to what it is below included', () => {
    expect(
      differencesOf(base, {
        members: { qa: { settings: { model: 'sonnet' } } },
        blockTexts: {
          rules: { title: RULES.title, text: RULES.text, audience: 'everyone' },
        },
      }),
    ).toEqual(NONE);
  });

  it('counts an agent on another app by that app, never as another account or model too', () => {
    const team = changed(({ id }) =>
      id === 'qa'
        ? { agent: 'codex', model: 'gpt', configDir: undefined }
        : { configDir: '/accounts/work' },
    );
    expect(differencesOf(team)).toEqual({
      ...NONE,
      accounts: 1,
      apps: [{ kind: 'codex', count: 1 }],
    });
  });

  it('says how many backups the agents with other backups have, none included', () => {
    const backup = { agent: 'claude', configDir: '/accounts/work' } as const;
    expect(
      differencesOf(
        changed(({ id }) =>
          id === 'qa' ? { pool: [backup, { ...backup, model: 'opus' }] } : {},
        ),
      ).backups,
    ).toEqual({ fewest: 2, most: 2 });
    const pooled = changed(() => ({ pool: [backup] }));
    expect(teamDifferencesOf(pooled, base, {}).backups).toEqual({
      fewest: 0,
      most: 0,
    });
  });

  it('names who is added, who is left out and who takes the first message', () => {
    const team: Team = {
      ...base,
      members: [
        ...base.members.filter(({ id }) => id !== 'lead'),
        member('ios', { name: 'Swift expert' }),
      ],
      triggers: [{ kind: 'first-message', member: 'qa' }],
    };
    expect(differencesOf(team)).toEqual({
      ...NONE,
      added: ['Swift expert'],
      leftOut: [base.members[0]!.name],
      lead: base.members[1]!.name,
    });
  });

  it('counts an instruction written, changed or turned off once each, and an agent with other settings', () => {
    const team = changed(({ id }) => (id === 'docs' ? { effort: 'low' } : {}));
    expect(
      differencesOf(team, {
        blocksOff: ['rules'],
        blockTexts: { rules: { ...RULES, text: 'Be loud.' } },
        instructionBlocks: [{ ...RULES, id: 'own' }],
      }),
    ).toEqual({ ...NONE, otherwise: 1, instructions: 2 });
  });
});
