import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MemoryService } from '../../memory/services/memory.service';
import type { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import type { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { Item } from '../../runs/entity/item.entity';
import type { Run } from '../../runs/entity/run.entity';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import {
  type AnalysedRun,
  type AnalysisFiled,
  type AnalysisSink,
  type AnalysisTurn,
  type DigestToolUsage,
  type FoldedRun,
  type ItemWire,
  MAX_RECOMMENDATION_HOTSPOTS,
  MAX_RECOMMENDATIONS_PER_TARGET,
  type MemberAssessment,
  NO_CARD_READERS,
  type PullRequestLifecycle,
  type RecommendationItem,
  type RecommendationsCall,
  type RecommendationsPayload,
  RecommendationsPayloadSchema,
  type RecommendationsReport,
  type RecommendationsTeamPopulation,
  type RunFold,
  type TeamPopulationReader,
  type TeamVersionIndexReader,
  type ToolUsageFigures,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type { WallTurnDao } from '../dao/wall-turn.dao';
import type { CardPullRequest } from '../utils/team-runs-fold';
import { toolCallHandBackMs } from '../utils/tool-call-hand-back';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import {
  AnalysisReportsService,
  checkItems,
  checkMembers,
  checkToolItems,
} from './analysis-reports.service';
import type { RunKindRowsCache } from './run-kind-rows.cache';
import type { RunOutcomeHistoryService } from './run-outcome-history.service';
import {
  LIFECYCLE_READ_MARGIN_MS,
  ThreadReaderService,
} from './thread-reader.service';
import type { ThreadTimelineService } from './thread-timeline.service';

const READER_WITHOUT_FAILURES = {
  undoneHostToolFailures: () => Promise.resolve([]),
} as unknown as ThreadReaderService;

const PATCH_NOT_KEPT =
  'Nothing of this patch was kept — the card stands as it was before it: send one `patch` with every fix, these included';
const KEPT_FOR_PATCH =
  'The card is kept for this turn: send only `patch` with what fixes these, never the whole card again';

const CARD: RecommendationsPayload = {
  sourceRunId: 'source',
  sourceKind: 'team',
  timing: null,
  items: [
    {
      id: 'W-1',
      target: 'team',
      territory: 'process',
      kind: 'parallelize',
      location: 'reviewer',
      title: 'Parallel reviewers',
      change: 'edges: …',
      evidence: [{ seq: 4, quote: 'waiting' }],
      rootCause: 'serial',
      impact: { minutesSaved: 12, basis: 'critical path', confidence: 4 },
      risk: { level: 'low', note: 'none' },
    },
  ],
};

const { change: _prose, ...FILED } = CARD.items[0]!;

const ITEM: RecommendationItem = {
  ...FILED,
  options: undefined,
  edits: [{ path: 'members/reviewer/model', value: 'opus' }],
  impact: {
    minutesSaved: 12,
    costSavedUsd: 0.4,
    basis: 'critical path',
    confidence: 4,
    outcome: 'reviewer 30m → 18m per run',
  },
};

/** `ITEM` as any other target carries it: its change in words, no edits. */
const PROSE: RecommendationItem = {
  ...ITEM,
  edits: undefined,
  change: 'edges: …',
};

/** A sink's report as these cases call it, a whole team card carrying its text review unless the case leaves it out on purpose. */
function reportOf(sink: AnalysisSink) {
  return (
    call: RecommendationsCall,
    versionIndex: TeamVersionIndexReader | null,
    population: TeamPopulationReader | null,
  ) =>
    sink.report(
      'whole' in call && sink.turn.team
        ? {
            whole: {
              instructionReview: { checked: 'Every field was compared.' },
              ...call.whole,
            },
          }
        : call,
      { versionIndex, population, reviewTeamText: null },
    );
}

function sink(
  cardAt: number | null,
  card: unknown = CARD,
  applied: readonly string[] = [],
  purpose: AnalysisTurn['purpose'] = undefined,
) {
  const written: { kind: string; payload: object }[] = [];
  const service = new AnalysisReportsService(
    { fork: () => ({}) } as unknown as EntityManager,
    {} as RunDao,
    {
      rowAtSeq: (_runId: string, seq: number) =>
        Promise.resolve(
          seq === cardAt
            ? ({
                kind: 'recommendations',
                payload: JSON.stringify(card),
              } as Item)
            : null,
        ),
      userMessagesInOrder: () =>
        Promise.resolve(
          applied.length === 0
            ? []
            : [
                {
                  payload: JSON.stringify({
                    apply: { cardSeq: cardAt, ids: applied },
                  }),
                },
              ],
        ),
      recommendationOutcomeRows: () =>
        Promise.resolve(
          written.map(({ payload }, seq) => ({
            seq,
            payload: JSON.stringify(payload),
          })),
        ),
    } as unknown as ItemDao,
    {} as ThreadTimelineService,
    { enabled: true } as MemoryService,
    READER_WITHOUT_FAILURES,
    {} as ProjectScopeService,
  );
  const analysis = service.sinkFor(
    {
      analysisRunId: 'analysis',
      sourceRunId: 'source',
      snapshotSeq: 9,
      sourceWorking: false,
      purpose,
    },
    (kind, payload) => {
      written.push({ kind, payload });
      return Promise.resolve({ seq: 20 } as ItemWire);
    },
  );
  return { written, report: reportOf(analysis), mark: analysis.mark };
}

describe('AnalysisReportsService — outcomes', () => {
  it('writes one outcome row against the card it names', async () => {
    const { mark, written } = sink(7);
    const marks = {
      cardSeq: 7,
      outcomes: [
        { id: 'W-1', status: 'applied' as const, backup: '.backups/x.yaml' },
      ],
    };

    expect(await mark(marks)).toEqual({
      status: 'recorded',
      seq: 20,
      count: 1,
      allMarked: false,
    });
    expect(written).toEqual([
      { kind: 'recommendation_outcome', payload: marks },
    ]);
  });

  it('says when the last item the Apply selected is marked, whatever its status', async () => {
    const { mark } = sink(
      7,
      { ...CARD, items: [...CARD.items, { ...CARD.items[0], id: 'R-4' }] },
      ['W-1', 'R-4'],
    );

    expect(
      await mark({ cardSeq: 7, outcomes: [{ id: 'W-1', status: 'applied' }] }),
    ).toMatchObject({ allMarked: false });
    expect(
      await mark({ cardSeq: 7, outcomes: [{ id: 'R-4', status: 'skipped' }] }),
    ).toMatchObject({ allMarked: true });
  });

  it('still marks a card whose stored figures no longer read', async () => {
    const { mark, written } = sink(7, {
      ...CARD,
      teamStats: { runs: -1, agents: 'none' },
    });

    expect(
      await mark({ cardSeq: 7, outcomes: [{ id: 'W-1', status: 'applied' }] }),
    ).toMatchObject({ status: 'recorded' });
    expect(written).toHaveLength(1);
  });

  it('refuses an id the card does not hold, and a seq that is not a card', async () => {
    const { mark, written } = sink(7);

    expect(
      await mark({ cardSeq: 7, outcomes: [{ id: 'R-4', status: 'failed' }] }),
    ).toEqual({ status: 'refused', reason: 'the card has no R-4' });
    expect(
      await mark({ cardSeq: 8, outcomes: [{ id: 'W-1', status: 'applied' }] }),
    ).toMatchObject({ status: 'refused' });
    expect(written).toEqual([]);
  });
});

describe('AnalysisReportsService — a lessons reflection', () => {
  it('refuses a card a reflection sends, recording nothing', async () => {
    const { report, written } = sink(7, CARD, [], 'lessons');

    expect(await report({ whole: CARD }, null, null)).toEqual({
      status: 'refused',
      reason: expect.stringContaining('LESSONS_REFLECTION'),
    });
    expect(written).toEqual([]);
  });

  it('refuses an outcome a reflection marks, recording nothing', async () => {
    const { mark, written } = sink(7, CARD, [], 'lessons');

    expect(
      await mark({ cardSeq: 7, outcomes: [{ id: 'W-1', status: 'applied' }] }),
    ).toEqual({
      status: 'refused',
      reason: expect.stringContaining('LESSONS_REFLECTION'),
    });
    expect(written).toEqual([]);
  });

  it('still records an outcome a review analysis marks', async () => {
    const { mark, written } = sink(7, CARD, [], 'review');

    expect(
      await mark({ cardSeq: 7, outcomes: [{ id: 'W-1', status: 'applied' }] }),
    ).toMatchObject({ status: 'recorded' });
    expect(written).toHaveLength(1);
  });
});

describe('checkItems', () => {
  const memoryItem: RecommendationItem = {
    ...PROSE,
    id: 'M-1',
    target: 'memory' as const,
    kind: 'forget',
    location: 'm12',
  };

  it('caps memory items per target like any other', () => {
    const over = Array.from(
      { length: MAX_RECOMMENDATIONS_PER_TARGET + 1 },
      (_, index) => ({ ...memoryItem, id: `M-${index + 1}` }),
    );

    expect(
      checkItems(
        {
          hotspots: [],
          items: over.map((item) => ({
            ...item,
            impact: { ...item.impact, costSavedUsd: null, outcome: 'gone' },
          })),
        },
        'chat',
        true,
        new Set(),
      ),
    ).toContainEqual(
      expect.stringContaining(
        `${MAX_RECOMMENDATIONS_PER_TARGET + 1} memory items`,
      ),
    );
  });

  const projectItem: RecommendationItem = {
    ...PROSE,
    id: 'P-1',
    target: 'project' as const,
    kind: 'update',
    location: 'p-billing',
    impact: {
      ...ITEM.impact,
      costSavedUsd: null,
      outcome: 'fewer retries',
    },
  };

  it('takes a P- item naming an analysed run’s project, in a chat analysis too', () => {
    expect(
      checkItems(
        { hotspots: [], items: [projectItem] },
        'chat',
        true,
        new Set(['p-billing']),
      ),
    ).toEqual([]);
  });

  it('refuses a P- item naming another project, and any when no analysed run has one', () => {
    expect(
      checkItems(
        { hotspots: [], items: [{ ...projectItem, location: 'p-other' }] },
        'chat',
        true,
        new Set(['p-billing']),
      ),
    ).toContainEqual(expect.stringContaining('location must be the projectId'));
    expect(
      checkItems(
        { hotspots: [], items: [projectItem] },
        'team',
        true,
        new Set(),
      ),
    ).toContainEqual(expect.stringContaining('belong to no project'));
  });

  const overlayItem: RecommendationItem = {
    ...projectItem,
    id: 'O-1',
    target: 'overlay' as const,
  };

  it('takes an O- item naming an analysed team run’s project', () => {
    expect(
      checkItems(
        { hotspots: [], items: [overlayItem] },
        'team',
        true,
        new Set(['p-billing']),
      ),
    ).toEqual([]);
  });

  it('refuses an O- item for a plain chat, for another project, and when no analysed run has one', () => {
    expect(
      checkItems(
        { hotspots: [], items: [overlayItem] },
        'chat',
        true,
        new Set(['p-billing']),
      ),
    ).toContainEqual(expect.stringContaining('no team overlay to change'));
    expect(
      checkItems(
        { hotspots: [], items: [{ ...overlayItem, location: 'p-other' }] },
        'team',
        true,
        new Set(['p-billing']),
      ),
    ).toContainEqual(
      expect.stringContaining(
        'location must be the projectId whose overlay it changes',
      ),
    );
    expect(
      checkItems(
        { hotspots: [], items: [overlayItem] },
        'team',
        true,
        new Set(),
      ),
    ).toContainEqual(
      expect.stringContaining('overlay recommendations cannot apply'),
    );
  });

  describe('a rule moved out of the team into one project', () => {
    const ruleOut: RecommendationItem = { ...ITEM, id: 'W-7' };
    const ruleIn: RecommendationItem = {
      ...projectItem,
      id: 'P-7',
      movesWith: 'W-7',
      evidence: [],
      sources: [{ path: 'members/reviewer/instructions', quote: 'In acme' }],
      impact: { ...projectItem.impact, minutesSaved: 0, costSavedUsd: null },
    };
    const check = (items: RecommendationItem[]) =>
      checkItems({ hotspots: [], items }, 'team', true, new Set(['p-billing']));

    it('takes the project or overlay half quoting the team’s rule, with no row cited and no saving claimed', () => {
      expect(check([ruleOut, ruleIn])).toEqual([]);
      expect(
        check([ruleOut, { ...ruleIn, id: 'O-7', target: 'overlay' }]),
      ).toEqual([]);
    });

    it('refuses a half whose other side is missing, is no team item, or is a contradiction', () => {
      expect(check([ruleIn])).toContainEqual(
        expect.stringContaining(
          'movesWith names W-7, which is not on this card',
        ),
      );
      expect(
        check([
          { ...PROSE, id: 'R-7', target: 'repo' },
          { ...ruleIn, movesWith: 'R-7' },
        ]),
      ).toContainEqual(expect.stringContaining('and R-7 is not a team item'));
      expect(
        check([
          {
            ...ruleOut,
            edits: undefined,
            finding: 'contradiction',
            options: [],
          },
          ruleIn,
        ]),
      ).toContainEqual(expect.stringContaining('W-7 is a contradiction'));
    });

    it('refuses one rule moving into two places', () => {
      expect(
        check([ruleOut, ruleIn, { ...ruleIn, id: 'O-7', target: 'overlay' }]),
      ).toContainEqual(
        expect.stringContaining('W-7 moves with both P-7 and O-7'),
      );
    });

    it('takes a quote only on the half of a move, and holds it to no saving', () => {
      expect(check([{ ...ruleIn, movesWith: undefined }])).toContainEqual(
        expect.stringContaining('only a team item (W-…) carries `sources`'),
      );
      expect(
        check([ruleOut, { ...ruleIn, sources: undefined }]),
      ).toContainEqual(
        expect.stringContaining(
          'quote in `sources` the rule W-7 takes out of the team',
        ),
      );
      expect(
        check([
          ruleOut,
          { ...ruleIn, impact: { ...ruleIn.impact, minutesSaved: 3 } },
        ]),
      ).toContainEqual(expect.stringContaining('claims no time or money'));
    });
  });

  it('refuses an O- item for a project that defaults to another team', () => {
    expect(
      checkItems(
        { hotspots: [], items: [overlayItem] },
        'team',
        true,
        new Set(['p-billing']),
        new Set(),
      ),
    ).toContainEqual(expect.stringContaining('defaults to another team'));
  });

  it('reports every problem of a card at once, each item and each target', () => {
    const problems = checkItems(
      {
        hotspots: [],
        items: [
          ITEM,
          { ...ITEM, id: 'W-2' },
          { ...projectItem, location: 'p-other' },
          ...Array.from(
            { length: MAX_RECOMMENDATIONS_PER_TARGET + 1 },
            (_, index) => ({ ...memoryItem, id: `M-${index + 1}` }),
          ),
        ],
      },
      'chat',
      false,
      new Set(['p-billing']),
    );

    expect(problems).toHaveLength(MAX_RECOMMENDATIONS_PER_TARGET + 5);
    expect(problems).toContainEqual(
      expect.stringContaining('W-1: the analysed thread is a plain chat'),
    );
    expect(problems).toContainEqual(
      expect.stringContaining('W-2: the analysed thread is a plain chat'),
    );
    expect(problems).toContainEqual(
      expect.stringContaining('location must be the projectId'),
    );
    expect(problems).toContainEqual(
      expect.stringContaining(
        `M-${MAX_RECOMMENDATIONS_PER_TARGET + 1}: the shared memory is off`,
      ),
    );
    expect(problems).toContainEqual(
      expect.stringContaining(
        `${MAX_RECOMMENDATIONS_PER_TARGET + 1} memory items`,
      ),
    );
  });
});

describe('checkItems — external items', () => {
  const EXTERNAL: RecommendationItem = {
    ...PROSE,
    id: 'X-1',
    target: 'external' as const,
    kind: 'check',
    location: '/Users/me/other-repo',
  };
  const projectFolder = () => true;

  it("takes an X- item naming a local project's folder, in a team and in a plain chat", () => {
    expect(
      checkItems(
        { hotspots: [], items: [EXTERNAL] },
        'team',
        true,
        new Set(),
        new Set(),
        false,
        projectFolder,
      ),
    ).toEqual([]);
    expect(
      checkItems(
        { hotspots: [], items: [EXTERNAL] },
        'chat',
        true,
        new Set(),
        new Set(),
        false,
        projectFolder,
      ),
    ).toEqual([]);
  });

  it("refuses a relative location, and an absolute one that is no local project's folder", () => {
    expect(
      checkItems(
        {
          hotspots: [],
          items: [{ ...EXTERNAL, location: 'other-repo' }],
        },
        'chat',
        true,
        new Set(),
        new Set(),
        false,
        projectFolder,
      ),
    ).toContainEqual(
      expect.stringContaining('location must be the folder of a local project'),
    );
    expect(
      checkItems(
        { hotspots: [], items: [EXTERNAL] },
        'chat',
        true,
        new Set(),
        new Set(),
        false,
        () => false,
      ),
    ).toContainEqual(
      expect.stringContaining('location must be the folder of a local project'),
    );
  });

  it('refuses an X- id on another target, and an external item under another target’s id', () => {
    expect(
      checkItems(
        { hotspots: [], items: [{ ...EXTERNAL, target: 'team' }] },
        'team',
        true,
        new Set(),
        new Set(),
        false,
        projectFolder,
      ),
    ).toContainEqual(
      expect.stringContaining('X-1 is a team item — its id starts with W-'),
    );
    expect(
      checkItems(
        { hotspots: [], items: [{ ...EXTERNAL, id: 'R-1' }] },
        'chat',
        true,
        new Set(),
        new Set(),
        false,
        projectFolder,
      ),
    ).toContainEqual(expect.stringContaining('its id starts with X-'));
  });

  it('caps external items at the per-target limit', () => {
    const items = Array.from(
      { length: MAX_RECOMMENDATIONS_PER_TARGET + 1 },
      (_, index) => ({
        ...EXTERNAL,
        id: `X-${index + 1}`,
      }),
    );

    expect(
      checkItems(
        { hotspots: [], items },
        'chat',
        true,
        new Set(),
        new Set(),
        false,
        projectFolder,
      ),
    ).toContainEqual(
      expect.stringContaining(
        `${MAX_RECOMMENDATIONS_PER_TARGET + 1} external items — at most ${MAX_RECOMMENDATIONS_PER_TARGET} per target`,
      ),
    );
  });
});

describe('AnalysisReportsService — project items', () => {
  it('refuses a P- item for a project outside the analysed runs', async () => {
    const written: unknown[] = [];
    const service = new AnalysisReportsService(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        getById: (id: string) =>
          Promise.resolve({ id, teamId: null, projectId: 'p-billing' } as Run),
      } as unknown as RunDao,
      {
        existingSeqs: (_runId: string, seqs: number[]) =>
          Promise.resolve(new Set(seqs)),
      } as unknown as ItemDao,
      {
        read: () =>
          Promise.resolve({
            fold: { lanes: [] },
            timeline: folded('source').timeline,
          }),
      } as unknown as ThreadTimelineService,
      { enabled: true } as MemoryService,
      READER_WITHOUT_FAILURES,
      {
        projectOfRun: (run: Pick<Run, 'projectId'>) =>
          Promise.resolve(run.projectId ? { id: run.projectId } : null),
      } as unknown as ProjectScopeService,
    );
    const analysis = service.sinkFor(
      {
        analysisRunId: 'analysis',
        sourceRunId: 'source',
        snapshotSeq: 9,
        sourceWorking: false,
      },
      (kind, payload) => {
        written.push({ kind, payload });
        return Promise.resolve({ seq: 20 } as ItemWire);
      },
    );

    expect(
      await reportOf(analysis)(
        {
          whole: {
            hotspots: [],
            items: [
              {
                ...PROSE,
                id: 'P-1',
                target: 'project',
                kind: 'update',
                location: 'p-shop',
                impact: {
                  ...ITEM.impact,
                  costSavedUsd: null,
                  outcome: 'fewer retries',
                },
              },
            ],
          },
        },
        null,
        null,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('(p-billing)'),
    });
    expect(written).toEqual([]);
  });
});

function folded(runId: string): FoldedRun {
  return {
    runId,
    turns: [
      {
        memberId: 'reviewer',
        startedAt: new Date(1_000).toISOString(),
        model: 'opus',
        member: null,
        outcome: 'completed',
        durationMs: 1_000,
        workedMs: 1_000,
        toolCalls: 1,
        inputTokens: null,
        outputTokens: null,
        costUsd: 2,
        contextTokens: null,
        timingSource: 'cli',
      },
    ],
    lanes: [
      {
        memberId: 'reviewer',
        agentKind: 'claude',
        turns: 1,
        workedMs: 1_800_000,
        toolCalls: 1,
        costUsd: 2,
      },
    ],
    calls: [],
    wallWorkedMs: new Map(),
    callWorkedMs: new Map(),
    costUsd: 2,
    version: 'v-b',
    nodeModels: new Map(),
    pooledNodes: new Set(),
    timeline: {
      wallMs: 2_400_000,
      activeMs: 2_000_000,
      waitingOnUserMs: 0,
      criticalPathMs: 1_800_000,
      criticalPath: [],
      nodes: [],
      tools: [],
    },
  };
}

const REVIEWER: MemberAssessment = {
  member: 'reviewer',
  usefulness: 4,
  quality: 2,
  verdict: 'tune',
  summary: 'Its reviews are used, but it re-reads the whole diff every round',
  evidence: [{ runId: 'r1', seq: 7, quote: 'reading the diff again' }],
  items: ['W-1'],
};

const REVIEWER_IN_R2: MemberAssessment = {
  ...REVIEWER,
  evidence: [{ runId: 'r2', seq: 3, quote: 'reading the diff again' }],
};

const POPULATION: RecommendationsTeamPopulation = {
  runs: 9,
  perRun: {
    costUsd: 1.25,
    pricedRuns: 9,
    workedMs: 600_000,
    timedRuns: 9,
    turns: 3,
  },
};

const TEAM_COPY = teamSnapshotOf(
  teamOf([member('reviewer'), member('tail-only')]),
);

interface TeamReaderOptions {
  /** What each fake run keeps as its team copy: the one the team had, or something that cannot be read. */
  teamCopy?: string | null;
  /** Held until the fold may answer, so a read that starts beside it can be seen to. */
  foldTakes?: Promise<unknown>;
  /** The card's time is gone: no read beside the fold starts or answers. */
  outOfTime?: boolean;
  /** Keeps only these of the analysed runs, `r2`, `r1` and `gone`. */
  onlyRuns?: readonly string[];
  /** The instants the card's reads were told the call began at, and what ran in which order. */
  startedAt?: number[];
  events?: string[];
}

function teamReporter(
  existing?: (runId: string, seqs: number[], upTo: number) => number[],
  opened?: Map<string, AnalysedRun>,
  cardPullRequests: () => Promise<Map<string, CardPullRequest[]>> = () =>
    Promise.resolve(new Map<string, CardPullRequest[]>()),
  late: readonly string[] = [],
  options: TeamReaderOptions = {},
) {
  const written: { kind: string; payload: object }[] = [];
  const asked: { runId: string; seqs: number[] }[] = [];
  const runs = [
    { runId: 'r2', snapshotSeq: 30, working: false },
    { runId: 'r1', snapshotSeq: 20, working: false },
    { runId: 'gone', snapshotSeq: 10, working: false },
  ].filter(
    ({ runId }) =>
      options.onlyRuns === undefined || options.onlyRuns.includes(runId),
  );
  const service = new AnalysisReportsService(
    { fork: () => ({}) } as unknown as EntityManager,
    {} as RunDao,
    {
      existingSeqs: (runId: string, seqs: number[], upTo: number) => {
        asked.push({ runId, seqs });
        return Promise.resolve(new Set(existing?.(runId, seqs, upTo) ?? seqs));
      },
    } as unknown as ItemDao,
    {} as ThreadTimelineService,
    { enabled: true } as MemoryService,
    {
      cardRows: (analysed: typeof runs, startedAt: number) => {
        options.startedAt?.push(startedAt);
        return Promise.resolve(
          analysed.map((entry) => ({ analysed: entry, run: null })),
        );
      },
      cardFolds: async (
        analysed: typeof runs,
        _rows: unknown,
        startedAt: number,
      ) => {
        options.startedAt?.push(startedAt);
        await options.foldTakes;
        options.events?.push('fold');
        return analysed.map((entry): RunFold => {
          const run =
            entry.runId === 'gone'
              ? null
              : ({
                  title: `Run ${entry.runId}`,
                  createdAt: new Date(entry.snapshotSeq * 1_000),
                  teamSnapshot:
                    options.teamCopy === undefined
                      ? TEAM_COPY
                      : options.teamCopy,
                } as Run);
          return late.includes(entry.runId)
            ? { analysed: entry, run, folded: null, late: true }
            : {
                analysed: entry,
                run,
                folded: entry.runId === 'gone' ? null : folded(entry.runId),
              };
        });
      },
      withinCardTime: <T>(work: () => Promise<T>, startedAt: number) => {
        options.startedAt?.push(startedAt);
        return options.outOfTime === true ? Promise.resolve(null) : work();
      },
      cardPullRequests,
    } as unknown as ThreadReaderService,
    {} as ProjectScopeService,
  );
  const open = () =>
    service.sinkFor(
      {
        analysisRunId: 'analysis',
        sourceRunId: 'r2',
        snapshotSeq: 30,
        sourceWorking: false,
        team: { slug: 'dev-team', runs, ...(opened ? { opened } : {}) },
      },
      (kind, payload) => {
        written.push({ kind, payload });
        return Promise.resolve({ seq: 40 } as ItemWire);
      },
    );
  return {
    written,
    report: reportOf(open()),
    open: () => reportOf(open()),
    asked,
  };
}

const index = () =>
  Promise.resolve({ current: 'v-b', numbers: new Map([['v-b', 3]]) });

describe('AnalysisReportsService — a team card', () => {
  it("files the runs' figures the daemon measured beside the agent's hotspots, every run it read but a deleted one", async () => {
    const { report, written } = teamReporter();
    const filed: RecommendationsReport = {
      hotspots: [
        {
          title: 'The reviewer holds every run',
          node: 'reviewer',
          why: 'It re-reads the whole diff each round',
          items: ['W-1'],
        },
      ],
      items: [ITEM],
      members: [REVIEWER],
    };

    expect(await report({ whole: filed }, index, null)).toEqual({
      status: 'recorded',
      seq: 40,
      count: 1,
      members: 1,
    });
    const payload = written[0]?.payload as RecommendationsPayload;
    expect(payload).toMatchObject({
      hotspots: filed.hotspots,
      members: [REVIEWER],
      timing: null,
      teamStats: {
        runs: 2,
        perRun: { wallMs: 2_400_000, costUsd: 2, pricedRuns: 2 },
        totals: { costUsd: 4, turns: 2 },
        agents: [
          {
            node: 'reviewer',
            runs: 2,
            workedMs: 3_600_000,
            workedPerRunMs: 1_800_000,
            costPerRunUsd: 2,
          },
        ],
      },
    });
    expect(
      payload.teamStats?.runList.map((run) => [
        run.runId,
        run.title,
        run.version,
        run.current,
      ]),
    ).toEqual([
      ['r2', 'Run r2', 3, true],
      ['r1', 'Run r1', 3, true],
    ]);
  });

  it("files each team version's pull requests after done, measured from the runs' own pull requests", async () => {
    const lifecycle: PullRequestLifecycle = {
      state: 'merged',
      isDraft: false,
      headSha: 'head',
      headRef: 'feature/x',
      createdAt: '2026-11-20T08:00:00Z',
      readyAt: '2026-11-20T09:00:00Z',
      readyEvents: ['2026-11-20T09:00:00Z'],
      draftedAt: [],
      mergedAt: null,
      closedAt: null,
      mergeable: 'MERGEABLE',
      pushes: [{ sha: 'b', at: '2026-11-20T10:00:00Z', force: true }],
      reviewThreads: [
        {
          openedAt: '2026-11-20T09:30:00Z',
          author: 'coderabbitai',
          bot: true,
          resolved: false,
          outdated: false,
        },
      ],
      changesRequested: [],
      failedChecks: [],
      skippedWhileDraft: [],
      truncated: [],
      actionsRunsRead: true,
      unread: [],
    };
    const { report, written } = teamReporter(undefined, undefined, () =>
      Promise.resolve(
        new Map([
          [
            'r2',
            [
              {
                key: 'o/r#7',
                marks: [
                  {
                    seq: 5,
                    at: '2026-11-20T08:30:00Z',
                    source: 'record_outcome' as const,
                    memberId: 'reviewer',
                  },
                ],
                read: { lifecycle },
              },
            ],
          ],
        ]),
      ),
    );

    await report(
      { whole: { hotspots: [], items: [ITEM], members: [REVIEWER] } },
      index,
      null,
    );

    expect(
      (written[0]?.payload as RecommendationsPayload).teamStats
        ?.pullRequestsAfterDone,
    ).toEqual([
      {
        version: 3,
        current: true,
        pullRequests: 1,
        measured: 1,
        perPullRequest: {
          botThreads: 1,
          humanThreads: 0,
          pushes: 1,
          failedChecks: 0,
        },
      },
    ]);
  });

  it('files the card without pull-request figures when they cannot be read', async () => {
    const { report, written } = teamReporter(undefined, undefined, () =>
      Promise.reject(new Error('SQLITE_BUSY')),
    );

    expect(
      await report(
        { whole: { hotspots: [], items: [ITEM], members: [REVIEWER] } },
        index,
        null,
      ),
    ).toMatchObject({ status: 'recorded' });
    const stats = (written[0]?.payload as RecommendationsPayload).teamStats;
    expect(stats?.runs).toBe(2);
    expect(stats).not.toHaveProperty('pullRequestsAfterDone');
  });

  it('says how many of the analysed runs it had no time to fold, and draws its figures from the rest', async () => {
    const { report, written } = teamReporter(undefined, undefined, undefined, [
      'r1',
    ]);

    await report(
      { whole: { hotspots: [], items: [ITEM], members: [REVIEWER] } },
      index,
      null,
    );

    const payload = written[0]?.payload as RecommendationsPayload;
    expect(payload.teamStats?.runs).toBe(1);
    expect(payload.notFolded).toBe(1);
    expect(payload.teamStats?.runList.map((run) => run.runId)).toEqual(['r2']);
  });

  it('counts no run as not folded when every run folded, and not the run that is gone', async () => {
    const { report, written } = teamReporter();

    await report(
      { whole: { hotspots: [], items: [ITEM], members: [REVIEWER] } },
      index,
      null,
    );

    const payload = written[0]?.payload as RecommendationsPayload;
    expect(payload.teamStats?.runs).toBe(2);
    expect(payload).not.toHaveProperty('notFolded');
  });

  describe('when some runs were not read in time', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const TAIL_ONLY: MemberAssessment = {
      ...REVIEWER,
      member: 'tail-only',
    };
    const card = (members: MemberAssessment[], node?: string) => ({
      whole: {
        hotspots:
          node === undefined
            ? []
            : [
                {
                  title: 'It holds a run',
                  node,
                  why: 'It is slow',
                  items: ['W-1'],
                },
              ],
        items: [ITEM],
        members,
      },
    });

    it('accepts a rating and a hotspot for a member that worked only in a run it had no time to read, and tells the agent it did', async () => {
      const { report, written } = teamReporter(
        undefined,
        undefined,
        undefined,
        ['r1'],
      );

      expect(
        await report(card([REVIEWER, TAIL_ONLY], 'tail-only'), index, null),
      ).toMatchObject({
        status: 'recorded',
        members: 2,
        notes: [
          expect.stringMatching(
            /1 of 2 analysed runs was not read.*tail-only was accepted without being checked against the unread run, which/,
          ),
        ],
      });
      expect(written).toHaveLength(1);
    });

    it('says no member went unchecked when every member the card names was in the runs it read', async () => {
      const { report } = teamReporter(undefined, undefined, undefined, ['r1']);

      expect(
        await report(card([REVIEWER], 'reviewer'), index, null),
      ).toMatchObject({
        status: 'recorded',
        notes: [
          "1 of 2 analysed runs was not read in time, so the card's figures cover only the rest",
        ],
      });
      const filed = await report(card([REVIEWER]), index, null);
      expect(filed).toMatchObject({ status: 'recorded' });
      expect(
        (filed as Extract<AnalysisFiled, { status: 'recorded' }>).notes?.join(
          ' ',
        ),
      ).not.toContain('without being checked');
    });

    it('names a read beside the fold that the time ran out before, and says nothing of one that failed or was never offered', async () => {
      const cut = teamReporter(undefined, undefined, undefined, [], {
        outOfTime: true,
      });
      expect(
        await cut.report(card([REVIEWER]), index, () =>
          Promise.resolve(POPULATION),
        ),
      ).toMatchObject({
        status: 'recorded',
        notes: [
          "Not read in time, so left off the card: the team's version numbers and the count of every run the team has",
        ],
      });
      expect(
        await cut.report(card([REVIEWER]), null, () =>
          Promise.resolve(POPULATION),
        ),
      ).toMatchObject({
        notes: [
          'Not read in time, so left off the card: the count of every run the team has',
        ],
      });
      expect(cut.written).toHaveLength(2);

      const failing = teamReporter();
      const filed = await failing.report(
        card([REVIEWER]),
        () => Promise.reject(new Error('library unreadable')),
        () => Promise.reject(new Error('stats unreadable')),
      );
      expect(filed).toMatchObject({ status: 'recorded' });
      expect(filed).not.toHaveProperty('notes');
      expect(
        await failing.report(card([REVIEWER]), null, null),
      ).not.toHaveProperty('notes');
    });

    it('still refuses a member that no unread run’s team had, and a hotspot naming one', async () => {
      const { report, written } = teamReporter(
        undefined,
        undefined,
        undefined,
        ['r1'],
      );
      const phantom = { ...REVIEWER, member: 'phantom' };

      expect(
        await report(card([REVIEWER, phantom], 'phantom'), index, null),
      ).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining('member phantom took no turn'),
      });
      expect(
        await report(card([REVIEWER], 'phantom'), index, null),
      ).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining(
          'hotspot "It holds a run" names member phantom',
        ),
      });
      expect(written).toEqual([]);
    });

    it('accepts any member when the team copy of an unread run cannot be read', async () => {
      const { report } = teamReporter(undefined, undefined, undefined, ['r1'], {
        teamCopy: 'not a team',
      });

      expect(
        await report(
          card([REVIEWER, { ...REVIEWER, member: 'phantom' }]),
          index,
          null,
        ),
      ).toMatchObject({ status: 'recorded' });
    });

    it('files a card whose every run went unread without figures, saying how many, and takes a rating and none alike', async () => {
      const { report, written } = teamReporter(
        undefined,
        undefined,
        undefined,
        ['r1', 'r2'],
      );

      expect(await report(card([REVIEWER]), index, null)).toMatchObject({
        status: 'recorded',
        notes: [
          expect.stringMatching(
            /^None of the 2 analysed runs were read in time, so the card has no figures, and reviewer was accepted without being checked against the unread runs, which/,
          ),
        ],
      });
      expect(await report(card([]), index, null)).toMatchObject({
        status: 'recorded',
        notes: [
          'None of the 2 analysed runs were read in time, so the card has no figures',
        ],
      });
      for (const { payload } of written) {
        expect(payload).toMatchObject({ teamStats: null, notFolded: 2 });
      }
    });

    it('says the one run it had was not read, and that the unread run is the one a member went unchecked against', async () => {
      const { report } = teamReporter(undefined, undefined, undefined, ['r1'], {
        onlyRuns: ['r1'],
      });

      expect(await report(card([]), index, null)).toMatchObject({
        status: 'recorded',
        notes: [
          'The analysed run was not read in time, so the card has no figures',
        ],
      });
      expect(await report(card([REVIEWER]), index, null)).toMatchObject({
        status: 'recorded',
        notes: [
          'The analysed run was not read in time, so the card has no figures, and reviewer was accepted without being checked against the unread run, which the runs it read do not show',
        ],
      });
    });

    it('holds a member to the runs it read when it read them all', async () => {
      const { report, written } = teamReporter();

      expect(
        await report(card([REVIEWER, TAIL_ONLY]), index, null),
      ).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining('member tail-only took no turn'),
      });
      expect(written).toEqual([]);
    });

    it('reads the version index and the population while the runs fold, not after them', async () => {
      const events: string[] = [];
      const foldTakes = new Promise<void>((resolve) => {
        setTimeout(resolve, 30);
      });
      const { report } = teamReporter(undefined, undefined, undefined, [], {
        foldTakes,
        events,
      });

      await report(
        card([REVIEWER]),
        () => {
          events.push('index');
          return index();
        },
        () => {
          events.push('population');
          return Promise.resolve(POPULATION);
        },
      );

      expect(events).toEqual(['index', 'population', 'fold']);
    });

    it('gives every read the instant the call began at, not the instant its own checks ended', async () => {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const startedAt: number[] = [];
      const { report } = teamReporter(
        (_runId, seqs) => {
          clock.mockReturnValue(1_020_000);
          return seqs;
        },
        undefined,
        undefined,
        [],
        { startedAt },
      );

      await report(card([REVIEWER]), index, () => Promise.resolve(POPULATION));

      expect(startedAt).toEqual([1_000_000, 1_000_000, 1_000_000, 1_000_000]);
    });
  });

  it('files the runs by hash alone when the version index cannot be read', async () => {
    const { report, written } = teamReporter();

    await report(
      { whole: { hotspots: [], items: [ITEM], members: [REVIEWER] } },
      () => Promise.reject(new Error('ledger locked')),
      null,
    );

    expect(
      (written[0]?.payload as RecommendationsPayload).teamStats?.runList.map(
        (run) => run.version,
      ),
    ).toEqual([null, null]);
  });

  it('takes the whole population from the reader, and files none when the reader fails', async () => {
    const { report, written } = teamReporter();
    const card = { hotspots: [], items: [ITEM], members: [REVIEWER] };

    await report({ whole: card }, index, () => Promise.resolve(POPULATION));
    await report({ whole: card }, index, () =>
      Promise.reject(new Error('ledger locked')),
    );

    expect(
      (written[0]?.payload as RecommendationsPayload).teamStats?.population,
    ).toEqual(POPULATION);
    expect(
      (written[1]?.payload as RecommendationsPayload).teamStats?.population,
    ).toBeNull();
  });

  it('refuses a hotspot naming an item the card lacks, or a member that took no turn', async () => {
    const { report, written } = teamReporter();

    expect(
      await report(
        {
          whole: {
            hotspots: [{ title: 'Loops', why: 'x', items: ['W-9'] }],
            items: [ITEM],
            members: [REVIEWER],
          },
        },
        index,
        null,
      ),
    ).toEqual({
      status: 'refused',
      reason: `hotspot "Loops" names W-9, which is not on the card. ${KEPT_FOR_PATCH}`,
    });
    expect(
      await report(
        {
          whole: {
            hotspots: [{ title: 'Idle QA', node: 'qa', why: 'x', items: [] }],
            items: [ITEM],
            members: [REVIEWER],
          },
        },
        index,
        null,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('member qa, which took no turn'),
    });
    expect(written).toEqual([]);
  });

  describe('a run read outside the sample', () => {
    const outside = (seq: number) => ({
      ...ITEM,
      evidence: [{ runId: 'r-out', seq, quote: 'waiting' }],
    });
    const atOrBelow = (_runId: string, seqs: number[], upTo: number) =>
      seqs.filter((seq) => seq <= upTo);
    const pinned = () =>
      new Map([['r-out', { runId: 'r-out', snapshotSeq: 5, working: false }]]);

    it('takes a citation at or below the snapshot its read pinned', async () => {
      const { report, written } = teamReporter(atOrBelow, pinned());

      const filed = await report(
        { whole: { hotspots: [], items: [outside(5)], members: [REVIEWER] } },
        index,
        null,
      );

      expect(filed.status).toBe('recorded');
      expect(written).toHaveLength(1);
    });

    it('refuses a seq past that snapshot, though the run may have moved on', async () => {
      const { report, written } = teamReporter(atOrBelow, pinned());

      const filed = await report(
        { whole: { hotspots: [], items: [outside(6)], members: [REVIEWER] } },
        index,
        null,
      );

      expect(filed.status).toBe('refused');
      expect(filed.status === 'refused' ? filed.reason : '').toContain(
        'evidence seq 6 does not exist in the analysed run r-out (snapshot ends at 5)',
      );
      expect(written).toEqual([]);
    });

    it('refuses a run this turn never read, asking no row of it, since a citation pins nothing', async () => {
      const { report, written, asked } = teamReporter(atOrBelow);

      const filed = await report(
        { whole: { hotspots: [], items: [outside(1)], members: [REVIEWER] } },
        index,
        null,
      );

      expect(filed.status).toBe('refused');
      expect(filed.status === 'refused' ? filed.reason : '').toContain(
        'evidence runId r-out has not been read in this turn',
      );
      expect(asked.map((entry) => entry.runId)).not.toContain('r-out');
      expect(written).toEqual([]);
    });
  });

  it('names every problem of a card at once, one refusal for all of them', async () => {
    const { report, written } = teamReporter((runId, seqs) =>
      runId === 'r1' ? seqs.filter((seq) => seq !== 7) : seqs,
    );
    const card = {
      hotspots: [{ title: 'Loops', why: 'x', items: ['W-9'] }],
      items: [
        ITEM,
        {
          ...ITEM,
          evidence: [
            { runId: 'r1', seq: 7, quote: 'waiting' },
            { runId: 'nope', seq: 2, quote: 'waiting' },
          ],
        },
      ],
      members: [{ ...REVIEWER, items: ['W-1', 'W-9'] }],
    };

    const filed = await report({ whole: card }, index, null);

    expect(filed.status).toBe('refused');
    const reason = filed.status === 'refused' ? filed.reason : '';
    expect(reason).toContain('5 problems: ');
    expect(reason).toContain('duplicate id W-1');
    expect(reason).toContain('evidence runId nope has not been read');
    expect(reason).toContain(
      'evidence seq 7 does not exist in the analysed run r1',
    );
    expect(reason).toContain(
      'hotspot "Loops" names W-9, which is not on the card',
    );
    expect(reason).toContain(
      'member reviewer names W-9, which is not on the card',
    );
    expect(reason.endsWith(KEPT_FOR_PATCH)).toBe(true);
    expect(written).toEqual([]);
  });

  it('names every issue of a card that fails the schema', async () => {
    const { report, written } = teamReporter();

    const filed = await report(
      {
        whole: {
          hotspots: [],
          items: [{ ...ITEM, target: 'bogus', territory: 'bogus' }],
          members: [REVIEWER],
        },
      },
      index,
      null,
    );

    expect(filed.status).toBe('refused');
    const reason = filed.status === 'refused' ? filed.reason : '';
    expect(reason).toContain('items.0.target');
    expect(reason).toContain('items.0.territory');
    expect(written).toEqual([]);
  });
});

