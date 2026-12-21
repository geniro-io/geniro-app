import { describe, expect, it } from 'vitest';

import type { TeamMember } from '../teams.types';
import {
  cliSettingsChanged,
  memberSettingsNotice,
  poolMemberPicked,
  readMemberAccount,
  sessionMoveOf,
  withCliSettings,
} from './run-member-settings';

const lead: TeamMember = {
  id: 'lead',
  name: 'Manager',
  agent: 'claude',
  model: 'opus',
  effort: 'high',
  contextWindow: '1m',
  modelParameters: { fast: 'on' },
  configDir: '/profiles/work',
  mcpDisabled: ['github'],
  approval: 'auto',
  instructions: 'Lead the team.',
};

describe('withCliSettings', () => {
  it('starts another CLI over from its defaults, keeping what is not the CLI’s', () => {
    const moved = withCliSettings(lead, {
      agent: 'codex',
      model: 'gpt-5.5',
      effort: null,
      configDir: null,
    });

    expect(moved).toEqual({
      id: 'lead',
      name: 'Manager',
      agent: 'codex',
      model: 'gpt-5.5',
      approval: 'auto',
      instructions: 'Lead the team.',
    });
  });

  it('drops the old model’s window and parameters when the model changes on the same CLI', () => {
    const moved = withCliSettings(lead, {
      agent: 'claude',
      model: 'sonnet',
      effort: 'high',
      configDir: '/profiles/work',
    });

    expect(moved.contextWindow).toBeUndefined();
    expect(moved.modelParameters).toBeUndefined();
    expect(moved).toMatchObject({
      model: 'sonnet',
      mcpDisabled: ['github'],
      configDir: '/profiles/work',
    });
  });

  it('keeps the window and parameters when only the profile changes', () => {
    const moved = withCliSettings(lead, {
      agent: 'claude',
      model: 'opus',
      effort: 'high',
      configDir: '/profiles/home',
    });

    expect(moved).toMatchObject({
      contextWindow: '1m',
      modelParameters: { fast: 'on' },
      configDir: '/profiles/home',
    });
    expect(cliSettingsChanged(lead, moved)).toBe(true);
  });
});

describe('sessionMoveOf', () => {
  it('keeps the session for a model or effort change', () => {
    expect(
      sessionMoveOf(lead, { ...lead, model: 'sonnet', effort: 'low' }),
    ).toBe('same');
  });

  it('carries the session to another profile of the same CLI', () => {
    expect(sessionMoveOf(lead, { ...lead, configDir: '/profiles/home' })).toBe(
      'carry',
    );
    const { configDir: _gone, ...onDefault } = lead;
    expect(sessionMoveOf(lead, onDefault)).toBe('carry');
  });

  it('starts a new session on another CLI', () => {
    expect(sessionMoveOf(lead, { ...lead, agent: 'codex' })).toBe('fresh');
  });

  it('says in the transcript what happens to the conversation', () => {
    expect(
      memberSettingsNotice('Manager', 'codex · gpt-5.5', 'fresh'),
    ).toContain('new session carrying the conversation so far');
    expect(memberSettingsNotice('Manager', 'claude · opus', 'same')).toContain(
      'in the same session',
    );
  });
});

describe('readMemberAccount', () => {
  it('reads back what was stored, and nothing from a value it cannot read', () => {
    expect(readMemberAccount('{"agent":"claude","configDir":null}')).toEqual({
      agent: 'claude',
      configDir: null,
    });
    expect(readMemberAccount('not json')).toBeNull();
    expect(readMemberAccount('{"agent":"claude"}')).toBeNull();
    expect(readMemberAccount(null)).toBeNull();
  });
});

describe('poolMemberPicked', () => {
  const pooledLead: TeamMember = {
    ...lead,
    model: 'sonnet',
    effort: 'low',
    pool: [
      {
        agent: 'claude',
        model: 'opus',
        effort: 'high',
        configDir: '/profiles/personal',
      },
      { agent: 'codex', model: 'gpt-5.5' },
    ],
  };

  it('selects member 1 as it stands when only its profile is picked from member 2', () => {
    expect(
      poolMemberPicked(pooledLead, 2, {
        agent: 'claude',
        model: 'opus',
        effort: 'high',
        configDir: '/profiles/work',
      }),
    ).toBe(1);
  });

  it('selects a member whose settings the pick equals', () => {
    expect(
      poolMemberPicked(pooledLead, 2, {
        agent: 'codex',
        model: 'gpt-5.5',
        effort: null,
        configDir: null,
      }),
    ).toBe(3);
  });

  it('selects none for a third profile, a model change, or the member it runs on', () => {
    const onTwo = {
      agent: 'claude' as const,
      model: 'opus',
      effort: 'high',
    };
    expect(
      poolMemberPicked(pooledLead, 2, {
        ...onTwo,
        configDir: '/profiles/other',
      }),
    ).toBeNull();
    expect(
      poolMemberPicked(pooledLead, 2, {
        ...onTwo,
        model: 'haiku',
        configDir: '/profiles/work',
      }),
    ).toBeNull();
    expect(
      poolMemberPicked(pooledLead, 2, {
        ...onTwo,
        configDir: '/profiles/personal',
      }),
    ).toBeNull();
  });
});
