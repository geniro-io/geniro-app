import { describe, expect, it } from 'vitest';

import type { SavedAgent } from '../../agent-library/agent-library.types';
import type { Team, TeamChanges } from '../teams.types';
import { placeEdit } from './team-placing';
import { resolveBasedTeam } from './team-resolve';

const BASE: Team = {
  name: 'Dev',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      agent: 'claude',
      approval: 'auto',
      model: 'opus',
      role: 'Plans',
      instructions: 'Plan it.',
    },
    {
      id: 'linus',
      name: 'Linus',
      agent: 'claude',
      approval: 'auto',
      model: 'opus',
      instructions: 'Build it.',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [
    { id: 'rules', title: 'Rules', text: 'Be brief.', audience: 'everyone' },
  ],
};

const CHANGES: TeamChanges = {
  members: {
    linus: {
      settings: { model: 'sonnet' },
      extraInstructions: 'Ours.',
    },
  },
};

const NO_AGENT = (): SavedAgent => {
  throw new Error('no added agent');
};

const PLACE = { slug: 'dev-web', name: 'Dev web', projectId: 'p1' };

const run = (base: Team, changes: TeamChanges): Team =>
  resolveBasedTeam(PLACE, { team: base, uses: {} }, changes, NO_AGENT).team;

/** The team as it runs, edited, and put back where each part lives. */
function place(edit: (team: Team) => void, changes: TeamChanges = CHANGES) {
  const before = run(BASE, changes);
  const after = structuredClone(before);
  edit(after);
  return {
    before,
    after,
    ...placeEdit({
      base: BASE,
      changes,
      before,
      after,
      scope: 'project:p1',
      assembled: ({ base, changes: own }) => run(base, own),
    }),
  };
}

const memberOf = (team: Team, id: string) =>
  team.members.find((member) => member.id === id)!;

describe('placeEdit', () => {
  it('puts who a member is on the base', () => {
    const placed = place((team) => {
      memberOf(team, 'linus').role = 'Reviews';
    });

    expect(memberOf(placed.base, 'linus').role).toBe('Reviews');
    expect(placed.changes).toEqual(CHANGES);
  });

  it('writes a setting back where its value came from', () => {
    const own = place((team) => {
      memberOf(team, 'linus').model = 'haiku';
    });
    const shared = place((team) => {
      memberOf(team, 'lead').model = 'haiku';
    });

    expect(own.changes.members!.linus!.settings).toEqual({ model: 'haiku' });
    expect(memberOf(own.base, 'linus').model).toBe('opus');
    expect(memberOf(shared.base, 'lead').model).toBe('haiku');
    expect(shared.changes).toEqual(CHANGES);
  });

  it('puts an edited shared block on the base', () => {
    const placed = place((team) => {
      team.instructionBlocks[0]!.text = 'Be very brief.';
    });

    expect(placed.base.instructionBlocks.map((block) => block.text)).toEqual([
      'Be very brief.',
    ]);
    expect(placed.changes).toEqual(CHANGES);
  });

  // An edit that appends a block gives it a plain id, as `instructionBlocks/-` does.
  it('keeps a block the edit adds with the based team', () => {
    const placed = place((team) => {
      team.instructionBlocks.push({
        id: 'release',
        title: 'Release',
        text: 'Friday.',
        audience: 'everyone',
      });
    });

    expect(placed.base.instructionBlocks.map((block) => block.id)).toEqual([
      'rules',
    ]);
    expect(placed.changes.instructionBlocks).toEqual([
      {
        id: 'release',
        title: 'Release',
        text: 'Friday.',
        audience: 'everyone',
      },
    ]);
  });

  it('keeps an edit of the based team’s own block with it', () => {
    const changes: TeamChanges = {
      ...CHANGES,
      instructionBlocks: [
        { id: 'own', title: 'Own', text: 'Ours.', audience: 'everyone' },
      ],
    };
    const placed = place((team) => {
      team.instructionBlocks[1]!.text = 'Ours, sharper.';
    }, changes);

    expect(placed.changes.instructionBlocks).toEqual([
      { id: 'own', title: 'Own', text: 'Ours, sharper.', audience: 'everyone' },
    ]);
    expect(placed.base.instructionBlocks.map((block) => block.id)).toEqual([
      'rules',
    ]);
  });

  it('keeps the added text with the based team when the member’s instructions change under it', () => {
    const placed = place((team) => {
      memberOf(team, 'linus').instructions = 'Build it well.\n\nOurs.';
    });

    expect(memberOf(placed.base, 'linus').instructions).toBe('Build it well.');
    expect(placed.changes.members!.linus!.extraInstructions).toBe('Ours.');
  });

  it('refuses instructions that lost the based team’s added text, and writes nothing to the base', () => {
    expect(() =>
      place((team) => {
        memberOf(team, 'linus').instructions = 'Build it well.';
      }),
    ).toThrow(expect.objectContaining({ errorCode: 'TEAM_NOT_PLACED' }));
    expect(memberOf(BASE, 'linus').instructions).toBe('Build it.');
  });
});