describe('AnalysisReportsService — member assessments', () => {
  it('refuses a team card that assesses no member', async () => {
    const { report, written } = teamReporter();

    expect(
      await report({ whole: { hotspots: [], items: [ITEM] } }, index, null),
    ).toEqual({
      status: 'refused',
      reason: `assess the members: one entry in members for each member of the team that took a turn in the analysed runs. ${KEPT_FOR_PATCH}`,
    });
    expect(written).toEqual([]);
  });

  it("checks a member's evidence against the run it names", async () => {
    const { report, written, asked } = teamReporter((runId, seqs) =>
      runId === 'r1' ? seqs.filter((seq) => seq !== 7) : seqs,
    );

    expect(
      await report(
        { whole: { hotspots: [], items: [ITEM], members: [REVIEWER] } },
        index,
        null,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('evidence seq 7 does not exist'),
    });
    expect(asked).toContainEqual({ runId: 'r1', seqs: [7] });
    expect(written).toEqual([]);
  });

  it('refuses a member that took no turn in the analysed runs', async () => {
    const { report, written } = teamReporter();

    expect(
      await report(
        {
          whole: {
            hotspots: [],
            items: [ITEM],
            members: [REVIEWER, { ...REVIEWER, member: 'qa' }],
          },
        },
        index,
        null,
      ),
    ).toEqual({
      status: 'refused',
      reason: `member qa took no turn in the analysed runs — assess only members the reads name (reviewer). ${KEPT_FOR_PATCH}`,
    });
    expect(written).toEqual([]);
  });

  it("assesses a thread analysis of a team run by the run's own lanes, and files no team stats for a thread", async () => {
    const written: RecommendationsPayload[] = [];
    const service = new AnalysisReportsService(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        getById: () => Promise.resolve({ id: 'source', teamId: 'dev-team' }),
      } as unknown as RunDao,
      {
        existingSeqs: (_runId: string, seqs: number[]) =>
          Promise.resolve(new Set(seqs)),
      } as unknown as ItemDao,
      {
        read: () =>
          Promise.resolve({
            fold: { lanes: [{ memberId: 'reviewer' }, { memberId: 'coder' }] },
            timeline: { ...folded('source').timeline, sinks: [] },
          }),
      } as unknown as ThreadTimelineService,
      { enabled: true } as MemoryService,
      READER_WITHOUT_FAILURES,
      {} as ProjectScopeService,
    );
    const { report } = service.sinkFor(
      {
        analysisRunId: 'analysis',
        sourceRunId: 'source',
        snapshotSeq: 9,
        sourceWorking: false,
      },
      (_kind, payload) => {
        written.push(payload as RecommendationsPayload);
        return Promise.resolve({ seq: 12 } as ItemWire);
      },
    );
    const coder: MemberAssessment = {
      ...REVIEWER,
      member: 'coder',
      verdict: 'keep',
      items: [],
      evidence: [{ seq: 3, quote: 'tests pass' }],
    };

    expect(
      await report(
        {
          whole: {
            hotspots: [],
            items: [ITEM],
            members: [
              { ...REVIEWER, evidence: [{ seq: 4, quote: 'x' }] },
              coder,
            ],
          },
        },
        NO_CARD_READERS,
      ),
    ).toEqual({ status: 'recorded', seq: 12, count: 1, members: 2 });
    expect(
      await report(
        {
          whole: {
            hotspots: [],
            items: [ITEM],
            members: [{ ...coder, member: 'qa' }],
          },
        },
        NO_CARD_READERS,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('(reviewer, coder)'),
    });
    expect(written).toHaveLength(1);
    expect(written[0]?.members).toHaveLength(2);
    expect(written[0]?.teamStats).toBeNull();
  });
});

