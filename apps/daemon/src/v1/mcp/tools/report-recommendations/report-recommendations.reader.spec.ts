import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it, vi } from 'vitest';

import type {
  AnalysedTeam,
  RecommendationItem,
  TeamTextReview,
} from '../../../agents/chat.types';
import type { ItemDao } from '../../../agents/dao/item.dao';
import type { RunDao } from '../../../agents/dao/run.dao';
import { AnalysisBroker } from '../../../agents/services/analysis.broker';
import { AnalysisReportsService } from '../../../agents/services/analysis-reports.service';
import type { ThreadReaderService } from '../../../agents/services/thread-reader.service';
import type { ThreadTimelineService } from '../../../agents/services/thread-timeline.service';
import type { KnowledgeRefusal } from '../../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../../knowledge/services/knowledge.service';
import type { MemoryService } from '../../../memory/services/memory.service';
import type { ProjectScopeService } from '../../../projects/services/project-scope.service';
import type { Run } from '../../../runs/entity/run.entity';
import type { McpCallContext } from '../../mcp.types';
import { recommendationsResultText } from './report-recommendations.reader';
import { ReportRecommendationsTool } from './report-recommendations.tool';

const CONTEXT = {
  runId: 'analysis',
  memberId: 'agent',
  conversationId: null,
  caller: 'agent',
  requestId: 1,
} as McpCallContext;

function item(id: string, seq = 3): RecommendationItem {
  return {
    id,
    target: id.startsWith('W')
      ? 'team'
      : id.startsWith('U')
        ? 'user'
        : id.startsWith('M')
          ? 'memory'
          : 'repo',
    territory: 'process',
    kind: id.startsWith('W')
      ? 'parallelize'
      : id.startsWith('M')
        ? 'update'
        : 'check',
    location: id.startsWith('W')
      ? 'reviewer'
      : id.startsWith('M')
        ? 'm12'
        : 'AGENTS.md:12',
    title: `Item ${id}`,
    ...(id.startsWith('W')
      ? { edits: [{ path: 'members/reviewer/model', value: 'opus' }] }
      : { change: 'the exact change' }),
    evidence: [{ seq, quote: 'waited for the reviewer' }],
    rootCause: 'serial calls',
    impact: {
      minutesSaved: 12,
      costSavedUsd: 0.3,
      basis: 'critical path',
      confidence: 4,
      outcome: 'reviewer 20m → 8m per run',
    },
    risk: { level: 'low', note: 'nothing breaks' },
  };
}

const REVIEWED = { checked: 'Every field was compared; nothing repeats.' };

const NOTHING_AGAINST: TeamTextReview = {
  hash: 'h1',
  scope: { chars: 0, approxTokens: 0, fields: 0, members: 0 },
  problems: [],
  measured: new Map(),
};

