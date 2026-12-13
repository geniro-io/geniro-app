import { describe, expect, it } from 'vitest';

import {
  type CardRecommendationItem,
  type RecommendationChoices,
  type RecommendationOption,
  type TeamTextEdit,
  TeamTextEditSchema,
} from '../../agents/chat.types';
import { member, teamOf } from '../__tests__/team-builders';
import type { Team } from '../teams.types';
import {
  appliedEditsOf,
  cardEditsOf,
  carriesEdits,
  textEditsOf,
} from './card-edits';

type TeamEdit = NonNullable<CardRecommendationItem['edits']>[number];

const TEAM: Team = teamOf([
  member('builder', { instructions: 'Run the tests. Keep commits small.' }),
  member('reviewer', { instructions: 'Read the whole diff.' }),
]);

function itemOf(
  id: string,
  edits: TeamEdit[],
  team: Team = TEAM,
): CardRecommendationItem {
  return {
    id,
    target: 'team',
    territory: 'process',
    kind: 'update',
    location: 'builder',
    title: `Item ${id}`,
    change: 'in words',
    edits,
    changes: textEditsOf(team, edits)!,
    evidence: [],
    rootCause: 'repeats',
    impact: { minutesSaved: 0, basis: 'the text', confidence: 3 },
    risk: { level: 'low', note: 'none' },
  };
}

const card = (items: CardRecommendationItem[], hash = 'h1') => ({
  items,
  team: { slug: 'dev-team', hash },
});

const at = (team: Team, hash: string) => ({ team, hash });

const withInstructions = (team: Team, id: string, text: string): Team => ({
  ...team,
  members: team.members.map((each) =>
    each.id === id ? { ...each, instructions: text } : each,
  ),
});

const FASTER: TeamEdit = {
  find: 'Run the tests.',
  replace: 'Run the affected tests.',
};
const BRIEF: TeamEdit = {
  path: 'members/reviewer/instructions',
  value: 'Read the diff.',
};

describe('textEditsOf', () => {
  it('draws each edit with the field it landed in and the text before and after', () => {
    expect(textEditsOf(TEAM, [FASTER, BRIEF])).toEqual([
      {
        path: 'members/builder/instructions',
        before: 'Run the tests.',
        after: 'Run the affected tests.',
      },
      {
        path: 'members/reviewer/instructions',
        before: 'Read the whole diff.',
        after: 'Read the diff.',
      },
    ]);
  });

  it('draws added text with no before and removed text with no after', () => {
    expect(
      textEditsOf(TEAM, [
        { path: 'members/builder/character', value: 'Terse.' },
        { find: ' Keep commits small.', replace: '' },
        { path: 'members/reviewer/instructions', remove: true },
      ]),
    ).toEqual<TeamTextEdit[]>([
      { path: 'members/builder/character', before: null, after: 'Terse.' },
      {
        path: 'members/builder/instructions',
        before: ' Keep commits small.',
        after: null,
      },
      {
        path: 'members/reviewer/instructions',
        before: 'Read the whole diff.',
        after: null,
      },
    ]);
  });

  it('draws a later edit against what the earlier one left', () => {
    const changes = textEditsOf(TEAM, [
      BRIEF,
      { path: 'members/reviewer/instructions', value: 'Read it.' },
    ]);

    expect(changes?.[1]).toEqual({
      path: 'members/reviewer/instructions',
      before: 'Read the diff.',
      after: 'Read it.',
    });
  });

  it('draws the members a text is for as a plain list', () => {
    const team: Team = {
      ...TEAM,
      instructionBlocks: [
        {
          id: 'merging',
          title: 'Merging',
          audience: ['builder', 'reviewer'],
          text: 'Wait.',
        },
      ],
    };

    expect(
      textEditsOf(team, [
        { path: 'instructionBlocks/merging/audience', value: ['builder'] },
      ]),
    ).toEqual([
      {
        path: 'instructionBlocks/merging/audience',
        before: 'builder, reviewer',
        after: 'builder',
      },
    ]);
  });

  it('answers null when an edit does not apply', () => {
    expect(
      textEditsOf(TEAM, [{ find: 'no such text', replace: 'x' }]),
    ).toBeNull();
  });
});