describe('AnalysisReportsService — a patched card', () => {
  const WHOLE_WITH_MISSING_HOTSPOT_ITEM = {
    hotspots: [{ title: 'Loops', why: 'x', items: ['W-9'] }],
    items: [ITEM],
    members: [REVIEWER_IN_R2],
  };

  it('records a refused card once a patch fixes what it named, and the row holds the patched card', async () => {
    const { report, written } = teamReporter();

    await report({ whole: WHOLE_WITH_MISSING_HOTSPOT_ITEM }, index, null);
    expect(
      await report(
        { patch: { hotspots: [{ title: 'Loops', items: ['W-1'] }] } },
        index,
        null,
      ),
    ).toEqual({ status: 'recorded', seq: 40, count: 1, members: 1 });

    const payload = written[0]?.payload as RecommendationsPayload;
    expect(payload.hotspots).toEqual([
      { title: 'Loops', why: 'x', items: ['W-1'] },
    ]);
  });

  it('leaves the kept card as it was when a patch is refused, so the next patch builds on the card before it', async () => {
    const { report } = teamReporter();

    await report({ whole: WHOLE_WITH_MISSING_HOTSPOT_ITEM }, index, null);
    expect(
      await report(
        {
          patch: {
            hotspots: [{ title: 'Loops', items: ['W-8'] }],
            remove: { items: ['W-1'] },
          },
        },
        index,
        null,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(PATCH_NOT_KEPT),
    });

    const second = await report({ patch: { summary: 'second' } }, index, null);

    expect(second).toEqual({
      status: 'refused',
      reason: `hotspot "Loops" names W-9, which is not on the card. ${PATCH_NOT_KEPT}`,
    });
  });

  it('notes a removal of an entry the card does not hold and still files the card', async () => {
    const { report } = teamReporter();

    await report({ whole: WHOLE_WITH_MISSING_HOTSPOT_ITEM }, index, null);

    expect(
      await report(
        {
          patch: {
            hotspots: [{ title: 'Loops', items: ['W-1'] }],
            remove: { hotspots: ['Gone'] },
          },
        },
        index,
        null,
      ),
    ).toEqual({
      status: 'recorded',
      seq: 40,
      count: 1,
      members: 1,
      notes: [
        'remove names hotspot Gone, which is not on the card — nothing to remove',
      ],
    });
  });

  it('replaces the kept card with a new whole card', async () => {
    const { report } = teamReporter();

    await report({ whole: WHOLE_WITH_MISSING_HOTSPOT_ITEM }, index, null);
    await report(
      {
        whole: {
          hotspots: [{ title: 'Other', why: 'x', items: ['W-7'] }],
          items: [ITEM],
          members: [REVIEWER_IN_R2],
        },
      },
      index,
      null,
    );

    const patched = await report({ patch: { summary: 'x' } }, index, null);

    expect(patched).toEqual({
      status: 'refused',
      reason: `hotspot "Other" names W-7, which is not on the card. ${PATCH_NOT_KEPT}`,
    });
  });

  it('refuses a patch once a card is recorded, and one from a later sink, since a kept card lasts only for its turn', async () => {
    const { report, open, written } = teamReporter();

    expect(
      await report(
        { whole: { hotspots: [], items: [ITEM], members: [REVIEWER_IN_R2] } },
        index,
        null,
      ),
    ).toMatchObject({ status: 'recorded' });
    expect(
      await report({ patch: { summary: 'x' } }, index, null),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('NO_KEPT_CARD'),
    });

    await report({ whole: WHOLE_WITH_MISSING_HOTSPOT_ITEM }, index, null);
    const nextTurn = open();

    expect(
      await nextTurn({ patch: { summary: 'x' } }, index, null),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('NO_KEPT_CARD'),
    });
    expect(written).toHaveLength(1);
  });

  it('names the checks past the schema in the same refusal as a card over a count cap', async () => {
    const { report } = teamReporter();
    const hotspots = Array.from(
      { length: MAX_RECOMMENDATION_HOTSPOTS + 1 },
      (_, index) => ({ title: `Spot ${index}`, why: 'x', items: ['W-1'] }),
    );

    const filed = await report(
      {
        whole: {
          hotspots: [...hotspots, { title: 'Loops', why: 'x', items: ['W-9'] }],
          items: [ITEM],
          members: [REVIEWER_IN_R2],
        },
      },
      index,
      null,
    );

    expect(filed.status).toBe('refused');
    const reason = filed.status === 'refused' ? filed.reason : '';
    expect(reason).toContain('hotspots');
    expect(reason).toContain(
      'hotspot "Loops" names W-9, which is not on the card',
    );
  });

  it('keeps a whole card that fails the schema, and a patch fixes it into shape', async () => {
    const { report } = teamReporter();

    expect(
      await report(
        {
          whole: {
            hotspots: [],
            items: [{ ...ITEM, territory: 'bogus' }],
            members: [REVIEWER_IN_R2],
          },
        },
        index,
        null,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('items.0.territory'),
    });
    expect(
      await report(
        { patch: { items: [{ id: 'W-1', territory: 'process' }] } },
        index,
        null,
      ),
    ).toEqual({ status: 'recorded', seq: 40, count: 1, members: 1 });
  });

  it('runs every check on a patch, so one that introduces a bad evidence seq is refused', async () => {
    const { report, written } = teamReporter((runId, seqs) =>
      runId === 'r1' ? seqs.filter((seq) => seq !== 7) : seqs,
    );

    await report({ whole: WHOLE_WITH_MISSING_HOTSPOT_ITEM }, index, null);
    const filed = await report(
      {
        patch: {
          hotspots: [{ title: 'Loops', items: ['W-1'] }],
          items: [
            { id: 'W-1', evidence: [{ runId: 'r1', seq: 7, quote: 'x' }] },
          ],
        },
      },
      index,
      null,
    );

    expect(filed).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('evidence seq 7 does not exist'),
    });
    expect(written).toEqual([]);
  });

  it('never repeats an item’s change text or an evidence quote in a refusal', async () => {
    const { report } = teamReporter((runId, seqs) =>
      runId === 'r1' ? seqs.filter((seq) => seq !== 7) : seqs,
    );

    const filed = await report(
      {
        whole: {
          hotspots: [{ title: 'Loops', why: 'x', items: ['W-9'] }],
          items: [
            {
              ...ITEM,
              change: 'SECRET-CHANGE-TEXT',
              evidence: [{ runId: 'r1', seq: 7, quote: 'SECRET-QUOTE' }],
            },
          ],
          members: [REVIEWER_IN_R2],
        },
      },
      index,
      null,
    );

    expect(filed.status).toBe('refused');
    const reason = filed.status === 'refused' ? filed.reason : '';
    expect(reason).toContain('evidence seq 7 does not exist');
    expect(reason).not.toContain('SECRET-CHANGE-TEXT');
    expect(reason).not.toContain('SECRET-QUOTE');
  });
});