function setup(
  teamId: string | null,
  team: AnalysedTeam | null = null,
  memoryOn = true,
  lanes: { memberId: string | null }[] = [],
  knowledge: Pick<KnowledgeService, 'agentsMayWrite'> &
    Partial<Pick<KnowledgeService, 'checkRecommended'>> = {
    agentsMayWrite: false,
    checkRecommended: () => Promise.resolve(null),
  },
) {
  const memory = { enabled: memoryOn } as MemoryService;
  const written: { kind: string; payload: unknown }[] = [];
  const checked: { runId: string; maxSeq: number }[] = [];
  const projectFolders = new Set<string>();
  const reports = new AnalysisReportsService(
    { fork: () => ({}) } as unknown as EntityManager,
    {
      // A team analysis needs no source row: its newest run may be gone.
      getById: () =>
        Promise.resolve(
          team === null ? ({ id: 'source', teamId } as Run) : null,
        ),
    } as unknown as RunDao,
    {
      existingSeqs: (runId: string, seqs: number[], maxSeq: number) => {
        checked.push({ runId, maxSeq });
        return Promise.resolve(
          new Set(seqs.filter((seq) => seq <= maxSeq && seq !== 404)),
        );
      },
    } as unknown as ItemDao,
    {
      read: () =>
        Promise.resolve({
          fold: { lanes },
          timeline: {
            wallMs: 600_000,
            activeMs: 400_000,
            waitingOnUserMs: 60_000,
            criticalPathMs: 500_000,
            sinks: [{ memberId: 'reviewer', ms: 300_000 }],
          },
        }),
    } as unknown as ThreadTimelineService,
    memory,
    {
      cardRows: () => Promise.resolve([]),
      cardFolds: () => Promise.resolve([]),
      withinCardTime: (work: () => Promise<unknown>) => work(),
      cardPullRequests: () => Promise.resolve(new Map()),
      analysedTeamOf: () => Promise.resolve({ slug: 'dev-team' }),
      undoneHostToolFailures: () => Promise.resolve([]),
    } as unknown as ThreadReaderService,
    {
      liveFolders: () => Promise.resolve(projectFolders),
    } as unknown as ProjectScopeService,
    knowledge as KnowledgeService,
  );
  const analysis = new AnalysisBroker();
  analysis.register(
    'analysis',
    'agent',
    reports.sinkFor(
      {
        analysisRunId: 'analysis',
        sourceRunId: 'source',
        snapshotSeq: 50,
        sourceWorking: false,
        team,
      },
      (kind, payload) => {
        written.push({ kind, payload });
        return Promise.resolve({ seq: 77 } as never);
      },
    ),
  );
  const tool = new ReportRecommendationsTool(
    analysis,
    memory,
    {
      versionIndex: () =>
        Promise.resolve({ current: null, numbers: new Map() }),
      population: () =>
        Promise.resolve({
          runs: 0,
          perRun: {
            costUsd: null,
            pricedRuns: 0,
            workedMs: null,
            timedRuns: 0,
            turns: 0,
          },
        }),
    },
    knowledge,
    { review: () => Promise.resolve(NOTHING_AGAINST) },
  );
  const report = (
    args: Record<string, unknown>,
    context: McpCallContext = CONTEXT,
  ) =>
    tool.call(
      'report_recommendations',
      args.patch === undefined
        ? {
            hotspots: [],
            ...(team === null ? {} : { instructionReview: REVIEWED }),
            ...args,
          }
        : args,
      context,
    );
  const description = () => tool.list(CONTEXT)[0]?.description ?? '';
  return { report, description, written, checked, projectFolders };
}

describe('ReportRecommendationsTool — knowledge items', () => {
  const adding = {
    ...item('K-1'),
    target: 'knowledge',
    kind: 'add',
    location: 'new',
    change: 'Start the stand first.',
    document: {
      place: 'global',
      title: 'Stand',
      whenToRead: 'Starting the stand.',
    },
  };
  const writable = (refusal: KnowledgeRefusal | null = null) => ({
    agentsMayWrite: true,
    checkRecommended: vi.fn(async () => refusal),
  });
  const refusalOf = async (
    items: unknown[],
    knowledge: ReturnType<typeof writable> = writable(),
  ) => {
    const { report, written } = setup(null, null, true, [], knowledge);
    const result = await report({ items });
    expect(written).toEqual(result.isError ? [] : written);
    return result.isError ? result.content[0] : null;
  };

  it('names K- items in the listing only while agents may write knowledge', () => {
    expect(setup(null, null, true, [], writable()).description()).toContain(
      'K-1, K-2… for a knowledge document',
    );
    expect(setup(null).description()).not.toContain('K-1');
  });

  it('files an item the store would write, having asked it first', async () => {
    const knowledge = writable();

    await expect(refusalOf([adding], knowledge)).resolves.toBeNull();

    expect(knowledge.checkRecommended).toHaveBeenCalledWith({
      kind: 'add',
      place: 'global',
      title: 'Stand',
      whenToRead: 'Starting the stand.',
      body: 'Start the stand first.',
      reason: adding.title,
    });
  });

  it('refuses what the store would refuse, in its own words', async () => {
    await expect(
      refusalOf(
        [adding],
        writable({ kind: 'refused', code: 'NO_PROJECT', reason: 'no project' }),
      ),
    ).resolves.toMatchObject({
      text: expect.stringContaining('K-1: NO_PROJECT — no project'),
    });
  });

  it('refuses every knowledge item while agents may not write knowledge', async () => {
    const { report } = setup(null);

    const result = await report({ items: [adding] });

    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining('off or read-only'),
    });
  });

  it.each([
    ['no document', { document: undefined }, 'names its `document`'],
    ['another kind', { kind: 'remove' }, 'add, update or retire'],
    [
      'a new document with no title',
      { document: { place: 'global', whenToRead: 'W.' } },
      'takes a title and whenToRead',
    ],
    [
      'a new document naming a handle',
      {
        document: {
          place: 'global',
          title: 'T',
          whenToRead: 'W.',
          handle: 'h',
          rev: 1,
        },
      },
      'has no handle or rev',
    ],
    [
      'an update with no rev',
      { kind: 'update', document: { place: 'global', handle: 'h' } },
      'handle and the rev you read',
    ],
    ['a move to nothing', { movesWith: 'P-9' }, 'not on this card'],
  ])('refuses %s', async (_name, over, reason) => {
    await expect(refusalOf([{ ...adding, ...over }])).resolves.toMatchObject({
      text: expect.stringContaining(reason),
    });
  });

  it('refuses a move with a memory item, and two documents moving with one item', async () => {
    await expect(
      refusalOf([
        { ...item('M-1'), target: 'memory', kind: 'add', location: 'new' },
        { ...adding, movesWith: 'M-1' },
      ]),
    ).resolves.toMatchObject({
      text: expect.stringContaining('not M-1'),
    });
    await expect(
      refusalOf([
        item('R-1'),
        { ...adding, movesWith: 'R-1' },
        { ...adding, id: 'K-2', movesWith: 'R-1' },
      ]),
    ).resolves.toMatchObject({
      text: expect.stringContaining('one document per item'),
    });
  });

  it("refuses to move the team's own text into a document to tidy it", async () => {
    const { report, written } = setup('dev-team', null, true, [], writable());

    const result = await report({
      items: [
        {
          ...item('W-1'),
          finding: 'verbose',
          sources: [{ path: 'members/builder/instructions', quote: 'q' }],
        },
        { ...adding, movesWith: 'W-1' },
      ],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({
      text: expect.stringContaining('which stays in the team'),
    });
    expect(written).toEqual([]);
  });

  it('refuses a document or a move named on any other item', async () => {
    await expect(
      refusalOf([{ ...item('R-1'), movesWith: 'K-1' }, adding]),
    ).resolves.toMatchObject({
      text: expect.stringContaining(
        'R-1: movesWith goes on a knowledge item (K-…), or on the project or overlay item',
      ),
    });
  });
});

