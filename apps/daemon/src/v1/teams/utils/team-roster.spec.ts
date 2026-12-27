import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import type { TeamStage } from '../teams.types';
import { callMapOf, onDemandMemberIds } from './team-roster';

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

describe('callMapOf', () => {
  const trio = [member('a'), member('b'), member('c')];
  const idsOf = (map: ReturnType<typeof callMapOf>, caller: string) =>
    map.get(caller)?.map((callee) => callee.id);

  it('lets a saved team’s members call each other, and nobody who has departed', () => {
    const map = callMapOf(trio, new Set(['b']), {
      kind: 'team',
      lead: 'a',
      joined: new Map([['c', { callable: false }]]),
    });
    expect(idsOf(map, 'a')).toEqual(['c']);
    expect(idsOf(map, 'b')).toEqual(['a', 'c']);
  });

  it('lets a chat’s lead call anyone and a called agent only those whose box is ticked', () => {
    const map = callMapOf(trio, new Set(), {
      kind: 'chat',
      lead: 'a',
      joined: new Map([
        ['b', { callable: false }],
        ['c', { callable: true }],
      ]),
    });
    expect(idsOf(map, 'a')).toEqual(['b', 'c']);
    expect(idsOf(map, 'b')).toEqual(['a', 'c']);
    expect(idsOf(map, 'c')).toEqual(['a']);
  });

  it('keeps a lone agent in the call runtime, since another can join it', () => {
    const map = callMapOf([member('a')], new Set(), {
      kind: 'chat',
      lead: 'a',
      joined: new Map(),
    });
    expect(idsOf(map, 'a')).toEqual([]);
  });
});
