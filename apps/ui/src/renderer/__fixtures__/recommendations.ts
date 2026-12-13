import { formatUsd } from '../chats/agent-activity';
import type { InstructionReviewView } from '../components/recommendation-text-change';
import type {
  MemberAssessmentView,
  RecommendationHotspotView,
  RecommendationsLook,
  RecommendationsTimingView,
  RecommendationView,
  TeamStatsView,
} from '../components/recommendations-card';
import type { TeamPopulationView } from '../components/recommendations-figures';
import { categoryToken } from '../stats/charts/chart-theme';
import { formatDuration, formatPercent } from '../stats/stats-format';

/** The app's own look, as the transcript hands it to the card. */
export const LOOK: RecommendationsLook = {
  formatMs: formatDuration,
  formatUsd,
  formatPercent,
  sinkColor: categoryToken,
};

/** A team analysis's card, shared by the card's story and its spec. */
export const TIMING: RecommendationsTimingView = {
  wallMs: 3 * 60 * 60 * 1000,
  activeMs: 2 * 60 * 60 * 1000,
  waitingMs: 25 * 60 * 1000,
  criticalPathMs: 140 * 60 * 1000,
  sinks: [
    { label: 'reviewer', ms: 70 * 60 * 1000 },
    { label: 'builder', ms: 45 * 60 * 1000 },
    { label: 'qa', ms: 15 * 60 * 1000 },
  ],
};

export function recommendation(
  id: string,
  over: Partial<RecommendationView> = {},
): RecommendationView {
  const team = id.startsWith('W');
  const external = id.startsWith('X');
  const memory = id.startsWith('M');
  const project = id.startsWith('P');
  const domain = memory || project;
  return {
    id,
    target: team
      ? 'team'
      : external
        ? 'external'
        : id.startsWith('U')
          ? 'user'
          : memory
            ? 'memory'
            : project
              ? 'project'
              : 'repo',
    territory: domain ? 'domain' : 'process',
    kind: team ? 'parallelize' : memory ? 'add' : project ? 'rule' : 'check',
    location: team
      ? 'reviewer'
      : memory
        ? 'new'
        : project
          ? 'p-billing'
          : 'AGENTS.md:42',
    title: team
      ? 'Run the two reviewers in parallel'
      : memory
        ? 'Remember that a sent invoice is never edited'
        : project
          ? 'Tell every agent that a sent invoice is never edited'
          : 'Say which test command to run before review',
    change: team
      ? 'edges:\n  - from: builder\n    to: reviewer-a\n  - from: builder\n    to: reviewer-b'
      : memory
        ? 'A sent invoice is never edited; issue a credit note instead.'
        : project
          ? 'WHEN a change edits an invoice that was already sent → issue a credit note instead'
          : 'WHEN a change touches apps/daemon → run `pnpm --filter @geniro/daemon test:unit` before asking for review',
    evidence: [
      {
        seq: 1204,
        ts: '2026-10-14T10:12:00.000Z',
        nodeId: team ? 'reviewer' : 'builder',
        quote: 'Waiting for reviewer-a to finish before starting reviewer-b',
      },
    ],
    rootCause: 'Serial calls with no data dependency (MAST 1.3)',
    minutesSaved: team ? 22 : 8,
    costSavedUsd: team ? 0.4 : null,
    outcome: team
      ? 'Both reviews finish in ~12m instead of 34m per run'
      : 'Review rounds 3 → 1',
    basis: 'the reviewer spans on the critical path',
    confidence: 4,
    risk: team ? 'medium' : 'low',
    riskNote: 'reviewers stop seeing each other’s notes',
    addressesFlags: [],
    ...over,
  };
}

/** A system analysis's card: changes to geniro itself, each answering the flags it names. */
export const SYSTEM_ITEMS: RecommendationView[] = [
  recommendation('G-1', {
    target: 'geniro',
    kind: 'code',
    location: 'read_analyzed_thread',
    title: 'Show the error text of a failed tool call next to its arguments',
    change:
      'The reader returns the failing call’s error text with its arguments, so a reviewer sees what failed without opening the transcript.',
    minutesSaved: 5,
    costSavedUsd: null,
    outcome: 'Analyses find the failure in one read',
    confidence: 4,
    risk: 'low',
    addressesFlags: ['F-1a2b3c'],
  }),
  recommendation('G-2', {
    target: 'geniro',
    kind: 'instruction',
    location: 'host preamble',
    title: 'Say when an agent should flag an issue',
    change:
      'WHEN a step fails in a way the user has to act on → flag it once, with the step and the error.',
    minutesSaved: 3,
    costSavedUsd: null,
    outcome: 'Flags arrive for the failures that cost work',
    confidence: 3,
    risk: 'medium',
    riskNote: 'agents may flag too much',
    addressesFlags: ['F-4d5e6f', 'F-7a8b9c'],
  }),
];

