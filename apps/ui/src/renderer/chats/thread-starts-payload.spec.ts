import { describe, expect, it } from 'vitest';

import {
  GRACE,
  startCallRows,
  startsCardRow,
} from '../__fixtures__/start-groups';
import { readThreadStartsCard, startGroupsOf } from './thread-starts-payload';

const asked = (startId: string, groupId: string) => ({
  status: 'asked',
  startId,
  groupId,
});

describe('readThreadStartsCard', () => {
  const work = {
    workId: 'a',
    title: 'Review PR #412',
    project: 'Shop',
    brief: 'Read it',
    runsAs: GRACE,
  };

  it('reads each chat the card asks for', () => {
    expect(readThreadStartsCard({ groupId: 'g1', works: [work] })).toEqual({
      groupId: 'g1',
      works: [{ ...work, identifier: null, location: null }],
    });
    expect(
      readThreadStartsCard({
        groupId: 'g1',
        works: [{ ...work, location: 'machine:dev' }],
      })?.works[0]?.location,
    ).toBe('machine:dev');
  });

  it.each([
    ['no group', { works: [work] }],
    ['no chats', { groupId: 'g1', works: [] }],
    [
      'a chat with no title',
      { groupId: 'g1', works: [work, { ...work, title: '' }] },
    ],
    [
      'a chat of an unknown kind',
      {
        groupId: 'g1',
        works: [{ ...work, runsAs: { ...GRACE, kind: 'robot' } }],
      },
    ],
  ])('reads nothing with %s, so the card shows all it was sent', (_, input) => {
    expect(readThreadStartsCard(input)).toBeNull();
  });
});

describe('startGroupsOf', () => {
  it('stands one block at the first loaded call of each group', () => {
    const layout = startGroupsOf([
      ...startCallRows('c1', asked('a', 'g1')),
      ...startCallRows('c2', asked('b', 'g1')),
      ...startCallRows('c3', asked('c', 'g2')),
    ]);
    expect([...layout.blocks]).toEqual([
      ['row-c1', 'g1'],
      ['row-c3', 'g2'],
    ]);
    expect([...layout.members]).toEqual(['row-c1', 'row-c2', 'row-c3']);
  });

  it('counts a call a script made', () => {
    const layout = startGroupsOf(startCallRows('x1#1', asked('a', 'g1'), 'x1'));
    expect(layout.blocks.get('row-x1#1')).toBe('g1');
  });

  it('puts a call written before groups into the group whose card asks for its start', () => {
    const old = startCallRows('c1', { status: 'card_shown', startId: 'a' });
    expect(startGroupsOf(old).members.size).toBe(0);
    expect(
      startGroupsOf([...old, startsCardRow('g1', ['a'], 'card')]).blocks.get(
        'row-c1',
      ),
    ).toBe('g1');
  });
});
