import { describe, expect, it } from 'vitest';

import {
  type MemberCliSettings,
  sessionMoveNote,
  sessionMoveOf,
  settingsChanged,
} from './run-member-settings';

const lead: MemberCliSettings = {
  agent: 'claude',
  model: 'opus',
  effort: 'high',
  configDir: '/profiles/work',
};

describe('sessionMoveOf', () => {
  it('keeps the conversation for a model or effort on the same profile', () => {
    expect(
      sessionMoveOf(lead, { ...lead, model: 'sonnet', effort: null }),
    ).toBe('same');
  });

  it('carries the conversation to another profile of the same CLI', () => {
    expect(sessionMoveOf(lead, { ...lead, configDir: null })).toBe('carry');
  });

  it('starts a new session on another CLI', () => {
    expect(sessionMoveOf(lead, { ...lead, agent: 'codex' })).toBe('fresh');
  });

  it('tells the user before Apply that the conversation is carried, never lost', () => {
    expect(sessionMoveNote('fresh')).toContain('conversation so far');
    expect(sessionMoveNote('carry')).toContain('moves to the new profile');
    expect(sessionMoveNote('same')).toContain('same conversation');
  });
});

describe('settingsChanged', () => {
  it('is false only when every setting is the member’s own', () => {
    expect(settingsChanged(lead, { ...lead })).toBe(false);
    expect(settingsChanged(lead, { ...lead, effort: 'low' })).toBe(true);
  });
});