/** A system analysis's item about one tool, with the counters' figures the daemon froze. */
export const SYSTEM_TOOL_ITEM: RecommendationView = recommendation('G-3', {
  target: 'geniro',
  kind: 'code',
  location: 'memory_read',
  title: 'Answer an unknown handle with the closest ones',
  change:
    'memory_read answers an unknown handle with the three closest handles instead of a bare refusal.',
  minutesSaved: 2,
  costSavedUsd: null,
  outcome: 'Refusals of memory_read drop by half',
  confidence: 3,
  risk: 'low',
  tool: {
    subjectKind: 'tool',
    subject: 'memory_read',
    source: 'geniro',
    verdict: 'improve',
    figures: {
      calls: 412,
      subagent: 38,
      errors: 61,
      refused: 47,
      avgMs: 180,
      avgChars: null,
      lastAt: '2026-11-26T15:04:00.000Z',
      knownSince: '2026-09-02T08:00:00.000Z',
      offered: 1290,
      asOf: '2026-11-27T10:00:00.000Z',
    },
  },
});

export const ITEMS: RecommendationView[] = [
  recommendation('W-1'),
  recommendation('W-2', {
    kind: 'model',
    title: 'Run QA on a smaller model',
    minutesSaved: 6,
    costSavedUsd: 0.85,
    outcome: 'QA turns $0.06 → $0.01 each, the same 8 passes',
    confidence: 3,
    risk: 'low',
  }),
  recommendation('R-1', {
    territory: 'domain',
    kind: 'rule',
    location: '.claude/rules/billing.md',
    title: 'Write down that a sent invoice is never edited',
    change:
      'WHEN a change edits an invoice that was already sent → issue a credit note instead',
    evidence: [
      {
        seq: 1530,
        ts: '2026-10-14T10:48:00.000Z',
        nodeId: 'reviewer',
        quote:
          'Blocking: sent invoices must not be mutated — use a credit note',
      },
    ],
    rootCause: 'The builder did not know sent invoices are immutable',
    riskNote: 'none — it states a rule the code already enforces',
  }),
  recommendation('U-1', {
    kind: 'pointer',
    location: '~/.claude/CLAUDE.md',
    title: 'Point at the repo’s check command instead of guessing one',
    change:
      'WHEN a repository has a `full-check` script → run it before reporting done',
    minutesSaved: 4,
    confidence: 3,
  }),
];

const MINUTE = 60_000;