describe('cardEditsOf', () => {
  const W1 = itemOf('W-1', [FASTER]);
  const W2 = itemOf('W-2', [BRIEF]);

  it('gathers the edits of the items named, in the order of the card', () => {
    expect(
      cardEditsOf(card([W1, W2]), ['W-2', 'W-1'], {}, at(TEAM, 'h1')),
    ).toEqual({ ok: true, edits: [FASTER, BRIEF] });
    expect(cardEditsOf(card([W1, W2]), ['W-2'], {}, at(TEAM, 'h1'))).toEqual({
      ok: true,
      edits: [BRIEF],
    });
  });

  it('takes an untouched text past the 12000 the card shows when the library changed elsewhere', () => {
    const long = withInstructions(TEAM, 'reviewer', 'Read it. '.repeat(1500));
    const item = itemOf('W-2', [BRIEF], long);
    const stored = TeamTextEditSchema.array().parse(item.changes);
    const elsewhere = withInstructions(long, 'builder', 'Run nothing.');

    expect(stored[0]!.beforeHash).toBeDefined();
    expect(
      cardEditsOf(
        card([{ ...item, changes: stored }]),
        ['W-2'],
        {},
        at(elsewhere, 'h2'),
      ),
    ).toEqual({ ok: true, edits: [BRIEF] });
  });

  it('takes a library that changed elsewhere since the card', () => {
    const moved = withInstructions(
      TEAM,
      'builder',
      'Run the tests. Keep commits small. Ask before rebasing.',
    );

    expect(
      cardEditsOf(card([W1, W2]), ['W-1', 'W-2'], {}, at(moved, 'h2')),
    ).toEqual({ ok: true, edits: [FASTER, BRIEF] });
  });

  it.each([
    [
      'the text a find names is gone',
      withInstructions(TEAM, 'builder', 'Run nothing.'),
      'W-1',
    ],
    [
      'the text a find names now occurs twice',
      withInstructions(TEAM, 'reviewer', 'Read the whole diff. Run the tests.'),
      'W-1',
    ],
    [
      'the field a set replaces holds newer text',
      withInstructions(TEAM, 'reviewer', 'Read the whole diff twice.'),
      'W-2',
    ],
    [
      'the member a set names is gone',
      { ...TEAM, members: [TEAM.members[0]!] },
      'W-2',
    ],
  ])('refuses CHANGED_UNDER_CARD when %s', (_case, moved, id) => {
    expect(
      cardEditsOf(card([W1, W2]), [id], {}, at(moved, 'h2')),
    ).toMatchObject({ ok: false, error: 'CHANGED_UNDER_CARD' });
  });

  it('refuses CHANGED_UNDER_CARD when text past the 12000 the card shows was rewritten to the same length', () => {
    const long = `${'x'.repeat(12_500)} alpha`;
    const team = withInstructions(TEAM, 'reviewer', long);
    const item = itemOf(
      'W-2',
      [{ path: 'members/reviewer/instructions', value: 'Read the diff.' }],
      team,
    );
    const moved = withInstructions(
      TEAM,
      'reviewer',
      `${'x'.repeat(12_500)} bravo`,
    );

    expect(
      cardEditsOf(card([item]), ['W-2'], {}, at(moved, 'h2')),
    ).toMatchObject({ ok: false, error: 'CHANGED_UNDER_CARD' });
  });

  it('refuses an item with no edits of its own', () => {
    const older = { ...W1, edits: undefined, changes: undefined };

    expect(
      cardEditsOf(card([older]), ['W-1'], {}, at(TEAM, 'h1')),
    ).toMatchObject({ ok: false, error: 'NO_EDITS' });
    expect(carriesEdits(older)).toBe(false);
    expect(carriesEdits(W1)).toBe(true);
  });

  const option = (id: RecommendationOption['id'], replace: string) => {
    const edits: TeamEdit[] = [{ find: 'Run the tests.', replace }];
    return {
      id,
      label: `Option ${id}`,
      consequence: 'then',
      edits,
      changes: textEditsOf(TEAM, edits)!,
    };
  };
  const PICK: CardRecommendationItem = {
    ...W1,
    id: 'W-3',
    edits: undefined,
    changes: undefined,
    options: [option('a', 'Run no tests.'), option('b', 'Run all tests.')],
  };

  it("writes only the picked option's edits", () => {
    expect(
      cardEditsOf(card([PICK]), ['W-3'], { 'W-3': 'b' }, at(TEAM, 'h1')),
    ).toEqual({
      ok: true,
      edits: [{ find: 'Run the tests.', replace: 'Run all tests.' }],
    });
    expect(carriesEdits(PICK)).toBe(true);
  });

  it('refuses CHOICE_NEEDED for a contradiction with no option picked, or an option it lacks', () => {
    const unpicked: RecommendationChoices[] = [{}, { 'W-3': 'c' }];
    for (const choices of unpicked) {
      expect(
        cardEditsOf(card([PICK]), ['W-3'], choices, at(TEAM, 'h1')),
      ).toMatchObject({ ok: false, error: 'CHOICE_NEEDED' });
    }
  });
});

describe('appliedEditsOf', () => {
  const W1 = itemOf('W-1', [FASTER]);
  const older = { ...W1, edits: undefined, changes: undefined };
  const applied = (items: CardRecommendationItem[]) => ({
    card: {
      sourceRunId: 's',
      sourceKind: 'team' as const,
      timing: null,
      items,
      team: { slug: 'dev-team', hash: 'h1' },
    },
    choices: {},
  });
  const sent: TeamEdit[] = [{ path: 'members/builder/model', value: 'sonnet' }];

  it("writes the card's own edits when none are sent", () => {
    expect(
      appliedEditsOf(applied([W1]), ['W-1'], null, at(TEAM, 'h1')),
    ).toEqual({ ok: true, edits: [FASTER] });
  });

  it('refuses CARD_GONE when none are sent and the card cannot be read', () => {
    expect(appliedEditsOf(null, ['W-1'], null, at(TEAM, 'h1'))).toMatchObject({
      ok: false,
      error: 'CARD_GONE',
    });
  });

  it('refuses EDITS_ON_CARD for edits sent for an item that carries its own', () => {
    expect(
      appliedEditsOf(applied([W1]), ['W-1'], sent, at(TEAM, 'h1')),
    ).toMatchObject({ ok: false, error: 'EDITS_ON_CARD' });
  });

  it('takes edits sent for a card whose items carry none, held to English', () => {
    expect(
      appliedEditsOf(applied([older]), ['W-1'], sent, at(TEAM, 'h1')),
    ).toEqual({ ok: true, edits: sent });
    expect(
      appliedEditsOf(
        applied([older]),
        ['W-1'],
        [{ path: 'members/builder/instructions', value: 'Проверяй тесты.' }],
        at(TEAM, 'h1'),
      ),
    ).toMatchObject({ ok: false, error: 'NOT_ENGLISH' });
  });
});