describe('AnalysisReportsService — a refusal names the limit of the field it is about', () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      runId: 'r2',
      seq: index + 1,
      quote: `row ${index + 1}`,
    }));
  const reasonOf = (filed: AnalysisFiled) =>
    filed.status === 'refused' ? filed.reason : '';
  const cardWith = (
    item: Partial<RecommendationItem>,
    member: Partial<MemberAssessment> = {},
  ) => ({
    hotspots: [],
    items: [{ ...ITEM, ...item }],
    members: [{ ...REVIEWER_IN_R2, ...member }],
  });

  it("gives an item's evidence its path, how many entries it holds and this item's own limit", async () => {
    const { report, written } = teamReporter();

    const filed = await report(
      { whole: cardWith({ evidence: rows(7) }) },
      index,
      null,
    );

    expect(reasonOf(filed)).toContain(
      'items.0.evidence: 7 entries, 1 over the 6 limit',
    );
    expect(written).toEqual([]);
  });

  it("gives a member's evidence a member's limit, not an item's", async () => {
    const { report } = teamReporter();

    const over = await report(
      { whole: cardWith({}, { evidence: rows(5) }) },
      index,
      null,
    );
    const none = await report(
      { whole: cardWith({}, { evidence: [] }) },
      index,
      null,
    );

    expect(reasonOf(over)).toContain(
      'members.0.evidence: 5 entries, 1 over the 4 limit',
    );
    expect(reasonOf(over)).not.toContain('the 6 limit');
    expect(reasonOf(none)).toContain(
      'members.0.evidence: 0 entries, at least 1 required',
    );
  });

  it.each([0.8, 80, 0, 6])(
    'answers a confidence of %s with the scale it takes, not a percentage',
    async (confidence) => {
      const { report, written } = teamReporter();

      const filed = await report(
        {
          whole: cardWith({ impact: { ...ITEM.impact, confidence } }),
        },
        index,
        null,
      );

      expect(reasonOf(filed)).toContain('items.0.impact.confidence: ');
      expect(reasonOf(filed)).toContain('integer 1..5, not a percentage');
      expect(written).toEqual([]);
    },
  );

  it('answers a confidence sent as a string such as "80%" with the same scale, and records nothing', async () => {
    const { report, written } = teamReporter();

    const filed = await report(
      {
        whole: cardWith({
          impact: { ...ITEM.impact, confidence: '80%' as unknown as number },
        }),
      },
      index,
      null,
    );

    expect(reasonOf(filed)).toContain('items.0.impact.confidence: ');
    expect(reasonOf(filed)).toContain('integer 1..5, not a percentage');
    expect(reasonOf(filed)).not.toContain('expected number');
    expect(written).toEqual([]);
  });

  it('still says a confidence left out is missing, not that it is out of range', async () => {
    const { report } = teamReporter();
    const { confidence: _left, ...withoutConfidence } = ITEM.impact;

    const filed = await report(
      { whole: cardWith({ impact: withoutConfidence as typeof ITEM.impact }) },
      index,
      null,
    );

    expect(reasonOf(filed)).toContain(
      'items.0.impact.confidence: Invalid input: expected number, received undefined',
    );
    expect(reasonOf(filed)).not.toContain('not a percentage');
  });

  it.each([1, 5])('takes a confidence of %s', async (confidence) => {
    const { report } = teamReporter();

    const filed = await report(
      { whole: cardWith({ impact: { ...ITEM.impact, confidence } }) },
      index,
      null,
    );

    expect(filed.status).toBe('recorded');
  });

  it('rounds nothing and cuts no evidence: the kept card is the one sent, and a patch builds on it', async () => {
    const { report, written } = teamReporter();
    const sent = cardWith({
      evidence: rows(7),
      impact: { ...ITEM.impact, confidence: 0.8 },
    });

    const refused = await report({ whole: sent }, index, null);
    const halfFixed = await report(
      {
        patch: {
          items: [{ id: 'W-1', impact: { ...ITEM.impact, confidence: 4 } }],
        },
      },
      index,
      null,
    );

    expect(reasonOf(refused)).toContain('items.0.evidence: 7 entries');
    expect(reasonOf(refused)).toContain('items.0.impact.confidence');
    expect(reasonOf(halfFixed)).toContain(
      'items.0.evidence: 7 entries, 1 over the 6 limit',
    );
    expect(reasonOf(halfFixed)).not.toContain('confidence');
    expect(written).toEqual([]);

    const filed = await report(
      {
        patch: {
          items: [
            {
              id: 'W-1',
              evidence: rows(6),
              impact: { ...ITEM.impact, confidence: 4 },
            },
          ],
        },
      },
      index,
      null,
    );

    expect(filed.status).toBe('recorded');
    const payload = written[0]?.payload as RecommendationsPayload;
    expect(payload.items[0]?.evidence).toEqual(rows(6));
    expect(payload.items[0]?.impact.confidence).toBe(4);
  });
});

