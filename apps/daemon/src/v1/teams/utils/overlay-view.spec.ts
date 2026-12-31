import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import {
  type Team,
  type TeamChanges,
  TeamChangesSchema,
  TeamOverlayMemberSchema,
} from '../teams.types';
import { type OverlayView, overlayView } from './overlay-view';
import { serializeBasedTeam } from './team-definition';
import { teamFileDiff } from './team-overlay';
import { resolveBasedTeam } from './team-resolve';

const CHILD = { slug: 'team-acme', name: 'Team · acme', projectId: 'p1' };

const BASE: Team = teamOf(
  [
    member('lead', { instructions: 'Lead the work.', model: 'opus' }),
    member('reviewer', { mcpDisabled: ['figma'], pool: [{ agent: 'codex' }] }),
  ],
  {
    instructionBlocks: [
      { id: 'house', title: 'House', text: 'Be kind.', audience: 'everyone' },
    ],
  },
);

const teamFor = (changes: TeamChanges): Team =>
  resolveBasedTeam(
    CHILD,
    { team: BASE, uses: { lead: 'lead', reviewer: 'reviewer' } },
    changes,
    (id) => ({ name: `Agent ${id}`, agent: 'claude', approval: 'auto' }),
  ).team;

function viewOf(before: TeamChanges, after: TeamChanges): OverlayView | null {
  return overlayView(
    { changes: before, team: teamFor(before) },
    { changes: after, team: teamFor(after) },
  );
}

const REPOSITORY = {
  id: 'repository',
  title: 'How this repository works',
  text: 'Tests: `pnpm test`',
  audience: 'everyone' as const,
};

describe('overlayView', () => {
  it('states a new block and what one agent is told in addition', () => {
    const view = viewOf(
      {},
      {
        instructionBlocks: [REPOSITORY],
        members: { lead: { extraInstructions: 'Check migrations.' } },
      },
    );

    expect(view?.diff.addedBlocks).toEqual(['project:p1:repository']);
    expect(view?.diff.changedMembers).toEqual([
      {
        id: 'lead',
        fields: [
          {
            field: 'instructions',
            before: '(unset)',
            after: '"Check migrations."',
          },
        ],
      },
    ]);
  });

  it('quotes a long text whole, so an approval never writes words the card cut', () => {
    const long = (word: string): string =>
      Array.from({ length: 400 }, (_, at) => `${word} ${at}`).join('\n');
    const view = viewOf(
      { instructionBlocks: [{ ...REPOSITORY, text: long('old') }] },
      { instructionBlocks: [{ ...REPOSITORY, text: long('new') }] },
    );

    const [field] = view!.diff.changedBlocks[0]!.fields;
    expect(JSON.parse(field!.before)).toBe(long('old'));
    expect(JSON.parse(field!.after)).toBe(long('new'));
  });

  const STATED: Record<string, [TeamChanges, TeamChanges, string]> = {
    'a member left out': [{}, { without: ['reviewer'] }, 'removedMembers'],
    'a member brought back': [{ without: ['reviewer'] }, {}, 'addedMembers'],
    'an agent added': [
      {},
      { add: [{ id: 'docs', uses: 'writer' }] },
      'addedMembers',
    ],
    'another lead': [{}, { lead: 'reviewer' }, 'teamFields'],
    'a shared block turned off': [
      {},
      { blocksOff: ['house'] },
      'removedBlocks',
    ],
    'a shared block turned back on': [
      { blocksOff: ['house'] },
      {},
      'addedBlocks',
    ],
    'its own version of a shared block': [
      {},
      {
        blockTexts: {
          house: { title: 'House', text: 'Be brief.', audience: ['lead'] },
        },
      },
      'changedBlocks',
    ],
    'a setting of one agent': [
      {},
      { members: { lead: { settings: { model: 'haiku' } } } },
      'changedMembers',
    ],
    'a setting put back to the shared team’s': [
      { members: { lead: { settings: { model: 'haiku' } } } },
      {},
      'changedMembers',
    ],
    'the servers an agent runs without': [
      {},
      { members: { reviewer: { mcpDisabled: [] } } },
      'changedMembers',
    ],
    'the backups of an agent': [
      {},
      { members: { reviewer: { pool: [] } } },
      'changedMembers',
    ],
  };
  for (const [what, [before, after, list]] of Object.entries(STATED)) {
    it(`states ${what} as a change`, () => {
      const view = viewOf(before, after);
      expect(view?.diff[list as keyof OverlayView['diff']]).toHaveLength(1);
    });
  }

  it('is absent when the runs get the same team', () => {
    expect(
      viewOf({}, { members: { lead: { settings: { model: 'opus' } } } }),
    ).toBeNull();
  });
});

