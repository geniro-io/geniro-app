import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type { Item } from '../../runs/entity/item.entity';
import type { Run } from '../../runs/entity/run.entity';
import type {
  CardRecommendationItem,
  ItemWire,
  RecommendationChoices,
  RecommendationOption,
  RecommendationsPayload,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type { ChatService } from './chat.service';
import { RecommendationsApplyService } from './recommendations-apply.service';

function item(id: string, title: string): CardRecommendationItem {
  return {
    id,
    target: id.startsWith('W')
      ? 'team'
      : id.startsWith('M')
        ? 'memory'
        : 'repo',
    territory: id.startsWith('W') ? 'process' : 'domain',
    kind: id.startsWith('W')
      ? 'parallelize'
      : id.startsWith('M')
        ? 'update'
        : 'ADD',
    location: id.startsWith('W')
      ? 'reviewer'
      : id.startsWith('M')
        ? 'm12'
        : 'AGENTS.md:12',
    title,
    change: `the exact change for ${id}`,
    evidence: [{ seq: 4, quote: 'waited' }],
    rootCause: 'serial calls',
    impact: {
      minutesSaved: 12,
      costSavedUsd: null,
      basis: 'critical path',
      confidence: 4,
      outcome: 'reviewer waits end',
    },
    risk: { level: 'low', note: 'none' },
  };
}

const CARD: RecommendationsPayload = {
  sourceRunId: 'source',
  sourceKind: 'team',
  timing: null,
  items: [item('W-1', 'Run reviewers in parallel'), item('R-1', 'Add a rule')],
};

function build(
  options: {
    analysis?: boolean;
    teamAnalysis?: boolean;
    builder?: boolean;
    card?: Partial<Item> | null;
    appliedCards?: number[];
  } = {},
) {
  const sendMessage = vi.fn(() => Promise.resolve({ seq: 9 } as ItemWire));
  const recordAnalysisRow = vi.fn(() => Promise.resolve({} as ItemWire));
  const recordApply = vi.fn(() => Promise.resolve({ seq: 10 } as ItemWire));
  const service = new RecommendationsApplyService(
    { fork: () => ({}) } as unknown as EntityManager,
    {
      getById: () =>
        Promise.resolve({
          id: 'analysis',
          analysisSourceRunId:
            options.analysis === false || options.teamAnalysis
              ? null
              : 'source',
          analysisTeamSlug: options.teamAnalysis ? 'team' : null,
          editsTeamSlug: options.builder ? 'team' : null,
        } as Run),
    } as unknown as RunDao,
    {
      rowAtSeq: () =>
        Promise.resolve(
          options.card === null
            ? null
            : ({
                kind: 'recommendations',
                payload: JSON.stringify(CARD),
                ...options.card,
              } as Item),
        ),
      userMessagesInOrder: () =>
        Promise.resolve(
          (options.appliedCards ?? []).map((cardSeq, index) => ({
            seq: index,
            payload: JSON.stringify({
              text: 'apply',
              apply: { cardSeq, ids: ['W-1'] },
            }),
          })),
        ),
    } as unknown as ItemDao,
    { sendMessage, recordAnalysisRow, recordApply } as unknown as ChatService,
  );
  return { service, sendMessage, recordAnalysisRow, recordApply };
}

describe('RecommendationsApplyService.apply', () => {
  it('sends the selected items in full and persists the selection with the press id', async () => {
    const { service, sendMessage } = build();

    await service.apply('analysis', {
      cardSeq: 5,
      ids: ['W-1'],
      note: 'careful with the reviewer',
      clientMessageId: 'press-1',
    });

    const [runId, text, images, options] = sendMessage.mock
      .calls[0] as unknown as [
      string,
      string,
      unknown[],
      Record<string, unknown>,
    ];
    expect(runId).toBe('analysis');
    expect(images).toEqual([]);
    expect(text).toContain('### W-1 · Run reviewers in parallel');
    expect(text).toContain('Target: team · process · parallelize · reviewer');
    expect(text).toContain('the exact change for W-1');
    expect(text).not.toContain('the exact change for R-1');
    expect(text).toContain('Not selected — leave alone: R-1.');
    expect(text).toContain('Note from the user: careful with the reviewer');
    expect(text).toContain('mark_recommendations with cardSeq 5');
    expect(options).toEqual({
      clientMessageId: 'press-1',
      apply: { cardSeq: 5, ids: ['W-1'] },
    });
  });

  it('sends a memory item with its handle and kind, and keeps it on the card', async () => {
    const { service, sendMessage } = build({
      card: {
        payload: JSON.stringify({
          ...CARD,
          items: [...CARD.items, item('M-1', 'Correct a stale note')],
        }),
      },
    });

    await service.apply('analysis', {
      cardSeq: 5,
      ids: ['M-1'],
      clientMessageId: 'press-4',
    });

    const text = (sendMessage.mock.calls[0] as unknown as [string, string])[1];
    expect(text).toContain('### M-1 · Correct a stale note');
    expect(text).toContain('Target: memory · domain · update · m12');
    expect(text).toContain('the exact change for M-1');
    expect(text).toContain('Not selected — leave alone: W-1, R-1.');
  });

  it('refuses a card whose items name no territory, and sends nothing', async () => {
    const untagged = CARD.items.map(({ territory: _omitted, ...rest }) => rest);
    const { service, sendMessage } = build({
      card: { payload: JSON.stringify({ ...CARD, items: untagged }) },
    });

    await expect(
      service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-1'],
        clientMessageId: 'press-3',
      }),
    ).rejects.toMatchObject({ errorCode: 'RECOMMENDATIONS_UNREADABLE' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('refuses a second Apply of the same card, and sends nothing', async () => {
    const { service, sendMessage } = build({ appliedCards: [5] });

    await expect(
      service.apply('analysis', {
        cardSeq: 5,
        ids: ['R-1'],
        clientMessageId: 'press-2',
      }),
    ).rejects.toMatchObject({ errorCode: 'ALREADY_APPLIED' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('lets a different card be applied after another one was', async () => {
    const { service, sendMessage } = build({ appliedCards: [3] });

    await service.apply('analysis', {
      cardSeq: 5,
      ids: ['W-1'],
      clientMessageId: 'press-3',
    });

    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  describe('a move', () => {
    const MOVE: RecommendationsPayload = {
      ...CARD,
      items: [
        item('R-1', 'Take the guide out of AGENTS.md'),
        {
          ...item('K-1', 'Keep the guide as a document'),
          target: 'knowledge',
          kind: 'add',
          location: 'new',
          document: { place: 'global', title: 'Guide', whenToRead: 'W.' },
          movesWith: 'R-1',
        },
      ],
    };

    it.each([[['K-1']], [['R-1']]])(
      'refuses %j alone, sending nothing',
      async (ids) => {
        const { service, sendMessage } = build({
          card: { payload: JSON.stringify(MOVE) },
        });

        await expect(
          service.apply('run-1', { cardSeq: 9, ids, clientMessageId: 'c' }),
        ).rejects.toMatchObject({ errorCode: 'MOVE_SPLIT' });
        expect(sendMessage).not.toHaveBeenCalled();
      },
    );

    const RULE_MOVE: RecommendationsPayload = {
      ...CARD,
      items: [
        item('W-1', 'Take the acme rule out of the team'),
        {
          ...item('P-1', 'Give the acme rule to its project'),
          target: 'project',
          location: 'p-acme',
          evidence: [],
          sources: [{ path: 'members/reviewer/instructions', quote: 'acme' }],
          movesWith: 'W-1',
        },
      ],
    };

    it.each([[['W-1']], [['P-1']]])(
      'refuses %j of a rule moving into a project alone, sending nothing',
      async (ids) => {
        const { service, sendMessage } = build({
          card: { payload: JSON.stringify(RULE_MOVE) },
        });

        await expect(
          service.apply('run-1', { cardSeq: 9, ids, clientMessageId: 'c' }),
        ).rejects.toMatchObject({ errorCode: 'MOVE_SPLIT' });
        expect(sendMessage).not.toHaveBeenCalled();
      },
    );

    it('sends both halves of a rule moving into a project together', async () => {
      const { service, sendMessage } = build({
        card: { payload: JSON.stringify(RULE_MOVE) },
      });

      await service.apply('run-1', {
        cardSeq: 9,
        ids: ['P-1', 'W-1'],
        clientMessageId: 'c',
      });

      expect(sendMessage).toHaveBeenCalledTimes(1);
    });

    it('sends both sides, naming the document and what it moves with', async () => {
      const { service, sendMessage } = build({
        card: { payload: JSON.stringify(MOVE) },
      });

      await service.apply('run-1', {
        cardSeq: 9,
        ids: ['K-1', 'R-1'],
        clientMessageId: 'c',
      });

      const [, text] = sendMessage.mock.calls[0] as unknown as [string, string];
      expect(text).toContain('Document: global');
      expect(text).toContain('Moves with: R-1');
    });
  });

  it('refuses an id the card does not hold', async () => {
    await expect(
      build().service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-9'],
        clientMessageId: 'press-1',
      }),
    ).rejects.toMatchObject({ errorCode: 'UNKNOWN_RECOMMENDATION' });
  });

  it('refuses a seq that is not a recommendations card, and a chat that is not an analysis', async () => {
    await expect(
      build({ card: { kind: 'message' } }).service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-1'],
        clientMessageId: 'press-1',
      }),
    ).rejects.toMatchObject({ errorCode: 'RECOMMENDATIONS_NOT_FOUND' });
    await expect(
      build({ analysis: false }).service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-1'],
        clientMessageId: 'press-1',
      }),
    ).rejects.toMatchObject({ errorCode: 'NOT_AN_ANALYSIS' });
  });

  it("applies a team analysis's card like a thread analysis's", async () => {
    await expect(
      build({ teamAnalysis: true }).service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-1'],
        clientMessageId: 'press-1',
      }),
    ).resolves.toEqual({ seq: 9 });
  });

  it("applies the card a team's builder chat posted", async () => {
    const { service, sendMessage } = build({ analysis: false, builder: true });

    await expect(
      service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-1'],
        clientMessageId: 'press-1',
      }),
    ).resolves.toEqual({ seq: 9 });
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});

describe('RecommendationsApplyService.keep', () => {
  it('marks every item skipped as kept, records a report Apply naming every id, and sends no turn', async () => {
    const { service, sendMessage, recordAnalysisRow, recordApply } = build();

    const row = await service.keep('analysis', 5);

    expect(row).toEqual({ seq: 10 });
    expect(sendMessage).not.toHaveBeenCalled();
    expect(recordAnalysisRow).toHaveBeenCalledWith(
      'analysis',
      'recommendation_outcome',
      {
        cardSeq: 5,
        outcomes: [
          { id: 'W-1', status: 'skipped', note: 'Kept as report' },
          { id: 'R-1', status: 'skipped', note: 'Kept as report' },
        ],
      },
    );
    expect(recordApply).toHaveBeenCalledWith('analysis', 'Kept as report', {
      cardSeq: 5,
      ids: ['W-1', 'R-1'],
      action: 'report',
    });
  });

  it("keeps a team builder chat's card too", async () => {
    const { service, recordApply } = build({ analysis: false, builder: true });

    await service.keep('analysis', 5);

    expect(recordApply).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a chat that is no analysis', { analysis: false }, 'NOT_AN_ANALYSIS'],
    ['a missing card', { card: null }, 'RECOMMENDATIONS_NOT_FOUND'],
    ['a card already applied', { appliedCards: [5] }, 'ALREADY_APPLIED'],
    [
      "a system analysis's card",
      { card: { payload: JSON.stringify({ ...CARD, sourceKind: 'system' }) } },
      'NOT_AN_ANALYSIS',
    ],
    [
      'a card with no items',
      { card: { payload: JSON.stringify({ ...CARD, items: [] }) } },
      'NOTHING_TO_KEEP',
    ],
  ])('refuses %s and writes nothing', async (_name, options, code) => {
    const { service, recordAnalysisRow, recordApply } = build(options);

    await expect(service.keep('analysis', 5)).rejects.toMatchObject({
      errorCode: code,
    });
    expect(recordAnalysisRow).not.toHaveBeenCalled();
    expect(recordApply).not.toHaveBeenCalled();
  });

  it('refuses an Apply or a second keep of a card while a keep of it is being written', async () => {
    const { service, sendMessage, recordApply } = build();

    const keeping = service.keep('analysis', 5);
    const racing = [
      service.apply('analysis', {
        cardSeq: 5,
        ids: ['W-1'],
        clientMessageId: 'press-1',
      }),
      service.keep('analysis', 5),
    ];

    await expect(keeping).resolves.toEqual({ seq: 10 });
    for (const press of racing) {
      await expect(press).rejects.toMatchObject({
        errorCode: 'ALREADY_APPLIED',
      });
    }
    expect(sendMessage).not.toHaveBeenCalled();
    expect(recordApply).toHaveBeenCalledTimes(1);
  });
});

describe('RecommendationsApplyService.apply — a contradiction', () => {
  const option = (id: RecommendationOption['id']) => ({
    id,
    label: `Keep rule ${id}`,
    consequence: 'The team follows it.',
    edits: [{ path: 'members/reviewer/role', value: `Role ${id}` }],
    changes: [
      {
        path: 'members/reviewer/role',
        before: 'Reviews.',
        after: `Role ${id}`,
      },
    ],
  });
  const CONTRADICTION: CardRecommendationItem = {
    ...item('W-2', 'Two rules disagree'),
    change: 'in words',
    finding: 'contradiction',
    options: [option('a'), option('b')],
  };
  const PLAIN: CardRecommendationItem = {
    ...item('W-1', 'Shorten the block'),
    change: 'in words',
    edits: [{ path: 'name', value: 'x' }],
    changes: [{ path: 'name', before: 'y', after: 'x' }],
  };
  const card = {
    payload: JSON.stringify({ ...CARD, items: [PLAIN, CONTRADICTION] }),
  };
  const press = (ids: string[], choices?: RecommendationChoices) => ({
    cardSeq: 5,
    ids,
    ...(choices === undefined ? {} : { choices }),
    clientMessageId: 'press-1',
  });

  it.each<[string, RecommendationChoices | undefined]>([
    ['no pick', undefined],
    ['a pick for another item only', { 'W-1': 'a' }],
    ['an option the item does not have', { 'W-2': 'c' }],
  ])('refuses %s with CHOICE_NEEDED and sends nothing', async (_c, choices) => {
    const { service, sendMessage } = build({ card });

    await expect(
      service.apply('analysis', press(['W-1', 'W-2'], choices)),
    ).rejects.toMatchObject({ errorCode: 'CHOICE_NEEDED' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('persists the pick and only picks of applied contradictions on the message', async () => {
    const { service, sendMessage } = build({ card });

    await service.apply(
      'analysis',
      press(['W-1', 'W-2'], { 'W-2': 'b', 'W-1': 'a' }),
    );

    const options = (
      sendMessage.mock.calls[0] as unknown as [
        string,
        string,
        unknown[],
        { apply: unknown },
      ]
    )[3];
    expect(options.apply).toEqual({
      cardSeq: 5,
      ids: ['W-1', 'W-2'],
      choices: { 'W-2': 'b' },
    });
  });

  it('tells the analysis which option was picked and that the card holds the edits', async () => {
    const { service, sendMessage } = build({ card });

    await service.apply('analysis', press(['W-2'], { 'W-2': 'b' }));

    const text = (sendMessage.mock.calls[0] as unknown as [string, string])[1];
    expect(text).toContain('The user picked option b: Keep rule b');
    expect(text).toContain('save_team_change');
    expect(text).toContain('members/reviewer/role');
    expect(text).not.toContain('Keep rule a');
    expect(text).not.toContain('Role b');
  });

  it('asks no pick for a contradiction left unticked, and sends no choices', async () => {
    const { service, sendMessage } = build({ card });

    await service.apply('analysis', press(['W-1']));

    const call = sendMessage.mock.calls[0] as unknown as [
      string,
      string,
      unknown[],
      { apply: unknown },
    ];
    expect(call[3].apply).toEqual({ cardSeq: 5, ids: ['W-1'] });
  });
});