describe('checkMembers', () => {
  const took = new Set(['reviewer', 'coder']);
  const repoItem: RecommendationItem = {
    ...ITEM,
    id: 'R-1',
    target: 'repo',
    kind: 'check',
    location: 'package.json:1',
  };

  it('takes a chat with no members, and refuses one that assesses any', () => {
    expect(checkMembers({ hotspots: [], items: [] }, 'chat', took)).toEqual([]);
    expect(
      checkMembers(
        { hotspots: [], items: [ITEM], members: [REVIEWER] },
        'chat',
        took,
      ),
    ).toContainEqual(expect.stringContaining('plain chat'));
  });

  it('refuses a member assessed twice', () => {
    expect(
      checkMembers(
        { hotspots: [], items: [ITEM], members: [REVIEWER, REVIEWER] },
        'team',
        took,
      ),
    ).toEqual(['member reviewer is assessed twice — one entry per member']);
  });

  it('refuses a verdict carried out by an item the card lacks, or by an item that is no team, overlay or project item', () => {
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [{ ...REVIEWER, items: ['W-2'] }],
        },
        'team',
        took,
      ),
    ).toEqual(['member reviewer names W-2, which is not on the card']);
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM, repoItem],
          members: [{ ...REVIEWER, items: ['R-1'] }],
        },
        'team',
        took,
      ),
    ).toContainEqual(
      expect.stringContaining(
        "member reviewer names R-1 — only team, overlay and project items (W-…, O-…, P-…) carry out a member's verdict",
      ),
    );
  });

  it('accepts a verdict carried out by an overlay item or a project item, and refuses the other prefixes', () => {
    const overlayItem: RecommendationItem = {
      ...ITEM,
      id: 'O-1',
      target: 'overlay',
    };
    const projectItem: RecommendationItem = {
      ...ITEM,
      id: 'P-1',
      target: 'project',
    };

    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM, overlayItem, projectItem],
          members: [{ ...REVIEWER, items: ['O-1', 'P-1'] }],
        },
        'team',
        took,
      ),
    ).toEqual([]);
    for (const id of ['R-1', 'U-1', 'M-1', 'K-1', 'X-1']) {
      const target = id.startsWith('R')
        ? 'repo'
        : id.startsWith('U')
          ? 'user'
          : id.startsWith('M')
            ? 'memory'
            : id.startsWith('K')
              ? 'knowledge'
              : 'external';
      expect(
        checkMembers(
          {
            hotspots: [],
            items: [ITEM, { ...ITEM, id, target }],
            members: [{ ...REVIEWER, items: [id] }],
          },
          'team',
          took,
        ),
      ).toContainEqual(
        expect.stringContaining(
          `names ${id} — only team, overlay and project items`,
        ),
      );
    }
  });

  it('returns every member’s problem, not only the first', () => {
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [
            { ...REVIEWER, member: 'qa' },
            { ...REVIEWER, member: 'coder', items: [] },
          ],
        },
        'team',
        took,
      ),
    ).toEqual([
      expect.stringContaining('member qa took no turn in the analysed runs'),
      expect.stringContaining("member coder's verdict tune names no item"),
    ]);
  });

  it('takes a member the runs gave too little to judge, but refuses a change resting on no mark', () => {
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [
            {
              ...REVIEWER,
              usefulness: null,
              quality: null,
              verdict: 'keep',
              items: [],
            },
          ],
        },
        'team',
        took,
      ),
    ).toEqual([]);
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [{ ...REVIEWER, usefulness: null, quality: null }],
        },
        'team',
        took,
      ),
    ).toEqual([
      "member reviewer's verdict tune rests on no mark — judge its usefulness or quality, or keep it while the runs give too little to judge",
    ]);
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [{ ...REVIEWER, usefulness: null }],
        },
        'team',
        took,
      ),
    ).toEqual([]);
  });

  it('refuses a change with no item to carry it out, and a keep that names one', () => {
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [{ ...REVIEWER, verdict: 'remove', items: [] }],
        },
        'team',
        took,
      ),
    ).toContainEqual(expect.stringContaining('verdict remove names no item'));
    expect(
      checkMembers(
        {
          hotspots: [],
          items: [ITEM],
          members: [{ ...REVIEWER, verdict: 'keep' }],
        },
        'team',
        took,
      ),
    ).toContainEqual(expect.stringContaining('is kept, so it names no items'));
    expect(
      checkMembers(
        { hotspots: [], items: [ITEM], members: [REVIEWER] },
        'team',
        took,
      ),
    ).toEqual([]);
  });
});

