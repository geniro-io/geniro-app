import type { EntityManager } from '@mikro-orm/sqlite';

import { writeAnalysedRuns } from '../../v1/agents/utils/analysed-runs';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { TeamRecommendation } from '../../v1/stats/entity/team-recommendation.entity';
import { UsageActivity } from '../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import type { RunOutcomeLedgerRow } from '../../v1/stats/stats.types';
import { filedRecommendationsOf } from '../../v1/stats/utils/recommendation-ledger';
import type { Team } from '../../v1/teams/teams.types';
import { WORKING_RUNS_PROFILE } from './stand-epics';
import {
  add,
  clearTeamHistory,
  insertRows,
  recordTeamVersions,
  type Rows,
  type SeededWorker,
  teamHistoryRows,
  type TeamHistorySeed,
} from './stand-team-results';
import {
  fixtureId,
  reply,
  say,
  type SeedItem,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

export const IMPROVEMENTS_PREFIX = 'stand-team-improvements-';
const HISTORY_DAYS = 62;

interface SeededSuggestion {
  id: string;
  title: string;
  expected?: string;
}

interface SeededAnalysis {
  key: string;
  daysAgo: number;
  hour: number;
  /** None for one that filed no card. */
  suggestions: readonly SeededSuggestion[];
  /** The ids applied at once; none leaves the card waiting. */
  applied: readonly string[];
  /** Its chat was deleted: only the ledger remembers it. */
  gone?: true;
  /** Completed when left out. */
  status?: 'running' | 'failed';
  /** A later card of the same chat, which went on after a newer analysis filed its own. */
  later?: { daysAgo: number; hour: number; suggestion: SeededSuggestion };
}

/** Two days in a row, two presses on one day, an ordinary day, and a card that still waits. */
const ANALYSES: readonly SeededAnalysis[] = [
  {
    key: 'first',
    daysAgo: 45,
    hour: 18,
    gone: true,
    suggestions: [
      { id: 'W-1', title: 'Check the request before starting the work' },
      { id: 'W-2', title: 'Run the tests before the report' },
      { id: 'W-3', title: 'Name the branch in every report' },
    ],
    applied: ['W-1', 'W-2'],
  },
  {
    key: 'second',
    daysAgo: 44,
    hour: 18,
    suggestions: [
      { id: 'W-1', title: 'Answer with the file and the line' },
      { id: 'W-2', title: 'One question card, not three' },
    ],
    applied: ['W-1', 'W-2'],
  },
  {
    key: 'third',
    daysAgo: 28,
    hour: 11,
    suggestions: [
      {
        id: 'W-1',
        title: 'Open the changed screen before asking for a review',
      },
      { id: 'W-2', title: 'Shorter build notes' },
      { id: 'X-1', title: 'Say in the README how to run one test' },
      { id: 'X-2', title: 'Add a script that seeds the test database' },
    ],
    applied: ['W-1', 'W-2', 'X-1', 'X-2'],
  },
  {
    key: 'fourth',
    daysAgo: 28,
    hour: 16,
    suggestions: [
      { id: 'W-1', title: 'Say what was not checked' },
      { id: 'W-2', title: 'Ask before a second review round' },
      { id: 'W-3', title: 'Keep the plan under one page' },
    ],
    applied: ['W-1', 'W-2'],
  },
  {
    key: 'fifth',
    daysAgo: 14,
    hour: 12,
    suggestions: [
      {
        id: 'W-1',
        title:
          'Read the pull request’s own comments and the failed checks before touching the code again',
      },
      { id: 'W-2', title: 'Move the release steps to a stage of their own' },
      { id: 'W-3', title: 'Stop repeating the task in the first reply' },
      { id: 'W-4', title: 'Use the light model for renames' },
    ],
    applied: ['W-1', 'W-2', 'W-3'],
  },
  {
    key: 'newest',
    daysAgo: 3,
    hour: 10,
    suggestions: [
      {
        id: 'W-1',
        title: 'Test the empty state too',
        expected: 'Fewer pull requests sent back',
      },
      {
        id: 'K-1',
        title:
          'Move the steps for cutting a release, checking the signed build and announcing it in the channel to a knowledge document everyone on the team reads',
        expected: 'About $0.40 less a chat',
      },
      {
        id: 'W-2',
        title: 'Say when Build may be opened again',
        expected: 'About 6 min less a chat',
      },
    ],
    applied: [],
  },
];

const EARLIER: SeededAnalysis = {
  key: 'earlier',
  daysAgo: 9,
  hour: 10,
  suggestions: [{ id: 'W-1', title: 'Shorter build notes' }],
  applied: [],
};

/** A team for each state of its analyses {@link ANALYSES} does not show; none has a chat of its own. */
const ANALYSIS_STATES: readonly {
  slug: string;
  name: string;
  analyses: readonly SeededAnalysis[];
}[] = [
  {
    slug: 'stand-analysis-running-team',
    name: 'Analysis running',
    analyses: [
      EARLIER,
      {
        key: 'newer',
        daysAgo: 0,
        hour: 0,
        suggestions: [],
        applied: [],
        status: 'running',
      },
    ],
  },
  {
    slug: 'stand-analysis-ended-team',
    name: 'Analysis ended without a card',
    analyses: [
      EARLIER,
      {
        key: 'newer',
        daysAgo: 2,
        hour: 10,
        suggestions: [],
        applied: [],
        status: 'failed',
      },
    ],
  },
  {
    slug: 'stand-analysis-continued-team',
    name: 'Earlier analysis continued',
    analyses: [
      {
        ...EARLIER,
        later: {
          daysAgo: 1,
          hour: 10,
          suggestion: { id: 'W-2', title: 'Filed later by the earlier one' },
        },
      },
      {
        key: 'newer',
        daysAgo: 4,
        hour: 10,
        suggestions: [
          { id: 'W-1', title: 'Still waits on the newest analysis' },
        ],
        applied: [],
      },
    ],
  },
];

const MEASURES_TEAM_ID = 'stand-measures-team';

/** The teams beside the one of {@link writeTeamImprovements} the scenario puts in the library. */
export function improvementTeams(team: Team): { slug: string; team: Team }[] {
  return [
    { slug: MEASURES_TEAM_ID, name: 'Measures by hand' },
    ...ANALYSIS_STATES,
  ].map(({ slug, name }) => ({ slug, team: { ...team, name } }));
}

const TARGETS: Record<string, string> = {
  W: 'team',
  K: 'knowledge',
  X: 'external',
};

const LEAD: SeededWorker = {
  member: 'lead',
  agent: AgentKind.Claude,
  cost: 0.42,
  minutes: 8,
  replies: 5,
};

function dayAt(daysAgo: number, hour: number, now: number): Date {
  const at = new Date(now);
  at.setDate(at.getDate() - daysAgo);
  at.setHours(hour, 0, 0, 0);
  return at;
}

/** The team as it was: its lead's role is reworded with every change of the team. */
function versionsOf(team: Team): TeamHistorySeed['versions'] {
  return [HISTORY_DAYS, 44, 33, 28, 21, 14, 9].map((since, index, all) => ({
    since,
    team:
      index === all.length - 1
        ? team
        : {
            ...team,
            members: team.members.map((member) => ({
              ...member,
              role: `${member.role} (${index + 1})`,
            })),
          },
  }));
}

function cardOf(
  suggestions: readonly SeededSuggestion[],
  sourceRunId: string,
): Record<string, unknown> {
  return {
    sourceRunId,
    sourceKind: 'team',
    summary: 'Where the time went, and what to change so it goes there less.',
    timing: null,
    teamStats: null,
    hotspots: [],
    members: [],
    items: suggestions.map(({ id, title, expected }) => ({
      id,
      target: TARGETS[id[0]!],
      territory: 'process',
      kind: id.startsWith('K') ? 'add' : 'instructions',
      location: id.startsWith('K') ? 'new' : 'lead',
      title,
      change: title,
      ...(id.startsWith('K')
        ? { document: { place: 'global', title: 'Cutting a release' } }
        : {}),
      evidence: [{ runId: sourceRunId, seq: 2, quote: 'Done.' }],
      rootCause: 'The same step was done twice in several chats.',
      impact: {
        minutesSaved: 6,
        costSavedUsd: null,
        basis: 'Seen in most of the chats read.',
        confidence: 4,
        ...(expected === undefined ? {} : { outcome: expected }),
      },
      risk: { level: 'low', note: 'Changes only what the lead is told.' },
    })),
  };
}

/** One analysis: its chat, unless it is gone, and its rows in the ledger as the boot sweep would file them. */
function writeAnalysis(
  em: EntityManager,
  rows: Rows,
  analysis: SeededAnalysis,
  context: {
    slug: string;
    /** Sets its chats apart from another team's. */
    key: string;
    name: string;
    cwd: string;
    now: number;
    readRuns: string[];
  },
): void {
  const { slug, cwd, now, readRuns } = context;
  const at = dayAt(analysis.daysAgo, analysis.hour, now);
  const id = `${IMPROVEMENTS_PREFIX}${context.key}analysis-${analysis.key}`;
  const chatRunId = fixtureId(id);
  const items: SeedItem[] = [
    say(
      `Analyze the last ${readRuns.length} chats of this team and suggest improvements.`,
    ),
    reply('Here is where the time and money went, and what to change.'),
  ];
  /** Adds a card to the chat and files it, its applied items marked by the row two after it. */
  const file = (
    suggestions: readonly SeededSuggestion[],
    filedAt: Date,
    applied: readonly string[],
  ): number => {
    const card = cardOf(suggestions, readRuns[0]!);
    items.push({ kind: 'recommendations', payload: card });
    const cardSeq = items.length;
    const filed = filedRecommendationsOf(
      { chatRunId, slug, chatKind: 'analysis' },
      { seq: cardSeq, createdAt: filedAt, payload: card },
      null,
    );
    if (filed === null) {
      throw new Error(`the seeded card of ${id} does not read as a card`);
    }
    for (const item of filed) {
      const marked = applied.includes(item.itemId)
        ? {
            selectedAt: filedAt,
            outcome: 'applied' as const,
            outcomeAt: filedAt,
            outcomeSeq: cardSeq + 2,
          }
        : {};
      add(rows, TeamRecommendation, { ...item, ...marked });
    }
    return cardSeq;
  };
  if (analysis.suggestions.length > 0) {
    const cardSeq = file(analysis.suggestions, at, analysis.applied);
    if (analysis.applied.length > 0) {
      items.push(
        {
          kind: 'message',
          role: 'user',
          payload: {
            text: `Apply ${analysis.applied.join(', ')}.`,
            apply: { cardSeq, ids: analysis.applied },
          },
        },
        {
          kind: 'recommendation_outcome',
          payload: {
            cardSeq,
            outcomes: analysis.applied.map((item) => ({
              id: item,
              status: 'applied',
            })),
          },
        },
        reply('Applied. The team file is saved, and the old one is backed up.'),
      );
    }
  }
  if (analysis.later !== undefined) {
    const { daysAgo, hour, suggestion } = analysis.later;
    items.push(say('Look at the chats of the last week too.'));
    file([suggestion], dayAt(daysAgo, hour, now), []);
  }
  if (analysis.status === undefined) {
    items.push(turnComplete());
  }
  if (analysis.gone) {
    return;
  }
  writeChat(em, {
    id,
    title: `Analysis: ${context.name}`,
    minutesAgo: (now - at.getTime()) / 60_000,
    cwd,
    items,
  });
  Object.assign(em.getUnitOfWork().getById(Run, chatRunId)!, {
    analysisTeamSlug: slug,
    analysisRuns: writeAnalysedRuns(
      readRuns.map((runId) => ({ runId, snapshotSeq: 3, working: false })),
    ),
    ...(analysis.status === undefined ? {} : { status: analysis.status }),
    ...(analysis.status === 'running'
      ? { profileId: WORKING_RUNS_PROFILE }
      : {}),
  });
}

/** A chat opened by Edit by chatting, whose team name leads to the team's own page. */
function writeBuilderChat(
  em: EntityManager,
  { slug, team, cwd }: { slug: string; team: Team; cwd: string },
): void {
  const id = `${IMPROVEMENTS_PREFIX}builder`;
  writeChat(em, {
    id,
    title: `Edit team: ${team.name}`,
    minutesAgo: 6 * 24 * 60,
    cwd,
    items: [
      say('Ask the lead to name the branch in every report.'),
      reply('Done: the lead’s role says so now.'),
      turnComplete(),
    ],
  });
  Object.assign(em.getUnitOfWork().getById(Run, fixtureId(id))!, {
    editsTeamSlug: slug,
  });
}

interface LedgerChat {
  slug: string;
  key: string;
  daysAgo: number;
  /** Null for a chat whose price is not known. */
  costUsd: number | null;
  outcomes: readonly {
    pr: number;
    /** Hours after the chat began. */
    after: number;
    acceptance: RunOutcomeLedgerRow['acceptance'];
    rounds: number;
  }[];
}

/** What a deleted chat of one reply left in the ledgers; answers what its further rows name. */
function ledgerChat(
  rows: Rows,
  { slug, key, daysAgo, costUsd, outcomes }: LedgerChat,
  now: number,
): { runId: string; teamSlug: string } {
  const runId = `${fixtureId(IMPROVEMENTS_PREFIX)}${key}`;
  const at = dayAt(daysAgo, 11, now);
  const hours = (count: number): Date =>
    new Date(Math.min(at.getTime() + count * 3_600_000, now - 1_000));
  const inTeam = { runId, teamSlug: slug };
  add(rows, UsageActivity, {
    ...inTeam,
    kind: 'thread',
    dedupKey: `thread:${runId}`,
    occurredAt: at,
    metricsLedger: true,
  });
  add(rows, UsageEvent, {
    runId,
    memberId: LEAD.member,
    seq: 1,
    occurredAt: at,
    agentKind: LEAD.agent,
    costUsd,
    inputTokens: 9_000,
    outputTokens: 700,
    durationMs: 600_000,
    numTurns: 1,
  });
  for (const [index, { pr, after, acceptance, rounds }] of outcomes.entries()) {
    add(rows, UsageActivity, {
      ...inTeam,
      kind: 'run_outcome',
      dedupKey: `outcome:${runId}:${index}`,
      occurredAt: hours(after),
      sourceSeq: index + 2,
      prOwner: 'acme',
      prRepo: 'atlas',
      prNumber: pr,
      prUrl: `https://github.com/acme/atlas/pull/${pr}`,
      outcomeDraft: false,
      outcomeReviewRounds: 1,
      outcomeAcceptance: acceptance,
      outcomeQuestionsAsked: 0,
      outcomeChangesRequestedRounds: rounds,
    });
  }
  return inTeam;
}

/** Pull requests with a story of their own, each in a chat of its own. */
function specialPullRequests(rows: Rows, slug: string, now: number): void {
  const chat = (
    key: string,
    daysAgo: number,
    outcomes: LedgerChat['outcomes'],
  ): void => {
    ledgerChat(rows, { slug, key, daysAgo, costUsd: 2.4, outcomes }, now);
  };
  chat('sent-back-then-accepted', 12, [
    { pr: 9001, after: 5, acceptance: 'accepted', rounds: 1 },
  ]);
  chat('shared-first', 11, [
    { pr: 9002, after: 2, acceptance: 'changes_requested', rounds: 1 },
  ]);
  chat('shared-second', 10, [
    { pr: 9002, after: 3, acceptance: 'accepted', rounds: 0 },
  ]);
  chat('sent-back-and-waiting', 6, [
    { pr: 9003, after: 2, acceptance: 'not_yet', rounds: 1 },
  ]);
  chat('just-sent-back', 1, [
    { pr: 9004, after: 2, acceptance: 'changes_requested', rounds: 1 },
  ]);
}

/**
 * A team whose four figures are small enough to count by hand, over 30 days:
 *
 * - sent back 2 of 11: of the twelve pull requests, #101 needed no acceptance
 *   in the end, by a later chat, and #102 and #103 were sent back first;
 * - reopened 3 of 15: twelve stages completed and three skipped in the
 *   completing chats, one completed and one skipped reopened a week later;
 * - $3.27, $36 over 11 accepted: #101 stays with the chat that got it accepted,
 *   #111 belongs to the later of two, and #112's chat has no price;
 * - proven 9 of 12: seven goals by a check and two by the user, against two on
 *   the agent's word and one not achieved; dropped, open and unchecked ones are out.
 */
function writeMeasures(rows: Rows, now: number): void {
  const slug = MEASURES_TEAM_ID;
  const accepted = (pr: number, after: number, rounds = 0) => ({
    pr,
    after,
    acceptance: 'accepted' as const,
    rounds,
  });
  const chat = (
    key: string,
    daysAgo: number,
    costUsd: number | null,
    outcomes: LedgerChat['outcomes'] = [],
  ) =>
    ledgerChat(
      rows,
      { slug, key: `measures-${key}`, daysAgo, costUsd, outcomes },
      now,
    );
  const built = chat(
    'built',
    12,
    30,
    Array.from({ length: 11 }, (_, index) =>
      accepted(101 + index, 1, index === 1 || index === 2 ? 1 : 0),
    ),
  );
  chat('accepted-again', 10, 6, [accepted(111, 1)]);
  chat('looked-later', 9, 4, [
    { pr: 101, after: 1, acceptance: 'not_needed', rounds: 0 },
  ]);
  chat('no-price', 9, null, [accepted(112, 1)]);

  for (let index = 0; index < 5; index += 1) {
    const inTeam = chat(`stages-${index}`, 12, 1);
    const move = (
      seq: number,
      stageId: string,
      stageAction: 'complete' | 'skip' | 'reopen',
      daysAgo: number,
    ): void =>
      add(rows, UsageActivity, {
        ...inTeam,
        kind: 'stage',
        dedupKey: `stage:${inTeam.runId}:${seq}`,
        occurredAt: dayAt(daysAgo, 12, now),
        sourceSeq: seq,
        memberId: LEAD.member,
        stageId,
        stageAction,
      });
    move(2, 'plan', index < 3 ? 'skip' : 'complete', 12);
    move(3, 'build', 'complete', 12);
    move(4, 'ship', 'complete', 12);
    if (index === 0) {
      move(5, 'plan', 'reopen', 4);
      move(6, 'build', 'reopen', 4);
    } else if (index === 1) {
      move(5, 'ship', 'reopen', 12);
    }
  }

  const checkSince = dayAt(12, 11, now);
  const goals: Partial<Goal>[] = [
    ...Array.from({ length: 7 }, () => ({ closedBy: 'geniro' as const })),
    ...Array.from({ length: 2 }, () => ({ closedBy: 'user' as const })),
    ...Array.from({ length: 2 }, () => ({ closedBy: 'agent' as const })),
    { status: 'not_achieved', closedBy: 'agent' },
    { status: 'dropped', closedBy: 'user' },
    { status: 'open' },
    { closedBy: 'agent', checkSince: null },
  ];
  for (const [index, fields] of goals.entries()) {
    add(rows, Goal, {
      ...built,
      number: index + 1,
      memberId: LEAD.member,
      text: 'Ship the change with its tests',
      source: 'agent',
      status: 'achieved',
      checkSince,
      createdAt: checkSince,
      updatedAt: checkSince,
      ...fields,
    });
  }
}

/**
 * Two months of a team for its Improvements page: what its chats, all gone, left
 * in the ledgers, four days suggestions were applied on and an analysis whose
 * card still waits. Beside it stand the teams of {@link improvementTeams}.
 * Written again, it replaces its own rows and no other.
 */
export async function writeTeamImprovements(
  em: EntityManager,
  spec: { slug: string; team: Team; cwd: string; readRuns: string[] },
): Promise<void> {
  const { slug, team } = spec;
  const now = Date.now();
  const history: TeamHistorySeed = {
    slug,
    runPrefix: fixtureId(IMPROVEMENTS_PREFIX),
    days: HISTORY_DAYS,
    outcomesDays: HISTORY_DAYS,
    commitsDays: null,
    lead: LEAD.member,
    workers: () => [LEAD],
    tools: [],
    versions: versionsOf(team),
    sentBack: 0.18,
    formerStageBefore: null,
  };
  await clearTeamHistory(em, history);
  await em.nativeDelete(TeamRecommendation, {
    chatRunId: { $like: `${history.runPrefix}%` },
  });
  const rows: Rows = new Map();
  await recordTeamVersions(em, history, now);
  teamHistoryRows(rows, history, now);
  specialPullRequests(rows, slug, now);
  for (const analysis of ANALYSES) {
    writeAnalysis(em, rows, analysis, {
      ...spec,
      key: '',
      name: team.name,
      now,
    });
  }
  writeBuilderChat(em, spec);
  writeMeasures(rows, now);
  for (const { analyses, ...state } of ANALYSIS_STATES) {
    for (const analysis of analyses) {
      writeAnalysis(em, rows, analysis, {
        ...spec,
        ...state,
        key: `${state.slug}-`,
        now,
      });
    }
  }
  await em.flush();
  await insertRows(em, rows);
}
