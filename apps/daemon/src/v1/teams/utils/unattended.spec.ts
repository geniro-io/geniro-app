import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import {
  agentsThatRunAuto,
  everyMemberInAuto,
  isUnattendedApproval,
  membersThatAsk,
} from './unattended';

describe('isUnattendedApproval', () => {
  it.each<[string | null | undefined, boolean]>([
    ['auto', true],
    ['ask', false],
    ['acceptEdits', false],
    ['plan', false],
    ['autoReview', false],
    [null, false],
    [undefined, false],
  ])(
    'treats approval %s as unattended: %s (documented shape)',
    (approval, unattended) => {
      expect(isUnattendedApproval(approval)).toBe(unattended);
    },
  );
});

describe('membersThatAsk', () => {
  it('is empty when every member runs on auto — the team can run unattended', () => {
    expect(
      membersThatAsk(
        teamOf([
          member('manager'),
          member('engineer', { agent: 'cursor-agent' }),
        ]),
      ),
    ).toEqual([]);
  });

  it('names every member that can stop on an approval, by its display name', () => {
    expect(
      membersThatAsk(
        teamOf([
          member('manager', { name: 'Manager', approval: 'ask' }),
          member('qa', { approval: 'acceptEdits' }),
          member('coder', { approval: 'auto' }),
        ]),
      ),
    ).toEqual(['Manager', 'qa']);
  });

  it('names a member on auto whose pool holds a member that asks', () => {
    expect(
      membersThatAsk(
        teamOf([
          member('engineer', {
            pool: [{ agent: 'codex' }, { agent: 'codex', approval: 'ask' }],
          }),
          member('qa', { pool: [{ agent: 'codex' }] }),
        ]),
      ),
    ).toEqual(['engineer']);
  });

  it('names a member on autoReview, which can still ask about a risky call', () => {
    expect(
      membersThatAsk(
        teamOf([
          member('reviewer', { name: 'Reviewer', approval: 'autoReview' }),
          member('coder'),
        ]),
      ),
    ).toEqual(['Reviewer']);
  });

  it('names a member on auto whose pool holds an autoReview member', () => {
    expect(
      membersThatAsk(
        teamOf([
          member('engineer', {
            pool: [
              { agent: 'codex' },
              { agent: 'codex', approval: 'autoReview' },
            ],
          }),
          member('qa', { pool: [{ agent: 'codex' }] }),
        ]),
      ),
    ).toEqual(['engineer']);
  });
});

describe('everyMemberInAuto', () => {
  it('puts every member and every pool member in auto and changes nothing else of the team', () => {
    const team = teamOf([
      member('lead', { approval: 'ask', instructions: 'You lead.' }),
      member('engineer', {
        approval: 'acceptEdits',
        pool: [
          { agent: 'codex' },
          { agent: 'codex', model: 'gpt-6', approval: 'ask' },
        ],
      }),
      member('qa'),
    ]);

    const board = everyMemberInAuto(team);

    expect(membersThatAsk(board)).toEqual([]);
    expect(board).toEqual({
      ...team,
      members: [
        { ...team.members[0], approval: 'auto' },
        {
          ...team.members[1],
          approval: 'auto',
          pool: [
            { agent: 'codex', approval: 'auto' },
            { agent: 'codex', model: 'gpt-6', approval: 'auto' },
          ],
        },
        team.members[2],
      ],
    });
    expect(team.members[0]!.approval).toBe('ask');
  });
});

describe('agentsThatRunAuto', () => {
  it('names each auto member by its unique id, and a pool member by its number', () => {
    const team = teamOf([
      member('a', {
        name: 'Reviewer',
        approval: 'ask',
        pool: [{ agent: 'codex', approval: 'auto' }, { agent: 'claude' }],
      }),
      member('b', { name: 'Reviewer' }),
      member('c'),
    ]);

    expect(agentsThatRunAuto(team)).toEqual([
      'Reviewer (a) — pool member 2',
      'Reviewer (b)',
      'c',
    ]);
  });

  it('leaves out a member on autoReview, which asks', () => {
    expect(
      agentsThatRunAuto(
        teamOf([member('a', { approval: 'autoReview' }), member('b')]),
      ),
    ).toEqual(['b']);
  });
});