const GENIRO_ITEM: RecommendationItem = {
  ...PROSE,
  id: 'G-1',
  target: 'geniro',
  kind: 'ADD',
  location: 'apps/daemon/src/v1/tasks',
};

const SYSTEM_MEMBER: MemberAssessment = {
  ...REVIEWER,
  evidence: [{ seq: 4, quote: 'waiting' }],
  items: ['G-1'],
};

function systemSink(toolUsage: DigestToolUsage | null = null) {
  const written: { kind: string; payload: object }[] = [];
  const service = new AnalysisReportsService(
    { fork: () => ({}) } as unknown as EntityManager,
    {
      getById: () =>
        Promise.resolve({
          analysisDigest: JSON.stringify(
            toolUsage === null ? {} : { toolUsage },
          ),
        }),
    } as unknown as RunDao,
    {
      existingSeqs: (_runId: string, seqs: number[]) =>
        Promise.resolve(new Set(seqs)),
    } as unknown as ItemDao,
    {} as ThreadTimelineService,
    { enabled: true } as MemoryService,
    READER_WITHOUT_FAILURES,
    {} as ProjectScopeService,
  );
  const analysis = service.sinkFor(
    {
      analysisRunId: 'analysis',
      sourceRunId: 'thread-a',
      snapshotSeq: 9,
      sourceWorking: false,
      system: { runs: [{ runId: 'thread-a', snapshotSeq: 9, working: false }] },
    },
    (kind, payload) => {
      written.push({ kind, payload });
      return Promise.resolve({ seq: 40 } as ItemWire);
    },
  );
  return { written, report: reportOf(analysis) };
}

describe('AnalysisReportsService — a system card', () => {
  it('records a geniro card that cites only the threads its digest pins', async () => {
    const { report, written } = systemSink();

    expect(
      await report(
        { whole: { hotspots: [], items: [GENIRO_ITEM] } },
        null,
        null,
      ),
    ).toEqual({ status: 'recorded', seq: 40, count: 1 });
    expect(written[0]?.payload).toMatchObject({ sourceKind: 'system' });
  });

  it('refuses a team item on a system card as TARGET_NOT_FOR_SYSTEM', async () => {
    const { report, written } = systemSink();

    expect(
      await report({ whole: { hotspots: [], items: [ITEM] } }, null, null),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('TARGET_NOT_FOR_SYSTEM'),
    });
    expect(written).toEqual([]);
  });

  it('refuses evidence from a run outside the threads its digest pins', async () => {
    const { report, written } = systemSink();
    const cited: RecommendationItem = {
      ...GENIRO_ITEM,
      evidence: [{ runId: 'thread-b', seq: 4, quote: 'waiting' }],
    };

    expect(
      await report({ whole: { hotspots: [], items: [cited] } }, null, null),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(
        'evidence runId thread-b has not been read in this turn',
      ),
    });
    expect(written).toEqual([]);
  });

  it('refuses members on a system card, which judges geniro and no team', async () => {
    const { report, written } = systemSink();

    expect(
      await report(
        {
          whole: {
            hotspots: [],
            items: [GENIRO_ITEM],
            members: [SYSTEM_MEMBER],
          },
        },
        null,
        null,
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(
        'a system analysis judges geniro, not a team',
      ),
    });
    expect(written).toEqual([]);
  });
});

describe('checkItems — a system card', () => {
  it('refuses a team or a repo item on a system card, and takes a geniro one', () => {
    const repo: RecommendationItem = {
      ...PROSE,
      id: 'R-1',
      target: 'repo',
      kind: 'check',
      location: 'package.json:1',
    };

    expect(
      checkItems(
        { hotspots: [], items: [ITEM, repo] },
        'system',
        true,
        new Set(),
      ),
    ).toEqual([
      expect.stringContaining('TARGET_NOT_FOR_SYSTEM — W-1'),
      expect.stringContaining('TARGET_NOT_FOR_SYSTEM — R-1'),
    ]);
    expect(
      checkItems(
        { hotspots: [], items: [GENIRO_ITEM] },
        'system',
        true,
        new Set(),
      ),
    ).toEqual([]);
  });

  it('refuses a geniro item on a team or a chat card', () => {
    for (const sourceKind of ['team', 'chat'] as const) {
      expect(
        checkItems(
          { hotspots: [], items: [GENIRO_ITEM] },
          sourceKind,
          true,
          new Set(),
        ),
      ).toContainEqual(
        'G-1: only a system analysis proposes changes to geniro itself',
      );
    }
  });
});

describe('checkMembers — a system card', () => {
  it('refuses members on a system card, whatever they assess', () => {
    expect(
      checkMembers(
        { hotspots: [], items: [GENIRO_ITEM], members: [SYSTEM_MEMBER] },
        'system',
        new Set(['reviewer']),
      ),
    ).toEqual([
      'a system analysis judges geniro, not a team, so it has no members to assess — leave members out',
    ]);
    expect(
      checkMembers({ hotspots: [], items: [GENIRO_ITEM] }, 'system', new Set()),
    ).toEqual([]);
  });
});

describe('AnalysisReportsService — tool items', () => {
  const figures = (extra: Partial<ToolUsageFigures>): ToolUsageFigures => ({
    kind: 'tool',
    name: 'note_thread',
    source: 'geniro',
    calls: 0,
    subagent: 0,
    errors: 0,
    refused: 0,
    avgMs: null,
    avgChars: null,
    firstAt: null,
    lastAt: null,
    knownSince: '2026-09-01T00:00:00.000Z',
    offered: 12,
    removable: false,
    ...extra,
  });
  const usage = (
    rows: ToolUsageFigures[],
    neverCalled: ToolUsageFigures[],
  ): DigestToolUsage => ({
    asOf: '2026-11-27T10:00:00.000Z',
    countingSince: '2026-10-01T00:00:00.000Z',
    liveSince: '2026-11-20T00:00:00.000Z',
    subjects: rows.length,
    calls: rows.reduce((sum, row) => sum + row.calls, 0),
    leftOut: 0,
    rows,
    neverCalled,
  });
  const toolItem = (
    tool: NonNullable<RecommendationItem['tool']>,
  ): RecommendationItem => ({
    ...GENIRO_ITEM,
    tool,
  });
  const memoryRead = figures({
    name: 'memory_read',
    calls: 40,
    errors: 9,
    refused: 6,
  });

  it('files the figures the daemon froze onto the card, never ones the model typed', async () => {
    const { report, written } = systemSink(usage([memoryRead], []));

    expect(
      await report(
        {
          whole: {
            hotspots: [],
            items: [
              toolItem({
                subjectKind: 'tool',
                subject: 'memory_read',
                source: 'geniro',
                verdict: 'improve',
              }),
            ],
          },
        },
        null,
        null,
      ),
    ).toMatchObject({ status: 'recorded' });
    const payload = RecommendationsPayloadSchema.parse(written[0]?.payload);
    expect(payload.items[0]?.tool?.figures).toEqual({
      ...memoryRead,
      asOf: '2026-11-27T10:00:00.000Z',
    });
  });

  it('refuses a tool subject on anything but a G- item of a system analysis', () => {
    expect(
      checkToolItems(
        {
          hotspots: [],
          items: [
            {
              ...ITEM,
              tool: {
                subjectKind: 'tool',
                subject: 'memory_read',
                source: 'geniro',
                verdict: 'keep',
              },
            },
          ],
        },
        'team',
        usage([memoryRead], []),
      ),
    ).toEqual([expect.stringContaining('TOOL_SUBJECT_NOT_FOR_TARGET')]);
  });

  it('refuses a subject the frozen digest does not list, source included', () => {
    expect(
      checkToolItems(
        {
          hotspots: [],
          items: [
            toolItem({
              subjectKind: 'tool',
              subject: 'memory_read',
              source: '',
              verdict: 'improve',
            }),
          ],
        },
        'system',
        usage([memoryRead], []),
      ),
    ).toEqual([expect.stringContaining('UNKNOWN_TOOL_SUBJECT')]);
  });

  it('refuses Remove below the threshold, naming the figures, and accepts it on an eligible tool', () => {
    const unused = figures({});
    const eligible = figures({
      name: 'start_thread',
      offered: 80,
      removable: true,
    });
    const problems = checkToolItems(
      {
        hotspots: [],
        items: [
          toolItem({
            subjectKind: 'tool',
            subject: 'note_thread',
            source: 'geniro',
            verdict: 'remove',
          }),
          {
            ...toolItem({
              subjectKind: 'tool',
              subject: 'start_thread',
              source: 'geniro',
              verdict: 'remove',
            }),
            id: 'G-2',
          },
        ],
      },
      'system',
      usage([], [unused, eligible]),
    );

    expect(problems).toEqual([
      expect.stringMatching(
        /REMOVE_BELOW_THRESHOLD — G-1: .*known since 2026-09-01T00:00:00.000Z, offered in 12 sessions, called 0 times/,
      ),
    ]);
  });

  it('still reads a card filed before tool items existed', () => {
    expect(
      RecommendationsPayloadSchema.safeParse({
        hotspots: [],
        items: [GENIRO_ITEM],
        sourceRunId: 'thread-a',
        sourceKind: 'system',
        timing: null,
      }).success,
    ).toBe(true);
  });
});

