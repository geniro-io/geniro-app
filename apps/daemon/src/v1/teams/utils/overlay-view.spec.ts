import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import {
  type Team,
  type TeamChanges,
  TeamChangesSchema,
  TeamOverlayMemberSchema,
} from '../teams.types';
import { type OverlayView, overlayView } from './overlay-view';
import { blockScopeOf, resolveBasedTeam } from './team-resolve';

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
  return overlayView({
    slug: CHILD.slug,
    scope: blockScopeOf(CHILD.slug, CHILD.projectId),
    before: { changes: before, team: teamFor(before) },
    after: { changes: after, team: teamFor(after) },
  });
}

const REPOSITORY = {
  id: 'repository',
  title: 'How this repository works',
  text: 'Tests: `pnpm test`',
  audience: 'everyone' as const,
};

describe('overlayView', () => {
  it('states a new block and what one agent is told in addition, with nothing left as text', () => {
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
    expect(view?.restText).toBe('');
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
    it(`states ${what} as a change, not as text`, () => {
      const view = viewOf(before, after);
      expect(view?.diff[list as keyof OverlayView['diff']]).toHaveLength(1);
      expect(view?.restText).toBe('');
    });
  }

  const LEFT_AS_TEXT: Record<string, [TeamChanges, string]> = {
    'a default for every agent of one app': [
      { allMembers: { claude: { effort: 'high' } } },
      '+    effort: high',
    ],
    'a setting that reads the same as below': [
      { members: { lead: { settings: { model: 'opus' } } } },
      '+      model: opus',
    ],
    'an allow list of every server where none stood': [
      { members: { lead: { mcpAllowed: null } } },
      '+    mcpAllowed: null',
    ],
    'an agent the team does not have': [
      { members: { ghost: { extraInstructions: 'Haunt.' } } },
      'Haunt.',
    ],
    'what an added agent is told': [
      {
        add: [{ id: 'docs', uses: 'writer' }],
        members: { docs: { extraInstructions: 'Write docs.' } },
      },
      'Write docs.',
    ],
    'a text of a block that is off': [
      {
        blocksOff: ['house'],
        blockTexts: {
          house: { title: 'House', text: 'Unread.', audience: 'everyone' },
        },
      },
      'Unread.',
    ],
    'a block addressed to nobody in the team': [
      { instructionBlocks: [{ ...REPOSITORY, audience: ['ghost'] }] },
      'ghost',
    ],
  };
  for (const [what, [after, line]] of Object.entries(LEFT_AS_TEXT)) {
    it(`keeps ${what} on the card as text`, () => {
      expect(viewOf({}, after)?.restText).toContain(line);
    });
  }

  it('keeps a kind of difference it does not know on the card as text', () => {
    const after = { brandNew: 'surprise' } as TeamChanges;
    const team = teamFor({});

    const view = overlayView({
      slug: CHILD.slug,
      scope: 'project:p1',
      before: { changes: {}, team },
      after: { changes: after, team },
    });

    expect(view?.restText).toContain('+brandNew: surprise');
  });

  it('has a case here for every kind of difference a based team can hold', () => {
    const cases = [
      ...Object.values(STATED).flatMap(([before, after]) => [before, after]),
      ...Object.values(LEFT_AS_TEXT).map(([after]) => after),
    ];
    const keys = new Set(cases.flatMap((changes) => Object.keys(changes)));
    const memberKeys = new Set(
      cases.flatMap((changes) =>
        Object.values(changes.members ?? {}).flatMap((one) => Object.keys(one)),
      ),
    );

    expect([...keys].sort()).toEqual(
      Object.keys(TeamChangesSchema.shape).sort(),
    );
    expect([...memberKeys, 'forAgent', 'mcpRegistryDisabled'].sort()).toEqual(
      Object.keys(TeamOverlayMemberSchema.shape).sort(),
    );
  });
});