describe('the diff an approval of a based team’s change shows whole', () => {
  const fileOf = (changes: TeamChanges): string =>
    serializeBasedTeam({ name: CHILD.name, basedOn: 'team', changes });
  const diffOf = (before: TeamChanges, after: TeamChanges): string =>
    teamFileDiff({
      slug: CHILD.slug,
      before: fileOf(before),
      after: fileOf(after),
    });

  const WRITTEN: Record<string, [TeamChanges, TeamChanges, string[]]> = {
    'a default for every agent of one app': [
      {},
      { allMembers: { claude: { effort: 'high' } } },
      ['+      effort: high'],
    ],
    'a setting that reads the same as below': [
      {},
      { members: { lead: { settings: { model: 'opus' } } } },
      ['+        model: opus'],
    ],
    'an allow list of every server where none stood': [
      {},
      { members: { lead: { mcpAllowed: null } } },
      ['+      mcpAllowed: null'],
    ],
    'servers of its own switched off': [
      {},
      { members: { lead: { mcpRegistryDisabled: ['tracker'] } } },
      ['tracker'],
    ],
    'a server switched off on one account alone': [
      {},
      {
        members: {
          lead: {
            mcpByAccount: [
              { agent: 'claude', configDir: '/work', mcpDisabled: ['notion'] },
            ],
          },
        },
      },
      ['configDir: /work', 'notion'],
    ],
    'a backup’s compaction share': [
      {
        members: {
          reviewer: { pool: [{ agent: 'codex', autoCompactPercent: 75 }] },
        },
      },
      {
        members: {
          reviewer: { pool: [{ agent: 'codex', autoCompactPercent: 90 }] },
        },
      },
      [
        '-          autoCompactPercent: 75',
        '+          autoCompactPercent: 90',
      ],
    ],
    'another agent behind an added place': [
      { add: [{ id: 'docs', uses: 'writer' }] },
      { add: [{ id: 'docs', uses: 'editor' }] },
      ['-      uses: writer', '+      uses: editor'],
    ],
    'an agent the team does not have': [
      {},
      { members: { ghost: { extraInstructions: 'Haunt.' } } },
      ['Haunt.'],
    ],
    'a text of a block that is off': [
      {},
      {
        blocksOff: ['house'],
        blockTexts: {
          house: { title: 'House', text: 'Unread.', audience: 'everyone' },
        },
      },
      ['Unread.'],
    ],
    'a leaving agent, another lead and a block to nobody': [
      {},
      {
        without: ['reviewer'],
        lead: 'lead',
        instructionBlocks: [{ ...REPOSITORY, audience: ['ghost'] }],
      },
      ['+    - reviewer', '+  lead: lead', 'ghost'],
    ],
  };
  for (const [what, [before, after, lines]] of Object.entries(WRITTEN)) {
    it(`holds ${what}`, () => {
      const text = diffOf(before, after);
      for (const line of lines) {
        expect(text).toContain(line);
      }
    });
  }

  it('tells a block put first from the same block put last', () => {
    const held = { ...REPOSITORY, id: 'held', title: 'Held', text: 'Stay.' };
    const placed = (instructionBlocks: TeamChanges['instructionBlocks']) =>
      diffOf({ instructionBlocks: [held] }, { instructionBlocks });

    expect(placed([REPOSITORY, held])).not.toBe(placed([held, REPOSITORY]));
  });

  it('holds a kind of difference nothing here knows', () => {
    expect(diffOf({}, { brandNew: 'surprise' } as TeamChanges)).toContain(
      '+  brandNew: surprise',
    );
  });

  it('has a case here for every kind of difference a based team can hold', () => {
    const cases = [...Object.values(WRITTEN).map(([, after]) => after)];
    const keys = new Set(cases.flatMap((changes) => Object.keys(changes)));
    const memberKeys = new Set(
      cases.flatMap((changes) =>
        Object.values(changes.members ?? {}).flatMap((one) => Object.keys(one)),
      ),
    );

    expect([...keys].sort()).toEqual(
      Object.keys(TeamChangesSchema.shape).sort(),
    );
    expect([...memberKeys, 'mcpDisabled', 'forAgent'].sort()).toEqual(
      Object.keys(TeamOverlayMemberSchema.shape).sort(),
    );
  });
});