describe('checkItems — the review of the team text', () => {
  const free = { ...ITEM.impact, minutesSaved: 0, costSavedUsd: null };
  const finding = (
    extra: Partial<RecommendationItem> = {},
  ): RecommendationItem => ({
    ...ITEM,
    evidence: [],
    impact: free,
    finding: 'duplicate',
    sources: [
      { path: 'members/a/role', quote: 'x' },
      { path: 'members/b/role', quote: 'x' },
    ],
    ...extra,
  });
  const option = (id: 'a' | 'b') => ({
    id,
    label: id,
    consequence: 'then',
    edits: ITEM.edits!,
  });
  const contradiction = (
    extra: Partial<RecommendationItem> = {},
  ): RecommendationItem =>
    finding({
      finding: 'contradiction',
      edits: undefined,
      options: [option('a'), option('b')],
      ...extra,
    });
  const check = (...items: RecommendationItem[]) =>
    checkItems({ hotspots: [], items }, 'team', true, new Set());

  it('takes a finding the team text alone shows, with no run cited and nothing saved', () => {
    expect(check(finding())).toEqual([]);
    expect(check(finding({ impact: { ...free, costSavedUsd: 0 } }))).toEqual(
      [],
    );
    expect(check(contradiction())).toEqual([]);
  });

  it.each(['verbose', 'stale', 'audience', 'language'] as const)(
    'takes a %s finding naming one place, and refuses it naming none',
    (kind) => {
      const one = [{ path: 'members/a/role', quote: 'x' }];

      expect(check(finding({ finding: kind, sources: one }))).toEqual([]);
      expect(check(finding({ finding: kind, sources: [] }))).toEqual([
        expect.stringContaining('sources'),
      ]);
    },
  );

  it.each(['duplicate', 'contradiction'] as const)(
    'refuses a %s naming fewer than two places',
    (kind) => {
      const item = kind === 'contradiction' ? contradiction : finding;

      expect(
        check(item({ sources: [{ path: 'members/a/role', quote: 'x' }] })),
      ).toEqual([expect.stringContaining('at least 2')]);
      expect(check(item({ sources: undefined }))).toEqual([
        expect.stringContaining('at least 2'),
      ]);
    },
  );

  it.each([
    ['minutes', { minutesSaved: 3, costSavedUsd: null }],
    ['dollars', { minutesSaved: 0, costSavedUsd: 0.2 }],
    ['added cost', { minutesSaved: -2, costSavedUsd: null }],
  ])('refuses %s claimed with no run cited', (_case, impact) => {
    expect(check(finding({ impact: { ...free, ...impact } }))).toEqual([
      expect.stringContaining('no run is cited'),
    ]);
    expect(
      check(
        finding({
          evidence: [{ seq: 4, quote: 'waiting' }],
          impact: { ...free, ...impact },
        }),
      ),
    ).toEqual([]);
  });

  it('refuses a team item with neither a finding nor a cited run', () => {
    expect(check(finding({ finding: undefined, sources: undefined }))).toEqual([
      expect.stringContaining('cite at least one row'),
    ]);
  });

  it('takes a team item with edits, and refuses one with neither edits nor options or both', () => {
    expect(check(ITEM)).toEqual([]);
    expect(check({ ...ITEM, edits: undefined })).toEqual([
      expect.stringContaining('`edits`'),
    ]);
    expect(check(finding({ options: [option('a'), option('b')] }))).toEqual(
      expect.arrayContaining([expect.stringContaining('one of the two')]),
    );
  });

  it('keeps options for contradictions, and a contradiction for options', () => {
    expect(
      check(
        finding({
          edits: undefined,
          options: [option('a'), option('b')],
        }),
      ),
    ).toEqual([expect.stringContaining('only a contradiction')]);
    expect(
      check(contradiction({ options: undefined, edits: ITEM.edits })),
    ).toEqual([expect.stringContaining('a contradiction carries `options`')]);
    expect(
      check(contradiction({ options: [option('a'), option('a')] })),
    ).toEqual([expect.stringContaining('an id of its own')]);
  });

  it('asks every other target for its change in words, its evidence, and none of the team fields', () => {
    const repo: RecommendationItem = {
      ...PROSE,
      id: 'R-1',
      target: 'repo',
      kind: 'check',
      location: 'package.json:1',
    };

    expect(check(repo)).toEqual([]);
    expect(check({ ...repo, change: undefined })).toEqual([
      'R-1: `change` is missing — the exact change',
    ]);
    expect(check({ ...repo, evidence: [] })).toEqual([
      'R-1: cite at least one row of the analysed runs',
    ]);
    expect(
      check({
        ...repo,
        edits: ITEM.edits,
        options: [option('a'), option('b')],
        finding: 'duplicate',
        sources: [{ path: 'members/a/role', quote: 'x' }],
      }),
    ).toEqual([
      expect.stringContaining('`edits`'),
      expect.stringContaining('`options`'),
      expect.stringContaining('`finding`'),
      expect.stringContaining('`sources`'),
    ]);
  });

  it('names the problems of every item at once', () => {
    const problems = check(
      finding({ sources: [] }),
      { ...ITEM, id: 'W-2', edits: undefined },
      finding({ id: 'W-3', impact: { ...free, minutesSaved: 4 } }),
    );

    expect(problems).toHaveLength(3);
    expect(problems.map((problem) => problem.split(':')[0])).toEqual([
      'W-1',
      'W-2',
      'W-3',
    ]);
  });
});

describe('AnalysisReportsService — the instruction review', () => {
  const SCOPE = { chars: 120, approxTokens: 30, fields: 4, members: 2 };

  function reporter(extra: Partial<AnalysisTurn> = {}) {
    const written: { kind: string; payload: Record<string, unknown> }[] = [];
    const service = new AnalysisReportsService(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        getById: () => Promise.resolve({ teamId: 'dev-team' }),
      } as unknown as RunDao,
      {
        existingSeqs: (_runId: string, seqs: number[]) =>
          Promise.resolve(new Set(seqs)),
      } as unknown as ItemDao,
      {
        read: () =>
          Promise.resolve({
            fold: { lanes: [] },
            timeline: {
              wallMs: 0,
              activeMs: 0,
              waitingOnUserMs: 0,
              criticalPathMs: 0,
              sinks: [],
            },
          }),
      } as unknown as ThreadTimelineService,
      { enabled: true } as MemoryService,
      {
        analysedTeamOf: () => Promise.resolve({ slug: 'dev-team' }),
        cardRows: () => Promise.resolve([]),
        cardFolds: () => Promise.resolve([]),
        withinCardTime: (work: () => Promise<unknown>) => work(),
        cardPullRequests: () => Promise.resolve(new Map()),
        undoneHostToolFailures: () => Promise.resolve([]),
      } as unknown as ThreadReaderService,
      {} as ProjectScopeService,
    );
    const analysis = service.sinkFor(
      {
        analysisRunId: 'analysis',
        sourceRunId: 'source',
        snapshotSeq: 9,
        sourceWorking: false,
        ...extra,
      },
      (kind, payload) => {
        written.push({ kind, payload: payload as Record<string, unknown> });
        return Promise.resolve({ seq: 30 } as ItemWire);
      },
    );
    const report = (whole: Record<string, unknown>) =>
      analysis.report(
        { whole: { hotspots: [], items: [], ...whole } },
        {
          versionIndex: null,
          population: null,
          reviewTeamText: () =>
            Promise.resolve({
              hash: 'h1',
              scope: SCOPE,
              problems: [],
              measured: new Map(),
            }),
        },
      );
    return { report, written };
  }

  const team = {
    slug: 'dev-team',
    runs: [{ runId: 'source', snapshotSeq: 9, working: false }],
  };

  it('refuses a team analysis card without instructionReview, recording nothing', async () => {
    const { report, written } = reporter({ team });

    expect(await report({})).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('instructionReview is missing'),
    });
    expect(written).toEqual([]);
  });

  it("records a team analysis card with a review and no items, carrying the daemon's scope counts and the team hash", async () => {
    const { report, written } = reporter({ team });

    expect(
      await report({ instructionReview: { checked: 'Nothing repeats.' } }),
    ).toMatchObject({ status: 'recorded' });
    expect(written[0]?.payload).toMatchObject({
      instructionReview: { checked: 'Nothing repeats.', scope: SCOPE },
      team: { slug: 'dev-team', hash: 'h1' },
    });
  });

  it('asks no instructionReview of a thread analysis, even of a team run', async () => {
    const { report, written } = reporter();

    expect(await report({})).toMatchObject({ status: 'recorded' });
    expect(written[0]?.payload).not.toHaveProperty('instructionReview');
  });
});