export const TEAM_STATS: TeamStatsView = {
  runs: 8,
  perRun: {
    wallMs: 42 * MINUTE,
    activeMs: 35 * MINUTE,
    waitingOnUserMs: 6 * MINUTE,
    criticalPathMs: 38 * MINUTE,
    turns: 24.5,
    calls: 6.4,
    costUsd: 3.1,
    pricedRuns: 8,
  },
  totals: {
    wallMs: 336 * MINUTE,
    activeMs: 280 * MINUTE,
    turns: 196,
    failedTurns: 7,
    cancelledTurns: 2,
    toolCalls: 1840,
    failedToolCalls: 64,
    calls: 51,
    costUsd: 24.8,
  },
  runList: Array.from({ length: 8 }, (_, at) => ({
    runId: `run-${at}`,
    title: at === 0 ? 'Add credit notes to invoices' : null,
    createdAt: new Date(Date.UTC(2026, 9, 28 - at, 10)).toISOString(),
    version: at < 3 ? 5 : 4,
    current: at < 3,
    wallMs: (30 + ((at * 7) % 25)) * MINUTE,
    activeMs: (25 + ((at * 5) % 20)) * MINUTE,
    waitingOnUserMs: ((at * 3) % 9) * MINUTE,
    turns: 20 + at,
    failedTurns: at % 3 === 0 ? 1 : 0,
    costUsd: 2.4 + at * 0.2,
  })),
  agents: [
    {
      node: 'reviewer',
      agent: 'claude',
      runs: 8,
      turns: 64,
      failedTurns: 3,
      cancelledTurns: 0,
      workedMs: 272 * MINUTE,
      workedPerRunMs: (272 / 8) * MINUTE,
      waitingOnCalleePerRunMs: null,
      criticalPathPerRunMs: (176 / 8) * MINUTE,
      toolCalls: 610,
      failedToolCalls: 22,
      costUsd: 14.4,
      costPerRunUsd: 1.8,
      models: [
        {
          agent: 'claude',
          model: 'opus',
          modelSource: 'reported',
          turns: 64,
          failedTurns: 3,
          cancelledTurns: 0,
          avgTurnMs: 4.2 * MINUTE,
          costUsd: 14.4,
          costPerTurnUsd: 0.225,
        },
      ],
    },
    {
      node: 'builder',
      agent: 'codex',
      runs: 8,
      turns: 72,
      failedTurns: 2,
      cancelledTurns: 2,
      workedMs: 160 * MINUTE,
      workedPerRunMs: (160 / 8) * MINUTE,
      waitingOnCalleePerRunMs: (12 / 8) * MINUTE,
      criticalPathPerRunMs: (96 / 8) * MINUTE,
      toolCalls: 980,
      failedToolCalls: 31,
      costUsd: 7.2,
      costPerRunUsd: 0.9,
      models: [
        {
          agent: 'codex',
          model: 'gpt-5.5-codex',
          modelSource: 'reported',
          turns: 70,
          failedTurns: 2,
          cancelledTurns: 2,
          avgTurnMs: 2.3 * MINUTE,
          costUsd: 7.1,
          costPerTurnUsd: 0.1,
        },
        {
          agent: 'codex',
          model: null,
          modelSource: 'configured',
          turns: 2,
          failedTurns: 0,
          cancelledTurns: 0,
          avgTurnMs: 0.4 * MINUTE,
          costUsd: 0.1,
          costPerTurnUsd: 0.05,
        },
      ],
    },
    {
      node: 'qa',
      agent: 'claude',
      runs: 8,
      turns: 40,
      failedTurns: 2,
      cancelledTurns: 0,
      workedMs: 56 * MINUTE,
      workedPerRunMs: (56 / 8) * MINUTE,
      waitingOnCalleePerRunMs: null,
      criticalPathPerRunMs: (24 / 8) * MINUTE,
      toolCalls: 210,
      failedToolCalls: 9,
      costUsd: 2.5,
      costPerRunUsd: 0.31,
      models: [
        {
          agent: 'claude',
          model: 'opus',
          modelSource: 'reported',
          turns: 40,
          failedTurns: 2,
          cancelledTurns: 0,
          avgTurnMs: 1.4 * MINUTE,
          costUsd: 2.5,
          costPerTurnUsd: 0.0625,
        },
      ],
    },
    {
      node: 'lead',
      agent: 'claude',
      runs: 8,
      turns: 20,
      failedTurns: 0,
      cancelledTurns: 0,
      workedMs: 24 * MINUTE,
      workedPerRunMs: (24 / 8) * MINUTE,
      waitingOnCalleePerRunMs: (230 / 8) * MINUTE,
      criticalPathPerRunMs: (8 / 8) * MINUTE,
      toolCalls: 40,
      failedToolCalls: 2,
      costUsd: 0.7,
      costPerRunUsd: 0.09,
      models: [
        {
          agent: 'claude',
          model: 'sonnet',
          modelSource: 'reported',
          turns: 20,
          failedTurns: 0,
          cancelledTurns: 0,
          avgTurnMs: 1.2 * MINUTE,
          costUsd: 0.7,
          costPerTurnUsd: 0.035,
        },
      ],
    },
  ],
  callEdges: 3,
  calls: [
    {
      caller: 'lead',
      callee: 'reviewer',
      calls: 22,
      failedCalls: 1,
      totalMs: 280 * MINUTE,
      avgMs: 12.7 * MINUTE,
      maxMs: 31 * MINUTE,
      workedMs: 190 * MINUTE,
    },
    {
      caller: 'lead',
      callee: 'builder',
      calls: 21,
      failedCalls: 0,
      totalMs: 170 * MINUTE,
      avgMs: 8.1 * MINUTE,
      maxMs: 19 * MINUTE,
      workedMs: 150 * MINUTE,
    },
    {
      caller: 'lead',
      callee: 'qa',
      calls: 8,
      failedCalls: 1,
      totalMs: 58 * MINUTE,
      avgMs: 7.3 * MINUTE,
      maxMs: 11 * MINUTE,
      workedMs: null,
    },
  ],
  population: null,
  pullRequestsAfterDone: [
    {
      version: 5,
      current: true,
      pullRequests: 6,
      measured: 5,
      perPullRequest: {
        botThreads: 2.4,
        humanThreads: 0.8,
        pushes: 3.2,
        failedChecks: 1.2,
      },
    },
    {
      version: 4,
      current: false,
      pullRequests: 3,
      measured: 3,
      perPullRequest: {
        botThreads: 4,
        humanThreads: 1.3,
        pushes: 4.7,
        failedChecks: 2,
      },
    },
    {
      version: null,
      current: false,
      pullRequests: 2,
      measured: 0,
      perPullRequest: null,
    },
  ],
};

