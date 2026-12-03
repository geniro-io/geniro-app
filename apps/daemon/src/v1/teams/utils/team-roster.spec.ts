import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import type { TeamStage } from '../teams.types';
import { calleeMapOf, calleesOf, onDemandMemberIds } from './team-roster';

const MEMBERS = [
  member('ada', { name: 'Ada' }),
  member('bob', { name: 'Bob' }),
  member('cy', { name: 'Cy' }),
];

const STAGES: TeamStage[] = [
  {
    id: 'plan',
    title: 'Plan',
    goal: 'a plan',
    responsible: ['ada'],
    next: ['build'],
  },
  {
    id: 'build',
    title: 'Build',
    goal: 'built',
    responsible: ['bob', 'cy'],
    next: ['review', 'ship'],
  },
  { id: 'review', title: 'Review', goal: 'approved', responsible: ['cy'] },
  { id: 'ship', title: 'Ship', goal: 'shipped' },
];

describe('onDemandMemberIds', () => {
  it('is every member but the trigger’s, whatever the stages say', () => {
    const team = teamOf(MEMBERS, { stages: STAGES });
    expect([...onDemandMemberIds(team)].sort()).toEqual(['bob', 'cy']);
    const triggeredByBob = teamOf(MEMBERS, {
      triggers: [{ kind: 'first-message', member: 'bob' }],
    });
    expect([...onDemandMemberIds(triggeredByBob)].sort()).toEqual([
      'ada',
      'cy',
    ]);
  });
});

describe('calleeMapOf', () => {
  const trio = [member('a'), member('b'), member('c')];

  it('equals calleesOf when no member has departed', () => {
    expect(calleeMapOf(trio, new Set())).toEqual(calleesOf(trio));
  });

  it('calls nobody who has departed, and keeps the departed member’s own callees', () => {
    const map = calleeMapOf(trio, new Set(['b']));

    for (const [caller, callees] of map) {
      if (caller !== 'b') {
        expect(callees.map((callee) => callee.id)).not.toContain('b');
      }
    }
    expect(map.get('b')?.map((callee) => callee.id)).toEqual(['a', 'c']);
    expect(map.get('a')?.map((callee) => callee.id)).toEqual(['c']);
  });
});