describe('ReportRecommendationsTool', () => {
  it('persists a recommendations row with timing the daemon measured', async () => {
    const { report, written } = setup('dev-team');

    const result = await report({ items: [item('W-1'), item('R-1')] });

    expect(result.isError).toBe(false);
    expect(result.content[0]!.text).toContain('seq 77 with 2 recommendations');
    expect(written).toHaveLength(1);
    expect(written[0]!.kind).toBe('recommendations');
    expect(written[0]!.payload).toMatchObject({
      sourceRunId: 'source',
      sourceKind: 'team',
      timing: {
        wallMs: 600_000,
        criticalPathMs: 500_000,
        sinks: [{ label: 'reviewer', ms: 300_000 }],
      },
    });
  });

  it('stamps the card a script call files with that call’s scriptCallId', async () => {
    const { report, written } = setup('dev-team');

    await report(
      { items: [item('W-1')] },
      { ...CONTEXT, scriptCallId: 'x1#4' },
    );

    expect(written).toHaveLength(1);
    expect(written[0]!.payload).toMatchObject({ scriptCallId: 'x1#4' });
  });

  it('files the card of a call made outside any script with no scriptCallId', async () => {
    const { report, written } = setup('dev-team');

    await report({ items: [item('W-1')] });

    expect(written).toHaveLength(1);
    expect(written[0]!.payload).not.toHaveProperty('scriptCallId');
  });

  it("files a team thread's member assessments and counts them in the receipt", async () => {
    const { report, written } = setup('dev-team', null, true, [
      { memberId: 'reviewer' },
    ]);
    const reviewer = {
      member: 'reviewer',
      usefulness: 4,
      quality: 2,
      verdict: 'tune',
      summary: 'Useful reviews, but it re-reads the diff every round',
      evidence: [{ seq: 3, quote: 'reading the diff again' }],
      items: ['W-1'],
    };

    const missing = await report({ items: [item('W-1')] });
    const unknownVerdict = await report({
      items: [item('W-1')],
      members: [{ ...reviewer, verdict: 'fire' }],
    });
    const filed = await report({ items: [item('W-1')], members: [reviewer] });

    expect(missing.content[0]!.text).toContain('assess the members');
    expect(unknownVerdict.content[0]!.text).toMatch(
      /^Not recorded: members\.0\.verdict: /,
    );
    expect(unknownVerdict.isError).toBe(true);
    expect(filed.isError).toBe(false);
    expect(filed.content[0]!.text).toContain(
      'with 1 recommendation and 1 member assessment',
    );
    expect(written).toHaveLength(1);
    expect(written[0]!.payload).toMatchObject({ members: [reviewer] });
  });

  it('refuses an evidence seq that does not exist, or lies past the snapshot', async () => {
    const { report, written } = setup('dev-team');

    const missing = await report({ items: [item('W-1', 404)] });
    const past = await report({ items: [item('W-1', 51)] });

    expect(missing.content[0]!.text).toContain('evidence seq 404');
    expect(past.content[0]!.text).toContain('evidence seq 51');
    expect(written).toEqual([]);
  });

  it("checks a team analysis's evidence against the run each quote names, at that run's snapshot", async () => {
    const { report, written, checked } = setup(null, {
      slug: 'team',
      runs: [
        { runId: 'source', snapshotSeq: 50, working: false },
        { runId: 'older', snapshotSeq: 8, working: false },
      ],
    });
    const cited = item('W-1');
    cited.evidence = [
      { seq: 3, quote: 'in the newest run' },
      { runId: 'older', seq: 7, quote: 'in an older run' },
    ];

    const result = await report({ items: [cited] });
    const past = await report({
      items: [
        { ...cited, evidence: [{ runId: 'older', seq: 9, quote: 'too late' }] },
      ],
    });
    const stranger = await report({
      items: [
        { ...cited, evidence: [{ runId: 'other', seq: 1, quote: 'not read' }] },
      ],
    });

    expect(result.isError).toBe(false);
    expect(checked.slice(0, 2)).toEqual([
      { runId: 'source', maxSeq: 50 },
      { runId: 'older', maxSeq: 8 },
    ]);
    expect(past.content[0]!.text).toContain(
      'evidence seq 9 does not exist in the analysed run older (snapshot ends at 8)',
    );
    expect(stranger.content[0]!.text).toContain(
      'evidence runId other has not been read in this turn',
    );
    expect(written).toHaveLength(1);
    // One run's timing would pass for the team's.
    expect(written[0]!.payload).toMatchObject({
      sourceKind: 'team',
      timing: null,
    });
  });

  it('refuses a team item when the analysed thread is a plain chat', async () => {
    const { report, written } = setup(null);

    const result = await report({ items: [item('W-1')] });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain(
      'only repo, user, memory, project and external recommendations apply',
    );
    expect(written).toEqual([]);
  });

  it('takes a user-instructions item on a plain chat', async () => {
    const { report, written } = setup(null);

    const result = await report({ items: [item('R-1'), item('U-1')] });

    expect(result.isError).toBe(false);
    expect(written).toHaveLength(1);
  });

  it('takes a memory item on a plain chat, and keeps its handle and kind', async () => {
    const { report, written } = setup(null);

    const result = await report({ items: [item('R-1'), item('M-1')] });

    expect(result.isError).toBe(false);
    expect(written[0]!.payload).toMatchObject({
      items: [
        { id: 'R-1', target: 'repo' },
        { id: 'M-1', target: 'memory', kind: 'update', location: 'm12' },
      ],
    });
  });

  it('offers and takes no memory item while the shared memory is off', async () => {
    const off = setup(null, null, false);
    const on = setup(null);

    const refused = await off.report({ items: [item('R-1'), item('M-1')] });

    expect(on.description()).toContain('M-1');
    expect(off.description()).not.toContain('M-1');
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain('the shared memory is off');
    expect(off.written).toEqual([]);
  });

  it('refuses duplicate ids and an id whose prefix lies about its target', async () => {
    const { report } = setup('dev-team');

    expect(
      (await report({ items: [item('R-1'), item('R-1')] })).content[0]!.text,
    ).toContain('duplicate id R-1');
    expect(
      (await report({ items: [{ ...item('R-2'), target: 'team' }] }))
        .content[0]!.text,
    ).toContain('starts with W-');
    expect(
      (await report({ items: [{ ...item('R-3'), target: 'user' }] }))
        .content[0]!.text,
    ).toContain('starts with U-');
    expect(
      (await report({ items: [{ ...item('M-1'), target: 'repo' }] }))
        .content[0]!.text,
    ).toContain('starts with R-');
    expect(
      (await report({ items: [{ ...item('R-4'), target: 'memory' }] }))
        .content[0]!.text,
    ).toContain('starts with M-');
  });

  it('keeps each item to one territory: process or domain, named on the row', async () => {
    const { report, written } = setup('dev-team');
    const { territory: _omitted, ...untagged } = item('R-1');

    const missing = await report({ items: [untagged] });
    const mixed = await report({
      items: [{ ...item('R-1'), territory: 'process+domain' }],
    });
    const taken = await report({
      items: [item('W-1'), { ...item('R-1'), territory: 'domain' }],
    });

    expect(missing.isError).toBe(true);
    expect(missing.content[0]!.text).toContain('territory');
    expect(mixed.isError).toBe(true);
    expect(mixed.content[0]!.text).toContain('territory');
    expect(taken.isError).toBe(false);
    expect(written).toHaveLength(1);
    expect(written[0]!.payload).toMatchObject({
      items: [
        { id: 'W-1', territory: 'process' },
        { id: 'R-1', territory: 'domain' },
      ],
    });
  });

  it('refuses more than twenty items for one target', async () => {
    const { report, written } = setup('dev-team');

    const result = await report({
      items: Array.from({ length: 21 }, (_, index) => item(`W-${index + 1}`)),
    });

    expect(result.content[0]!.text).toContain(
      '21 team items — at most 20 per target',
    );
    expect(written).toEqual([]);
  });

  it('takes twenty items for each target on one card', async () => {
    const { report, written } = setup('dev-team');
    const ids = ['W', 'R', 'U', 'M'].flatMap((prefix) =>
      Array.from({ length: 20 }, (_, index) => `${prefix}-${index + 1}`),
    );

    const result = await report({ items: ids.map((id) => item(id)) });

    expect(result.isError).toBe(false);
    expect(written).toHaveLength(1);
  });

  it('records an empty report, and refuses a malformed item before it reaches the sink', async () => {
    const { report, written } = setup('dev-team');

    expect((await report({ items: [] })).isError).toBe(false);
    const malformed = await report({ items: [{ id: 'W-1' }] });
    expect(malformed.isError).toBe(true);
    expect(malformed.content[0]!.text).toMatch(/^Not recorded: /);
    expect(malformed.content[0]!.text).toContain('items.0.target');
    expect(written).toHaveLength(1);
  });

  it('answers a patch that cannot be read as INVALID_ARGS, before any card is touched', async () => {
    const { report, written } = setup('dev-team');

    await report({ items: [] });
    const unreadable = await report({ patch: { items: [{ title: 'no id' }] } });

    expect(unreadable.content[0]!.text).toMatch(/^INVALID_ARGS/);
    expect(written).toHaveLength(1);
  });

  it('refuses a patch sent beside a whole card', async () => {
    const { report } = setup('dev-team');

    const both = await report({ items: [], patch: { summary: 'no' } });

    expect(both.content[0]!.text).toMatch(/^INVALID_ARGS/);
  });

  it('files a card a patch fixes, through the tool', async () => {
    const { report, written } = setup('dev-team');

    const refused = await report({ items: [{ ...item('R-1'), id: 'W-1' }] });
    expect(refused.content[0]!.text).toContain('Not recorded: ');
    expect(refused.content[0]!.text).toContain('send only `patch`');
    expect(written).toEqual([]);

    const fixed = await report({
      patch: { remove: { items: ['W-1'] }, items: [item('R-1')] },
    });

    expect(fixed.isError).toBe(false);
    expect(written).toHaveLength(1);
  });

  it('files an external item only for the folder of a local project', async () => {
    const { report, written, projectFolders } = setup('dev-team');
    const project = mkdtempSync(join(tmpdir(), 'external-project-'));
    const repository = mkdtempSync(join(tmpdir(), 'external-repo-'));
    mkdirSync(join(repository, '.git'));
    projectFolders.add(realpathSync(project));
    const external = (location: string) => ({
      ...item('R-1'),
      id: 'X-1',
      target: 'external',
      location,
    });

    try {
      for (const location of [
        repository,
        join(project, 'gone'),
        'relative/folder',
      ]) {
        const refused = await report({ items: [external(location)] });
        expect(refused.content[0]!.text).toContain(
          'location must be the folder of a local project',
        );
      }
      expect(written).toEqual([]);

      const filed = await report({ items: [external(project)] });

      expect(filed.isError).toBe(false);
      expect(written).toHaveLength(1);
    } finally {
      rmSync(project, { recursive: true, force: true });
      rmSync(repository, { recursive: true, force: true });
    }
  });

  it('asks every item for its cost and its outcome, and the card for its hotspots', async () => {
    const { report, written } = setup('dev-team');
    const { costSavedUsd: _cost, ...withoutCost } = item('R-1').impact;
    const { outcome: _outcome, ...withoutOutcome } = item('R-1').impact;

    const noCost = await report({
      items: [{ ...item('R-1'), impact: withoutCost }],
    });
    const noOutcome = await report({
      items: [{ ...item('R-1'), impact: withoutOutcome }],
    });
    const noHotspots = await report({
      hotspots: undefined,
      items: [item('R-1')],
    });
    const unpriced = await report({
      items: [
        {
          ...item('R-1'),
          impact: { ...item('R-1').impact, costSavedUsd: null },
        },
      ],
    });

    expect(noCost.isError).toBe(true);
    expect(noOutcome.isError).toBe(true);
    expect(noHotspots.isError).toBe(true);
    expect(unpriced.isError).toBe(false);
    expect(written).toHaveLength(1);
  });
});

