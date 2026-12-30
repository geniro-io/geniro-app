import type { EntityManager } from '@mikro-orm/sqlite';

import { writeAnalysedRuns } from '../../v1/agents/utils/analysed-runs';
import { Run } from '../../v1/runs/entity/run.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { TeamRecommendation } from '../../v1/stats/entity/team-recommendation.entity';
import { UsageActivity } from '../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import type { RunOutcomeLedgerRow } from '../../v1/stats/stats.types';
import { filedRecommendationsOf } from '../../v1/stats/utils/recommendation-ledger';
import type { Team } from '../../v1/teams/teams.types';
import {
  add,
  clearTeamHistory,
  insertRows,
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
  suggestions: readonly SeededSuggestion[];
  /** The ids applied at once; none leaves the card waiting. */
  applied: readonly string[];
  /** Its chat was deleted: only the ledger remembers it. */
  gone?: true;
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
  analysis: SeededAnalysis,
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
    items: analysis.suggestions.map(({ id, title, expected }) => ({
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
    name: string;
    cwd: string;
    now: number;
    readRuns: string[];
  },
): void {
  const { slug, cwd, now, readRuns } = context;
  const at = dayAt(analysis.daysAgo, analysis.hour, now);
  const id = `${IMPROVEMENTS_PREFIX}analysis-${analysis.key}`;
  const chatRunId = fixtureId(id);
  const card = cardOf(analysis, readRuns[0]!);
  const items: SeedItem[] = [
    say(
      `Analyze the last ${readRuns.length} chats of this team and suggest improvements.`,
    ),
    reply('Here is where the time and money went, and what to change.'),
    { kind: 'recommendations', payload: card },
  ];
  const cardSeq = items.length;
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
  items.push(turnComplete());
  if (!analysis.gone) {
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
    });
  }
  const filed = filedRecommendationsOf(
    { chatRunId, slug, chatKind: 'analysis' },
    { seq: cardSeq, createdAt: at, payload: card },
    null,
  );
  if (filed === null) {
    throw new Error(`the seeded card of ${id} does not read as a card`);
  }
  for (const item of filed) {
    const applied = analysis.applied.includes(item.itemId);
    add(rows, TeamRecommendation, {
      ...item,
      selectedAt: applied ? at : null,
      outcome: applied ? 'applied' : null,
      outcomeAt: applied ? at : null,
      outcomeSeq: applied ? cardSeq + 2 : null,
    });
  }
}

/** Pull requests with a story of their own, each in a chat of its own. */
function specialPullRequests(rows: Rows, slug: string, now: number): void {
  const chat = (
    key: string,
    daysAgo: number,
    outcomes: readonly {
      pr: number;
      after: number;
      acceptance: RunOutcomeLedgerRow['acceptance'];
      rounds: number;
    }[],
  ): void => {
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
      costUsd: 2.4,
      inputTokens: 9_000,
      outputTokens: 700,
      durationMs: 600_000,
      numTurns: 1,
    });
    for (const [
      index,
      { pr, after, acceptance, rounds },
    ] of outcomes.entries()) {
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
 * Two months of a team for its Improvements page: what its chats, all gone, left
 * in the ledgers, four days suggestions were applied on and an analysis whose
 * card still waits. Written again, it replaces its own rows and no other.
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
  teamHistoryRows(rows, history, now);
  specialPullRequests(rows, slug, now);
  for (const analysis of ANALYSES) {
    writeAnalysis(em, rows, analysis, { ...spec, name: team.name, now });
  }
  await em.flush();
  await insertRows(em, rows);
}