describe('AnalysisReportsService — a card whose runs stopped folding partway through many', () => {
  const BEGAN = 30_000_000;
  const RUNS = 140;
  const FOLDED = 2;
  const window = toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS;
  const LAST = `run-${RUNS - 1}`;
  const analysed = Array.from({ length: RUNS }, (_, at) => ({
    runId: `run-${at}`,
    snapshotSeq: 10,
    working: false,
  }));
  const assessed = (name: string): MemberAssessment => ({
    ...REVIEWER,
    member: name,
    evidence: [{ runId: 'run-0', seq: 3, quote: 'reading the diff again' }],
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function reporter(copyOfLastRun: string) {
    let clock = BEGAN;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const shape = folded('shape');
    const threads = new ThreadReaderService(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        getById: (runId: string) =>
          Promise.resolve({
            id: runId,
            title: `Run ${runId}`,
            createdAt: new Date(1_000),
            teamSnapshot: runId === LAST ? copyOfLastRun : TEAM_COPY,
          } as Run),
      } as unknown as RunDao,
      {} as ItemDao,
      {
        read: () => {
          clock += Math.ceil(window / (FOLDED + 1));
          return Promise.resolve({
            fold: {
              turns: shape.turns,
              lanes: shape.lanes,
              calls: [],
              totals: { costUsd: 2 },
            },
            timeline: shape.timeline,
          });
        },
      } as unknown as ThreadTimelineService,
      {
        shortestToolCallDeadlineMs: () => 60_000,
      } as unknown as AgentAdapterRegistry,
      {
        nodeSums: () => Promise.resolve(new Map()),
        nodeTurnsBySeq: () => Promise.resolve(new Map()),
      } as unknown as WallTurnDao,
      {} as RunOutcomeHistoryService,
      { rowsOf: () => Promise.resolve([]) } as unknown as RunKindRowsCache,
      {} as ProjectScopeService,
      {} as ProjectInstructionChangeDao,
    );
    vi.spyOn(threads, 'cardPullRequests').mockResolvedValue(new Map());
    const written: { kind: string; payload: object }[] = [];
    const service = new AnalysisReportsService(
      { fork: () => ({}) } as unknown as EntityManager,
      {} as RunDao,
      {
        existingSeqs: (_runId: string, seqs: number[]) =>
          Promise.resolve(new Set(seqs)),
      } as unknown as ItemDao,
      {} as ThreadTimelineService,
      { enabled: true } as MemoryService,
      threads,
      {} as ProjectScopeService,
    );
    return {
      written,
      report: (call: RecommendationsCall) => {
        clock = BEGAN;
        return reportOf(
          service.sinkFor(
            {
              analysisRunId: 'analysis',
              sourceRunId: 'run-0',
              snapshotSeq: 10,
              sourceWorking: false,
              team: { slug: 'dev-team', runs: analysed },
            },
            (kind, payload) => {
              written.push({ kind, payload });
              return Promise.resolve({ seq: 40 } as ItemWire);
            },
          ),
        )(call, null, null);
      },
    };
  }

  const card = (members: MemberAssessment[], node?: string) => ({
    whole: {
      hotspots:
        node === undefined
          ? []
          : [
              {
                title: 'It holds a run',
                node,
                why: 'It is slow',
                items: ['W-1'],
              },
            ],
      items: [ITEM],
      members,
    },
  });

  it('stops the real fold after the runs it had time for and files the card on those', async () => {
    const { report, written } = reporter(TEAM_COPY);

    expect(await report(card([assessed('reviewer')]))).toMatchObject({
      status: 'recorded',
      notes: [
        "138 of 140 analysed runs were not read in time, so the card's figures cover only the rest",
      ],
    });
    expect(written[0]?.payload).toMatchObject({
      notFolded: RUNS - FOLDED,
      teamStats: { runs: FOLDED },
    });
  });

  it('still refuses a member, and a hotspot naming one, that no run’s team had, however many runs were left unread', async () => {
    const { report, written } = reporter(TEAM_COPY);

    expect(
      await report(card([assessed('reviewer'), assessed('ghost')])),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('member ghost took no turn'),
    });
    expect(await report(card([assessed('reviewer')], 'ghost'))).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(
        'hotspot "It holds a run" names member ghost',
      ),
    });
    expect(written).toEqual([]);
  });

  it('accepts a member, and a hotspot naming it, that only the team copy of the last unread run has', async () => {
    const lastOnly = teamSnapshotOf(
      teamOf([member('reviewer'), member('last-run-only')]),
    );
    const { report, written } = reporter(lastOnly);

    expect(
      await report(card([assessed('reviewer'), assessed('last-run-only')])),
    ).toMatchObject({ status: 'recorded', members: 2 });
    expect(
      await report(card([assessed('reviewer')], 'last-run-only')),
    ).toMatchObject({ status: 'recorded' });
    expect(written).toHaveLength(2);
  });
});

describe('AnalysisReportsService — tool first in a thread analysis', () => {
  const RULE = 'Check every published page renders before you report it.';
  const DROPPED_PR = {
    tool: 'record_outcome',
    seq: 32,
    retry: { seq: 37, failed: false, dropped: ['pr'], added: ['summary'] },
  };

  function threadAnalysis({
    undone = [],
    live = [],
  }: {
    undone?: { tool: string; seq: number; retry: unknown }[];
    live?: { name: string; folder: string; description: string | null }[];
  } = {}) {
    const written: unknown[] = [];
    const service = new AnalysisReportsService(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        getById: (id: string) =>
          Promise.resolve({
            id,
            teamId: null,
            projectId: 'p-acme',
            projectInstructions: `Project: acme-web\n${RULE}`,
          } as Run),
      } as unknown as RunDao,
      {
        existingSeqs: (_runId: string, seqs: number[]) =>
          Promise.resolve(new Set(seqs)),
        rowsOfKinds: () =>
          Promise.resolve([
            {
              seq: 40,
              kind: 'message',
              role: 'assistant',
              payload: JSON.stringify({
                text: 'The project rule says to check every published page renders before I report it, but you said cat preview.html is enough, so I report it now.',
              }),
            },
            {
              seq: 44,
              kind: 'message',
              role: 'user',
              payload: JSON.stringify({
                text: 'Open the published page itself.',
              }),
            },
          ] as Item[]),
        rowsAtSeqs: (_runId: string, seqs: number[]) =>
          Promise.resolve(
            seqs
              .filter((seq) => seq === 45)
              .map((seq) => ({
                seq,
                payload: JSON.stringify({
                  name: 'mcp__geniro__record_outcome',
                  input: { pr: 'https://github.com/acme/web/pull/7' },
                }),
              })),
          ),
      } as unknown as ItemDao,
      {
        read: () =>
          Promise.resolve({
            fold: { lanes: [] },
            timeline: { ...folded('source').timeline, sinks: [] },
          }),
      } as unknown as ThreadTimelineService,
      { enabled: true } as MemoryService,
      {
        undoneHostToolFailures: () => Promise.resolve(undone),
      } as unknown as ThreadReaderService,
      {
        projectOfRun: () => Promise.resolve({ id: 'p-acme' }),
        liveProjects: () => Promise.resolve(live),
        liveFolders: () => Promise.resolve(new Set([process.cwd()])),
      } as unknown as ProjectScopeService,
    );
    const analysis = service.sinkFor(
      {
        analysisRunId: 'analysis',
        sourceRunId: 'source',
        snapshotSeq: 60,
        sourceWorking: false,
      },
      (kind, payload) => {
        written.push({ kind, payload });
        return Promise.resolve({ seq: 70 } as ItemWire);
      },
    );
    return {
      written,
      send: (
        items: Partial<RecommendationItem>[],
        extra: Partial<RecommendationsReport> = {},
      ) =>
        reportOf(analysis)(
          {
            whole: {
              hotspots: [],
              items: items.map((item, at) => ({
                ...PROSE,
                id: `P-${at + 1}`,
                target: 'project',
                kind: 'update',
                location: 'p-acme',
                impact: {
                  ...ITEM.impact,
                  costSavedUsd: null,
                  outcome: 'the check happens',
                },
                evidence: [{ seq: 40, quote: 'cat preview.html is enough' }],
                ...item,
              })),
              ...extra,
            },
          },
          null,
          null,
        ),
    };
  }

  it('refuses rewording a loaded rule the agent named, and adding a sentence beside it', async () => {
    const { send, written } = threadAnalysis();

    const rewrite = await send([
      {
        title: 'Say how a page render is checked',
        change: `${RULE} Open the published page itself (browser_open, then browser_snapshot); reading a local HTML file with cat is not a render check.`,
        rootCause: 'the rule did not say a preview file is not enough',
      },
    ]);
    const beside = await send([
      {
        kind: 'add',
        title: 'Published pages are checked on the page itself',
        change:
          'A published page is checked by opening the published page itself before you report that it renders, never a local preview file.',
        rootCause: 'the agent checked a stand-in',
      },
    ]);

    for (const filed of [rewrite, beside]) {
      expect(filed).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining('P-1: LOADED_RULE_NAMED'),
      });
      expect(filed).toMatchObject({
        reason: expect.stringContaining('named it at seq 40'),
      });
    }
    expect(written).toEqual([]);
  });

  it('rewords the rule only with misreadAt naming an agent row, and keeps an unrelated project fact', async () => {
    const { send } = threadAnalysis();

    expect(
      await send([
        {
          title: 'Say what renders means',
          change:
            'Check every published page renders in a browser before you report it.',
          rootCause: 'the agent read renders as "the file exists"',
          misreadAt: 40,
        },
        {
          kind: 'add',
          title: 'Where the acme-web stand lives',
          change:
            'The acme-web stand lives in ~/acme-stand; start it with npm run stand.',
          rootCause: 'the user had to give the folder',
        },
      ]),
    ).toMatchObject({ status: 'recorded' });
    expect(
      await send([
        {
          kind: 'add',
          title: 'Checks open the page',
          change: `${RULE} Open it in a browser.`,
          rootCause: 'misread',
          misreadAt: 40,
        },
      ]),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('LOADED_RULE_NAMED'),
    });
    expect(
      await send([
        {
          title: 'Say what renders means',
          change:
            'Check every published page renders in a browser before you report it.',
          rootCause: 'misread',
          misreadAt: 44,
        },
      ]),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(
        "misreadAt 44 is no row of the thread's agent",
      ),
    });
  });

  it('refuses a card that files nothing for a tool call whose retry dropped input, and takes one with an X- item naming the tool', async () => {
    const { send } = threadAnalysis({ undone: [DROPPED_PR] });

    expect(await send([], { hotspots: [] })).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(
        'TOOL_FAILURE_UNADDRESSED — record_outcome failed at seq 32 and was made again at seq 37 without pr',
      ),
    });
    expect(
      await send([
        {
          id: 'X-1',
          target: 'external',
          kind: 'instruction',
          location: process.cwd(),
          title: 'record_outcome names how to record a pull request',
          change: 'Its refusal says which call records the pull request',
          rootCause: 'the retry dropped pr',
        },
      ]),
    ).not.toMatchObject({
      reason: expect.stringContaining('TOOL_FAILURE_UNADDRESSED'),
    });
  });

  it('takes a reason left in toolFailuresLeft only when the daemon can confirm it', async () => {
    const holder = {
      name: 'geniro-app',
      folder: '/work/geniro-app',
      description: 'Source of the Geniro app: record_outcome, show_artifact',
    };
    const reasonOf = async (
      entry: Record<string, unknown>,
      options: Parameters<typeof threadAnalysis>[0] = { undone: [DROPPED_PR] },
    ) =>
      threadAnalysis(options).send([], {
        toolFailuresLeft: [
          { tool: 'record_outcome', seq: 32, ...entry },
        ] as RecommendationsReport['toolFailuresLeft'],
      });

    expect(await reasonOf({ why: 'no_tool_project' })).toMatchObject({
      status: 'recorded',
    });
    expect(
      await reasonOf(
        { why: 'no_tool_project' },
        { undone: [DROPPED_PR], live: [holder] },
      ),
    ).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining(
        'the local project geniro-app says it holds record_outcome — file an external item (X-) with location /work/geniro-app',
      ),
    });
    expect(await reasonOf({ why: 'nothing_left' })).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('dropped pr, so something was left'),
    });
    expect(await reasonOf({ why: 'made_good', laterSeq: 45 })).toMatchObject({
      status: 'recorded',
    });
    expect(await reasonOf({ why: 'made_good', laterSeq: 46 })).toMatchObject({
      status: 'refused',
      reason: expect.stringContaining('"made_good" takes laterSeq'),
    });
    expect(
      await reasonOf(
        { why: 'nothing_left', seq: 27, tool: 'show_artifact' },
        { undone: [{ tool: 'show_artifact', seq: 27, retry: null }] },
      ),
    ).toMatchObject({ status: 'recorded' });
  });
});