/** Every run the team has: the 8 sampled above are among its 216. */
export const TEAM_POPULATION: TeamPopulationView = {
  runs: 216,
  perRun: {
    costUsd: 4.6,
    pricedRuns: 216,
    workedMs: 58 * MINUTE,
    timedRuns: 216,
    turns: 26.6,
  },
};

export const SAMPLED_TEAM_STATS: TeamStatsView = {
  ...TEAM_STATS,
  population: TEAM_POPULATION,
};

export const EXTERNAL_ITEM = recommendation('X-1', {
  kind: 'check',
  location: '/Users/dev/Projects/billing-service',
  title: 'Run the billing service’s own check before its release',
  change:
    'WHEN a change touches billing-service/src/invoices → run `pnpm full-check` in that repository before asking for review',
  minutesSaved: 5,
  costSavedUsd: null,
  outcome: 'The release check runs where the change is made',
  confidence: 3,
  risk: 'low',
  riskNote: 'none — it names a command that repository already has',
});

export const HOTSPOTS: RecommendationHotspotView[] = [
  {
    title: 'The two reviews run one after the other',
    node: 'reviewer',
    why: 'The lead waits for reviewer-a before it calls reviewer-b, though neither reads the other: 22 of the 34 minutes the reviewer holds each run are spent queued behind its own first pass.',
    items: ['W-1', 'R-1'],
  },
  {
    title: 'QA runs on the largest model for a checklist',
    node: 'qa',
    why: 'QA only runs the test command and reads its output, yet every turn runs on opus — a fifth of the price would buy the same 8 passes.',
    items: ['W-2'],
  },
];

export const MEMBERS: MemberAssessmentView[] = [
  {
    member: 'reviewer',
    usefulness: 4,
    quality: 3,
    verdict: 'tune',
    summary:
      'Its reviews catch real defects (2 of 3 blocking comments led to fixes), but it re-reads the whole diff each round: 34m and $1.80 per run, 53% of the agents’ time.',
    evidence: [
      {
        runId: 'run-2',
        seq: 1488,
        ts: null,
        nodeId: 'reviewer',
        quote: 'Reading the full diff again before the second pass',
      },
    ],
    items: ['W-1'],
  },
  {
    member: 'qa',
    usefulness: 3,
    quality: 4,
    verdict: 'reconfigure',
    summary:
      'Runs the test command and reports it faithfully, but on opus for a checklist: 8 passes at $0.06 each.',
    evidence: [
      {
        runId: 'run-1',
        seq: 902,
        ts: null,
        nodeId: 'qa',
        quote: 'All 412 tests pass',
      },
    ],
    items: ['W-2'],
  },
  {
    member: 'builder',
    usefulness: 5,
    quality: 4,
    verdict: 'keep',
    summary:
      'Carries every run: its patches merged after one review round in 5 of 6 runs.',
    evidence: [
      {
        runId: 'run-2',
        seq: 1200,
        ts: null,
        nodeId: 'builder',
        quote: 'Patch applied, tests green',
      },
    ],
    items: [],
  },
];
export const INSTRUCTION_REVIEW: InstructionReviewView = {
  checked:
    'Compared every shared block and each member’s own instructions: one rule is written twice and two rules on who merges contradict each other.',
  scope: { fields: 24, members: 3, chars: 12_300, approxTokens: 3075 },
};

