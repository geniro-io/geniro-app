import { describe, expect, it } from 'vitest';

import {
  type MemberCliSettings,
  memberRowSeqs,
  memberWayOn,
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

describe('a member’s ways on from a failed turn', () => {
  it('reads each member’s newest settings change and failed turn off the rows', () => {
    expect(
      memberRowSeqs([
        {
          seq: 3,
          kind: 'system',
          memberId: 'lead',
          payload: { memberSettingsChange: true },
        },
        {
          seq: 7,
          kind: 'system',
          memberId: 'lead',
          payload: { memberSettingsChange: true },
        },
        {
          seq: 9,
          kind: 'system',
          memberId: 'lead',
          payload: { message: 'other' },
        },
        {
          seq: 5,
          kind: 'error',
          memberId: 'builder',
          payload: { memberSettingsChange: true },
        },
        { seq: 2, kind: 'error', memberId: 'lead', payload: {} },
        { seq: 6, kind: 'error', memberId: 'lead', payload: {} },
        { seq: 8, kind: 'error', memberId: null, payload: {} },
      ]),
    ).toEqual({
      settingsChanges: new Map([['lead', 7]]),
      failures: new Map([
        ['builder', 5],
        ['lead', 6],
      ]),
    });
  });

  it('answers the soonest reset promised to the member, none for another member’s', () => {
    const offer = {
      open: () => {},
      rows: { settingsChanges: new Map(), failures: new Map() },
      resetWakes: [
        {
          instant: 8_000,
          continuesAt: 9_000,
          resetsAt: 'x',
          callIds: [],
          members: [{ memberId: 'lead', name: 'Lead' }],
        },
        {
          instant: 4_000,
          continuesAt: 5_000,
          resetsAt: 'x',
          callIds: [],
          members: [{ memberId: 'lead', name: 'Lead' }],
        },
        {
          instant: 1,
          continuesAt: 1_000,
          resetsAt: 'x',
          callIds: ['call-1'],
          members: [],
        },
      ],
    };

    expect(memberWayOn(offer, 'lead', 4)).toEqual({ resetsAt: 4_000 });
    expect(memberWayOn(offer, 'builder', 4)).toEqual({ resetsAt: null });
  });

  it('names the promised reset on the member’s newest failed turn only, not on an earlier one', () => {
    const offer = {
      open: () => {},
      rows: { settingsChanges: new Map(), failures: new Map([['lead', 9]]) },
      resetWakes: [
        {
          instant: 4_000,
          continuesAt: 5_000,
          resetsAt: 'x',
          callIds: [],
          members: [{ memberId: 'lead', name: 'Lead' }],
        },
      ],
    };

    expect(memberWayOn(offer, 'lead', 4)).toEqual({ resetsAt: null });
    expect(memberWayOn(offer, 'lead', 9)).toEqual({ resetsAt: 4_000 });
  });

  it('offers nothing on a failure older than the member’s last settings change', () => {
    const offer = {
      open: () => {},
      rows: { settingsChanges: new Map([['lead', 8]]), failures: new Map() },
      resetWakes: [],
    };

    expect(memberWayOn(offer, 'lead', 4)).toBeNull();
    expect(memberWayOn(offer, 'lead', 9)).toEqual({ resetsAt: null });
  });
});
