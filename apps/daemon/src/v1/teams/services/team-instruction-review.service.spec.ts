import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { freshVocabularyStore } from '../../agents/adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { CodexAdapter } from '../../agents/adapters/codex/codex.adapter';
import { CursorAcpAdapter } from '../../agents/adapters/cursor-acp/cursor-acp.adapter';
import type {
  CardRecommendationItem,
  RecommendationChoices,
  RecommendationItem,
  RecommendationOption,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import {
  type SystemAnalysisDb,
  systemAnalysisDb,
} from '../../system-analysis/__tests__/system-analysis-db';
import { member, teamOf } from '../__tests__/team-builders';
import type { Team } from '../teams.types';
import { textEditsOf } from '../utils/card-edits';
import { InstructionSizesService } from './instruction-sizes.service';
import { TeamInstructionReviewService } from './team-instruction-review.service';
import { TeamStoreService } from './team-store.service';

type TeamEdit = NonNullable<RecommendationItem['edits']>[number];

const SUITE = 'Always run the full test suite before you hand work over.';
const BLOCK = `${SUITE}\nKeep every commit small and reviewable.`;
const SHORT_BLOCK = SUITE;
const DROPPED = BLOCK.length - SHORT_BLOCK.length;

const TEAM: Team = teamOf(
  [
    member('builder', {
      role: 'Builds the feature.',
      instructions: `${SUITE}\nWork in your own worktree.`,
      character: 'Terse.',
    }),
    member('reviewer', {
      role: `Reviews the diff. ${SUITE}`,
      instructions: 'Skip the QA review after a self-review.',
    }),
    member('qa', { role: 'Tests the change.' }),
  ],
  {
    instructionBlocks: [
      { id: 'shared', title: 'Shared', text: BLOCK, audience: 'everyone' },
      {
        id: 'release',
        title: 'Release',
        text: 'Отвечай пользователю по-русски всегда.',
        audience: ['builder'],
      },
    ],
    stages: [
      {
        id: 'review',
        title: 'Review',
        howToWork: 'Every pull request gets a QA review.',
        goal: 'The review is done.',
      },
    ],
  },
);

const sizes = () =>
  new InstructionSizesService(
    new AgentAdapterRegistry([
      new ClaudeAdapter(),
      new CursorAcpAdapter({ vocabularyStore: freshVocabularyStore() }),
      new CodexAdapter({ clientVersion: '1.0.0' }),
    ]),
  );

const charsOf = (team: Team, memberId: string): number =>
  sizes()
    .measure({ team })
    .members.find((each) => each.memberId === memberId)!.totalChars;

const textChars = (team: Team): number =>
  [
    ...team.members.flatMap((each) => [
      each.role,
      each.instructions,
      each.character,
    ]),
    ...team.instructionBlocks.map((block) => block.text),
    ...(team.stages ?? []).flatMap((stage) => [stage.howToWork, stage.goal]),
  ].reduce((sum, text) => sum + (text?.length ?? 0), 0);

function teamItem(
  id: string,
  extra: Partial<RecommendationItem> = {},
): RecommendationItem {
  return {
    id,
    target: 'team',
    territory: 'process',
    kind: 'update',
    location: 'shared',
    title: `Item ${id}`,
    evidence: [],
    rootCause: 'the text repeats itself',
    impact: {
      minutesSaved: 0,
      costSavedUsd: null,
      basis: 'the text',
      confidence: 3,
      outcome: 'one rule, one place',
    },
    risk: { level: 'low', note: 'none' },
    ...extra,
  };
}

const option = (id: 'a' | 'b', edits: TeamEdit[]): RecommendationOption => ({
  id,
  label: `Option ${id}`,
  consequence: 'The team does that from then on.',
  edits,
});

const NARROW: TeamEdit = {
  path: 'instructionBlocks/shared/audience',
  value: ['builder'],
};
const SHORTEN: TeamEdit = { find: BLOCK, replace: SHORT_BLOCK };

const NARROWED: Team = {
  ...TEAM,
  instructionBlocks: [
    { ...TEAM.instructionBlocks[0]!, audience: ['builder'] },
    TEAM.instructionBlocks[1]!,
  ],
};
const BOTH: Team = {
  ...TEAM,
  instructionBlocks: [
    { ...TEAM.instructionBlocks[0]!, audience: ['builder'], text: SHORT_BLOCK },
    TEAM.instructionBlocks[1]!,
  ],
};

describe('TeamInstructionReviewService', () => {
  let dir: string;
  let db: SystemAnalysisDb;
  let store: TeamStoreService;
  let service: TeamInstructionReviewService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-review-'));
    db = await systemAnalysisDb();
    store = new TeamStoreService({ teamsDir: dir });
    await store.create(TEAM, 'dev-team');
    service = new TeamInstructionReviewService(
      db.em,
      store,
      new ItemDao(db.em.fork()),
      sizes(),
    );
  });

  afterEach(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  const library = async () => (await store.get('dev-team')).team;
  const hash = async () => (await service.review('dev-team', []))!.hash;

  describe('view=instructions', () => {
    const view = () =>
      service.read('dev-team', null) as Promise<Record<string, any>>;

    it('shows cross-source duplication and effective per-member size without adding source text to health', async () => {
      const snapshot = {
        ...TEAM,
        instructionBlocks: [
          ...TEAM.instructionBlocks,
          {
            id: 'project:p1:extra',
            title: 'Extra',
            text: 'Review changes on a second device before approval.',
            audience: ['builder'],
          },
        ],
      };
      const answer = await service.read(
        'dev-team',
        {
          projectInstructions: SUITE,
          customInstructions: null,
          replyLanguage: null,
          memoryIndex: null,
          knowledgeIndex: null,
          taskInstructions: null,
        },
        JSON.stringify(snapshot),
      );
      expect(answer.instructionHealth).toMatchObject({
        snapshotState: 'readable',
        snapshot: { crossSourceRepeats: 1 },
      });
      expect(JSON.stringify(answer.instructionHealth)).not.toContain(SUITE);
      const rows = answer.members as {
        memberId: string;
        totalChars: number;
        snapshotChars: number;
      }[];
      const builder = rows.find((row) => row.memberId === 'builder')!;
      expect(builder.snapshotChars).toBeGreaterThan(builder.totalChars);
      const reviewer = rows.find((row) => row.memberId === 'reviewer')!;
      expect(reviewer.snapshotChars).toBe(reviewer.totalChars);
    });
    it('lists every instruction field with its path, readers and size', async () => {
      const answer = await view();

      expect(
        (
          answer.fields as { path: string; readers: string[]; chars: number }[]
        ).map(({ path, readers, chars }) => [path, readers, chars]),
      ).toEqual([
        ['members/builder/role', ['reviewer', 'qa'], 19],
        ['members/builder/instructions', ['builder'], 57 + 1 + 26],
        ['members/builder/character', ['builder'], 6],
        ['members/reviewer/role', ['builder', 'qa'], 18 + 57],
        ['members/reviewer/instructions', ['reviewer'], 39],
        ['members/qa/role', ['builder', 'reviewer'], 17],
        [
          'instructionBlocks/shared/text',
          ['builder', 'reviewer', 'qa'],
          BLOCK.length,
        ],
        ['instructionBlocks/release/text', ['builder'], 38],
        ['stages/review/howToWork', ['builder', 'reviewer', 'qa'], 36],
        ['stages/review/goal', ['builder', 'reviewer', 'qa'], 19],
      ]);
      const team = await library();
      expect(answer.fields[0]).toMatchObject({
        kind: 'role',
        approxTokens: expect.any(Number),
      });
      expect(answer.scope).toMatchObject({
        fields: 10,
        members: 3,
        chars: textChars(team),
      });
      expect(answer.hash).toBe(await hash());
    });

    it("lists each member's parts in the order its turn receives them", async () => {
      const answer = await view();
      const order = (memberId: string) =>
        (
          answer.members as {
            memberId: string;
            receivesInOrder: { part: string }[];
          }[]
        )
          .find((each) => each.memberId === memberId)!
          .receivesInOrder.map((each) => each.part);
      const team = (parts: string[]) =>
        parts.filter((part) =>
          /^(instructionBlocks\/|stageMap$|instructions$|character$|callSurface$)/.test(
            part,
          ),
        );

      expect(order('builder')[0]).toBe('preamble');
      expect(team(order('builder'))).toEqual([
        'instructionBlocks/shared',
        'instructionBlocks/release',
        'stageMap',
        'instructions',
        'character',
        'callSurface',
      ]);
      expect(team(order('reviewer'))).toEqual([
        'instructionBlocks/shared',
        'stageMap',
        'instructions',
        'callSurface',
      ]);
    });

    it('names each repeated sentence with every path it is said at', async () => {
      const answer = await view();

      expect(answer.repeats).toEqual([
        {
          text: SUITE,
          chars: SUITE.length,
          paths: [
            'members/builder/instructions',
            'members/reviewer/role',
            'instructionBlocks/shared/text',
          ],
        },
      ]);
    });

    it('names the text written outside the Latin script', async () => {
      expect((await view()).notEnglish).toEqual([
        {
          path: 'instructionBlocks/release/text',
          line: 'Отвечай пользователю по-русски всегда.',
        },
      ]);
    });

    it('gives the text of every field as the library holds it', async () => {
      const answer = await view();
      const team = await library();

      expect(
        (answer.texts as { path: string; text: string }[]).map(
          ({ path, text }) => [path, text],
        ),
      ).toEqual(
        expect.arrayContaining([
          ['members/builder/instructions', team.members[0]!.instructions],
          ['instructionBlocks/shared/text', team.instructionBlocks[0]!.text],
          ['stages/review/howToWork', team.stages![0]!.howToWork],
        ]),
      );
      expect(answer.texts).toHaveLength(10);
    });

    it('answers TEAM_GONE for a team the library no longer holds', async () => {
      expect(await service.read('nobody', null)).toMatchObject({
        error: 'TEAM_GONE',
      });
    });
  });

  describe('the check of team items', () => {
    const review = async (...items: RecommendationItem[]) =>
      (await service.review('dev-team', items))!;
    const problemsOf = async (...items: RecommendationItem[]) =>
      (await review(...items)).problems;

    it('takes quotes that are in the text word for word', async () => {
      expect(
        await problemsOf(
          teamItem('W-1', {
            finding: 'duplicate',
            sources: [
              { path: 'members/reviewer/role', quote: SUITE },
              { path: 'instructionBlocks/shared/text', quote: SUITE },
            ],
            edits: [{ path: 'members/reviewer/role', value: 'Reviews.' }],
          }),
        ),
      ).toEqual([]);
    });

    it('holds the quote of a rule moving into a project to the team’s text word for word', async () => {
      const moved = (quote: string) =>
        teamItem('P-1', {
          target: 'project',
          location: 'p1',
          edits: undefined,
          change: 'Add the rule.',
          movesWith: 'W-1',
          sources: [{ path: 'members/reviewer/role', quote }],
        });

      expect(await problemsOf(moved(SUITE))).toEqual([]);
      const problems = await problemsOf(moved('Never run the suite.'));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('P-1');
      expect(problems[0]).toContain('not in it word for word');
    });

    it('refuses an overlay item whose change writes a key the overlay does not have, and takes one it has', async () => {
      const overlay = (change: string) =>
        teamItem('O-1', {
          target: 'overlay',
          location: 'p1',
          edits: undefined,
          change,
        });

      const problems = await problemsOf(
        overlay('members.reviewer.instructions: Label every smoke-test PR.'),
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('O-1');
      expect(problems[0]).toContain('members.reviewer.instructions');
      expect(
        await problemsOf(
          overlay(
            'members.reviewer.extraInstructions: Label every smoke-test PR.',
          ),
        ),
      ).toEqual([]);
    });

    it('names every misquote and every path that holds no text at once', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          finding: 'duplicate',
          sources: [
            { path: 'members/reviewer/role', quote: 'Always run the suite.' },
            { path: 'members/nobody/role', quote: SUITE },
            { path: 'members/builder', quote: SUITE },
          ],
          edits: [{ path: 'members/reviewer/role', value: 'Reviews.' }],
        }),
      );

      expect(problems).toHaveLength(3);
      expect(problems[0]).toContain('members/reviewer/role');
      expect(problems[0]).toContain('not in it word for word');
      expect(problems[1]).toContain('members/nobody/role');
      expect(problems[1]).toContain('no text of the team');
      expect(problems[2]).toContain('members/builder');
      expect(problems[2]).toContain('no text of the team');
    });

    it.each([
      [
        'an edit that does not apply',
        [{ find: 'no such words', replace: 'x' }],
        'INVALID_EDIT',
      ],
      [
        'an edit that leaves an invalid team',
        [{ path: 'members/builder', remove: true }],
        'INVALID_TEAM',
      ],
      [
        'edits that change nothing',
        [{ path: 'members/builder/character', value: 'Terse.' }],
        'leave the team as it is',
      ],
      [
        'foreign text it would write',
        [{ find: 'Terse.', replace: 'Краткий и точный.' }],
        'NOT_ENGLISH',
      ],
    ])('refuses %s', async (_case, edits, reason) => {
      const problems = await problemsOf(
        teamItem('W-1', { edits: edits as TeamEdit[] }),
      );

      expect(problems.join('\n')).toContain(reason);
      expect(problems.join('\n')).toContain('W-1');
    });

    it('holds every option of a contradiction to the same checks', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          finding: 'contradiction',
          options: [
            option('a', [{ find: 'Terse.', replace: 'Kurz.' }]),
            option('b', [{ find: 'Terse.', replace: 'Кратко.' }]),
          ],
        }),
        teamItem('W-2', {
          finding: 'contradiction',
          options: [
            option('a', [{ path: 'members/reviewer/model', value: 'opus' }]),
            option('b', [{ find: 'no such words', replace: 'x' }]),
          ],
        }),
      );

      expect(problems.join('\n')).toMatch(/NOT_ENGLISH — W-1 option b/);
      expect(problems.join('\n')).toMatch(/W-2 option b: INVALID_EDIT/);
    });

    it('measures each item and option on its own copy of the team', async () => {
      const result = await review(
        teamItem('W-1', { edits: [NARROW] }),
        teamItem('W-2', {
          finding: 'contradiction',
          options: [
            option('a', [
              {
                find: 'Skip the QA review after a self-review.',
                replace: 'Every change gets a QA review.',
              },
            ]),
            option('b', [
              { path: 'members/reviewer/instructions', remove: true },
            ]),
          ],
        }),
      );

      expect(result.problems).toEqual([]);
      expect(result.measured.get('W-1')?.changes).toEqual([
        {
          path: 'instructionBlocks/shared/audience',
          before: 'everyone',
          after: 'builder',
        },
      ]);
      expect(result.measured.get('W-1')?.textChange?.team).toMatchObject({
        before: { chars: textChars(await library()) },
        after: { chars: textChars(await library()) },
      });
      expect(
        result.measured
          .get('W-1')
          ?.textChange?.members.map((each) => each.memberId),
      ).toEqual(['reviewer', 'qa']);
      const options = result.measured.get('W-2')!.options!;
      expect(options.get('a')?.changes).toEqual([
        {
          path: 'members/reviewer/instructions',
          before: 'Skip the QA review after a self-review.',
          after: 'Every change gets a QA review.',
        },
      ]);
      expect(options.get('b')?.textChange.team.after.chars).toBe(
        textChars(await library()) - 39,
      );
    });

    it('refuses two items that change the same words', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          edits: [{ find: 'Terse.', replace: 'Brief.' }],
        }),
        teamItem('W-2', {
          edits: [{ find: 'Terse.', replace: 'Short.' }],
        }),
      );

      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('W-2');
    });

    it('refuses an option of a contradiction that clashes with another item', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          edits: [{ find: 'Terse.', replace: 'Brief.' }],
        }),
        teamItem('W-2', {
          finding: 'contradiction',
          options: [
            option('a', [{ path: 'members/reviewer/model', value: 'opus' }]),
            option('b', [{ find: 'Terse.', replace: 'Short.' }]),
          ],
        }),
      );

      expect(problems.join('\n')).toContain('W-2 option b');
    });

    it('names every pair of items that clash, not only the first', async () => {
      const problems = await problemsOf(
        teamItem('W-1', { edits: [{ find: 'Terse.', replace: 'Brief.' }] }),
        teamItem('W-2', { edits: [{ find: 'Terse.', replace: 'Short.' }] }),
        teamItem('W-3', {
          edits: [{ find: 'Tests the change.', replace: 'Tests it.' }],
        }),
        teamItem('W-4', {
          edits: [{ find: 'Tests the change.', replace: 'Checks it.' }],
        }),
      );

      expect(problems.join('\n')).toContain('W-2');
      expect(problems.join('\n')).toContain('W-4');
    });

    it('refuses two items that set the same field, which would keep only the second', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          edits: [
            { path: 'members/builder/instructions', value: 'Alpha rule.' },
          ],
        }),
        teamItem('W-2', {
          edits: [
            { path: 'members/builder/instructions', value: 'Beta rule.' },
          ],
        }),
      );

      expect(problems.join('\n')).toContain('W-2');
    });

    it('refuses a set that would wipe what an earlier item changes in the same field', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          edits: [
            {
              find: 'Work in your own worktree.',
              replace: 'Work in a worktree of your own.',
            },
          ],
        }),
        teamItem('W-2', {
          edits: [
            { path: 'members/builder/instructions', value: 'Beta rule.' },
          ],
        }),
      );

      expect(problems.join('\n')).toContain('W-2');
    });

    it('refuses second options of two contradictions that clash, both of which can be picked', async () => {
      const contradiction = (id: string, field: string) =>
        teamItem(id, {
          finding: 'contradiction',
          options: [
            option('a', [{ path: field, value: 'Something else.' }]),
            option('b', [{ find: 'Terse.', replace: `By ${id}.` }]),
          ],
        });

      const problems = await problemsOf(
        contradiction('W-1', 'members/reviewer/role'),
        contradiction('W-2', 'members/qa/role'),
      );

      expect(problems.join('\n')).toContain('W-2 option b');
    });

    it('refuses items that are valid alone and leave an invalid team together', async () => {
      const problems = await problemsOf(
        teamItem('W-1', {
          edits: [{ path: 'triggers/0/member', value: 'qa' }],
        }),
        teamItem('W-2', { edits: [{ path: 'members/qa', remove: true }] }),
      );

      expect(problems.join('\n')).toContain('W-2');
    });

    it('takes items that change different text', async () => {
      expect(
        await problemsOf(
          teamItem('W-1', { edits: [NARROW] }),
          teamItem('W-2', { edits: [SHORTEN] }),
        ),
      ).toEqual([]);
    });
  });

  describe('the measure of what is ticked', () => {
    const cardItem = (
      id: string,
      edits: TeamEdit[],
      team: Team,
    ): CardRecommendationItem => ({
      ...teamItem(id, { edits }),
      change: 'in words',
      changes: textEditsOf(team, edits)!,
    });

    async function fileCard(
      items: CardRecommendationItem[],
      seq: number,
      extra: Record<string, unknown> = {},
    ): Promise<void> {
      await db.seedItem('analysis', seq, new Date(), {
        kind: 'recommendations',
        payload: JSON.stringify({
          sourceRunId: 'source',
          sourceKind: 'team',
          timing: null,
          items,
          team: { slug: 'dev-team', hash: await hash() },
          ...extra,
        }),
      });
    }

    const measure = (
      ids: string[],
      choices?: RecommendationChoices,
      cardSeq = 1,
    ) =>
      service.measureSelection('analysis', {
        cardSeq,
        ids,
        ...(choices === undefined ? {} : { choices }),
      });

    beforeEach(async () => {
      await db.seedRun('analysis');
    });

    it('measures the team with every ticked edit made, which is not the sum of the items', async () => {
      const team = await library();
      await fileCard(
        [cardItem('W-1', [NARROW], team), cardItem('W-2', [SHORTEN], team)],
        1,
      );
      const reviewer = async (ids: string[]) => {
        const { textChange } = await measure(ids);
        const row = textChange!.members.find(
          (each) => each.memberId === 'reviewer',
        )!;
        return row.after.chars - row.before.chars;
      };

      const narrowOnly = await reviewer(['W-1']);
      const shortenOnly = await reviewer(['W-2']);
      const together = await reviewer(['W-1', 'W-2']);

      expect(narrowOnly).toBe(
        charsOf(NARROWED, 'reviewer') - charsOf(TEAM, 'reviewer'),
      );
      expect(shortenOnly).toBe(-DROPPED);
      expect(together).toBe(
        charsOf(BOTH, 'reviewer') - charsOf(TEAM, 'reviewer'),
      );
      expect(together).toBe(narrowOnly);
      expect(together).not.toBe(narrowOnly + shortenOnly);
    });

    it('reports the member and team sizes before and after all of them', async () => {
      const team = await library();
      await fileCard(
        [cardItem('W-1', [NARROW], team), cardItem('W-2', [SHORTEN], team)],
        1,
      );

      const { textChange, unavailable } = await measure(['W-1', 'W-2']);

      expect(unavailable).toBeNull();
      expect(textChange!.team.before.chars).toBe(textChars(TEAM));
      expect(textChange!.team.after.chars).toBe(textChars(BOTH));
      expect(textChange!.team.after.chars).toBe(textChars(TEAM) - DROPPED);
      for (const memberId of ['builder', 'reviewer', 'qa']) {
        const row = textChange!.members.find(
          (each) => each.memberId === memberId,
        );
        const before = charsOf(TEAM, memberId);
        const after = charsOf(BOTH, memberId);
        if (before === after) {
          expect(row).toBeUndefined();
        } else {
          expect([row!.before.chars, row!.after.chars]).toEqual([
            before,
            after,
          ]);
        }
      }
    });

    it('measures only the option picked for a contradiction', async () => {
      const team = await library();
      const options = [
        option('a', [
          { path: 'members/reviewer/instructions', value: 'Short.' },
        ]),
        option('b', [
          {
            path: 'members/reviewer/instructions',
            value: 'A much longer instruction than the one it replaces here.',
          },
        ]),
      ].map((each) => ({ ...each, changes: textEditsOf(team, each.edits)! }));
      await fileCard(
        [
          {
            ...teamItem('W-1', { finding: 'contradiction' }),
            change: 'in words',
            options,
          },
        ],
        1,
      );

      expect(
        (await measure(['W-1'], { 'W-1': 'a' })).textChange!.team.after.chars,
      ).toBe(textChars(TEAM) - 39 + 6);
      expect(
        (await measure(['W-1'], { 'W-1': 'b' })).textChange!.team.after.chars,
      ).toBe(textChars(TEAM) - 39 + 56);
      expect(await measure(['W-1'])).toMatchObject({
        textChange: null,
        unavailable: expect.stringContaining('no option picked'),
      });
    });

    it('answers neither when nothing ticked changes the text', async () => {
      const team = await library();
      await fileCard(
        [
          cardItem('W-1', [NARROW], team),
          {
            ...teamItem('R-1', { target: 'repo' }),
            change: 'add a rule',
            edits: undefined,
          },
        ],
        1,
      );
      await fileCard([{ ...teamItem('W-9'), change: 'prose only' }], 2);

      for (const answer of [
        await measure(['R-1']),
        await measure(['W-9'], undefined, 2),
      ]) {
        expect(answer).toEqual({ textChange: null, unavailable: null });
      }
    });

    it('says why there is no figure once the team changed under the card', async () => {
      const team = await library();
      await fileCard([cardItem('W-1', [NARROW], team)], 1);
      const stored = await store.get('dev-team');
      await store.save(
        'dev-team',
        {
          ...stored.team,
          instructionBlocks: [
            { ...stored.team.instructionBlocks[0]!, audience: ['qa'] },
            stored.team.instructionBlocks[1]!,
          ],
        },
        stored.hash,
      );

      expect(await measure(['W-1'])).toEqual({
        textChange: null,
        unavailable: expect.stringContaining('W-1'),
      });
    });

    it('says why there is no figure once the team is gone', async () => {
      const team = await library();
      await fileCard([cardItem('W-1', [NARROW], team)], 1, {
        team: { slug: 'gone', hash: 'h' },
      });

      expect(await measure(['W-1'])).toEqual({
        textChange: null,
        unavailable: expect.stringContaining('no longer in the library'),
      });
    });

    it('takes a changed library that the ticked edits do not touch', async () => {
      const team = await library();
      await fileCard([cardItem('W-1', [NARROW], team)], 1);
      const stored = await store.get('dev-team');
      await store.save(
        'dev-team',
        {
          ...stored.team,
          members: stored.team.members.map((each) =>
            each.id === 'qa' ? { ...each, role: 'Tests it thoroughly.' } : each,
          ),
        },
        stored.hash,
      );

      expect((await measure(['W-1'])).unavailable).toBeNull();
    });
  });
});