const size = (chars: number) => ({
  chars,
  approxTokens: Math.round(chars / 4),
});

/** A duplicate the team's text alone shows: no run cost, one copy removed. */
export const DUPLICATE_ITEM: RecommendationView = recommendation('W-10', {
  finding: 'duplicate',
  kind: 'instructions',
  location: 'builder',
  title: 'The push rule is written twice',
  change: 'Remove the second copy of the push rule from the builder.',
  rootCause:
    'The same rule sits in a shared block and in the builder’s own instructions.',
  evidence: [],
  minutesSaved: 0,
  costSavedUsd: null,
  outcome: null,
  basis: 'the team text alone',
  risk: 'low',
  riskNote: 'the builder keeps the rule only through the shared block',
  sources: [
    {
      path: 'instructionBlocks/settings/text',
      quote: 'Never push to main; open a draft pull request.',
    },
    {
      path: 'members/builder/instructions',
      quote: 'Do not push to main. Open a draft pull request.',
    },
  ],
  changes: [
    {
      path: 'members/builder/instructions',
      before:
        'Build the change.\nDo not push to main. Open a draft pull request.\nReport what you did.',
      after: 'Build the change.\nReport what you did.',
    },
  ],
  textChange: {
    team: { before: size(12_300), after: size(11_060) },
    members: [{ memberId: 'builder', before: size(5200), after: size(3960) }],
  },
});

export const WORDY_ITEM: RecommendationView = recommendation('W-12', {
  finding: 'verbose',
  kind: 'instructions',
  location: 'reviewer',
  title: 'The reviewer’s opening paragraph says nothing',
  change: 'Cut the opening paragraph.',
  evidence: [],
  minutesSaved: 0,
  costSavedUsd: null,
  outcome: null,
  basis: 'the team text alone',
  sources: [
    {
      path: 'members/reviewer/instructions',
      quote: 'You are a very careful reviewer who always does a great job.',
    },
  ],
  changes: [
    {
      path: 'members/reviewer/instructions',
      before:
        'You are a very careful reviewer who always does a great job.\nRead the diff.',
      after: 'Read the diff.',
    },
  ],
  textChange: {
    team: { before: size(12_300), after: size(12_238) },
    members: [{ memberId: 'reviewer', before: size(3100), after: size(3038) }],
  },
});

/** Two rules that cannot both be followed, with two ways out. */
export const CONTRADICTION_ITEM: RecommendationView = recommendation('W-11', {
  finding: 'contradiction',
  kind: 'instructions',
  location: 'reviewer',
  title: 'Two rules on who merges',
  change: 'Pick who merges.',
  rootCause: 'The stage and the reviewer’s instructions name different people.',
  evidence: [],
  minutesSaved: 0,
  costSavedUsd: null,
  outcome: null,
  basis: 'the team text alone',
  riskNote: 'a pull request waits for someone who will not merge it',
  sources: [
    {
      path: 'stages/review/howToWork',
      quote: 'The user merges every pull request.',
    },
    {
      path: 'members/reviewer/instructions',
      quote: 'Merge the pull request once it passes.',
    },
  ],
  options: [
    {
      id: 'a',
      label: 'Only the user merges',
      consequence:
        'The reviewer stops after its verdict; pull requests wait for you.',
      changes: [
        {
          path: 'members/reviewer/instructions',
          before: 'Merge the pull request once it passes.',
          after: 'Report your verdict and leave the merge to the user.',
        },
      ],
      textChange: {
        team: { before: size(12_300), after: size(12_312) },
        members: [
          { memberId: 'reviewer', before: size(3100), after: size(3112) },
        ],
      },
    },
    {
      id: 'b',
      label: 'The reviewer merges what passes',
      consequence: 'Passing pull requests land without you.',
      changes: [
        {
          path: 'stages/review/howToWork',
          before: 'The user merges every pull request.',
          after: null,
        },
      ],
      textChange: {
        team: { before: size(12_300), after: size(12_265) },
        members: [
          { memberId: 'reviewer', before: size(3100), after: size(3065) },
          { memberId: 'builder', before: size(5200), after: size(5165) },
        ],
      },
    },
  ],
});

export const INSTRUCTION_ITEMS: RecommendationView[] = [
  DUPLICATE_ITEM,
  CONTRADICTION_ITEM,
  WORDY_ITEM,
];