describe('ReportRecommendationsTool — a patch is refused in the words of a whole card', () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      seq: index + 1,
      quote: 'waited for the reviewer',
    }));

  it('names the path, the entries held and the limit of a field a patch overfills, in plain lines', async () => {
    const { report, written } = setup('dev-team');

    const result = await report({
      patch: { items: [{ id: 'W-1', evidence: rows(7) }] },
    });

    const text = result.content[0]!.text;
    expect(result.isError).toBe(true);
    expect(text).toMatch(/^INVALID_ARGS/);
    expect(text).toContain(
      'patch.items.0.evidence: 7 entries, 1 over the 6 limit',
    );
    expect(text).not.toContain('"code"');
    expect(written).toEqual([]);
  });

  it('gives a patched member the limit of a member, and a patched confidence its scale', async () => {
    const { report } = setup('dev-team');

    const member = await report({
      patch: { members: [{ member: 'reviewer', evidence: rows(5) }] },
    });
    const confidence = await report({
      patch: {
        items: [
          {
            id: 'W-1',
            impact: { ...item('W-1').impact, confidence: 80 },
          },
        ],
      },
    });

    expect(member.content[0]!.text).toContain(
      'patch.members.0.evidence: 5 entries, 1 over the 4 limit',
    );
    expect(confidence.content[0]!.text).toContain(
      'patch.items.0.impact.confidence: ',
    );
    expect(confidence.content[0]!.text).toContain(
      'integer 1..5, not a percentage',
    );
  });

  it('gives a patched confidence sent as a string such as "80%" the scale too, never coercing it', async () => {
    const { report, written } = setup('dev-team');

    const result = await report({
      patch: {
        items: [
          {
            id: 'W-1',
            impact: { ...item('W-1').impact, confidence: '80%' },
          },
        ],
      },
    });

    const text = result.content[0]!.text;
    expect(result.isError).toBe(true);
    expect(text).toContain('patch.items.0.impact.confidence: ');
    expect(text).toContain('integer 1..5, not a percentage');
    expect(text).not.toContain('expected number');
    expect(written).toEqual([]);
  });

  it('says every problem of a patch at once', async () => {
    const { report } = setup('dev-team');

    const result = await report({
      patch: {
        items: [
          {
            id: 'W-1',
            evidence: rows(7),
            impact: { ...item('W-1').impact, confidence: 0.8 },
          },
        ],
      },
    });

    const text = result.content[0]!.text;
    expect(text).toContain('patch.items.0.evidence: 7 entries');
    expect(text).toContain('patch.items.0.impact.confidence: ');
  });
});

describe('recommendationsResultText', () => {
  it('says what a patch named that was not on the card when the card is recorded', () => {
    expect(
      recommendationsResultText({
        status: 'recorded',
        seq: 9,
        count: 2,
        notes: [
          'remove names hotspot Gone, which is not on the card — nothing to remove',
        ],
      }).text,
    ).toBe(
      'Card recorded at seq 9 with 2 recommendations and shown to the user. Change nothing until they apply. Note: remove names hotspot Gone, which is not on the card — nothing to remove.',
    );
  });
});
