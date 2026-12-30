import type { EntityManager, EntityName } from '@mikro-orm/sqlite';

import type {
  RunOutcomeAcceptance,
  ThreadOutcomeKind,
} from '../../v1/agents/chat.types';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { MemberAssessmentRecord } from '../../v1/stats/entity/member-assessment.entity';
import { MemberCommit } from '../../v1/stats/entity/member-commit.entity';
import { TeamVersion } from '../../v1/stats/entity/team-version.entity';
import { ToolCallEvent } from '../../v1/stats/entity/tool-call-event.entity';
import { UsageActivity } from '../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import { type Team, TeamSchema } from '../../v1/teams/teams.types';
import {
  canonicalGraphJson,
  canonicalGraphOf,
  teamVersionOf,
} from '../../v1/teams/utils/team-version';
import { fixtureId } from './ui-fixtures.seeder';

export const RESULTS_TEAM_ID = 'stand-atlas-team';

/** Who does how much: spend per reply in dollars, minutes per reply, replies per chat. */
export interface SeededWorker {
  member: string;
  agent: AgentKind;
  cost: number;
  minutes: number;
  replies: number;
}

/** What {@link writeTeamResults} writes the history of. */
export interface TeamHistorySeed {
  slug: string;
  runPrefix: string;
  /** The team's first chat, in days before now. */
  days: number;
  /** When the app began to count pull requests and goals, and when commits. */
  outcomesDays: number;
  commitsDays: number | null;
  lead: string;
  workers: (daysAgo: number) => readonly SeededWorker[];
  tools: readonly (readonly [string, string | null, number])[];
  /** The team as it was from so many days ago on, oldest first. */
  versions: readonly { since: number; team: Team }[];
  /** Of the accepted pull requests, the part sent back first. */
  sentBack: number;
  /** A stage since removed was still worked before this many days ago. */
  formerStageBefore: number | null;
}

const { Claude, Codex } = AgentKind;

export const RESULTS_TEAM = TeamSchema.parse({
  name: 'Atlas Team',
  description: 'Plans, builds, reviews and ships a change from one message.',
  members: [
    ['ada', 'Ada · Lead', 'Leads the job and reports to you', Claude],
    ['linus', 'Linus · Engineer', 'Builds the change', Claude],
    ['grace', 'Grace · Reviewer', 'Reviews every change', Codex],
    ['margaret', 'Margaret · Tests', 'Writes and runs the tests', Claude],
    ['alan', 'Alan · Research', 'Finds facts and causes', Claude],
  ].map(([id, name, role, agent]) => ({
    id,
    name,
    role,
    agent,
    approval: 'auto',
  })),
  triggers: [{ kind: 'first-message', member: 'ada' }],
  instructionBlocks: [],
  stages: [
    {
      id: 'plan',
      title: 'Plan',
      goal: 'The plan is agreed.',
      responsible: ['alan'],
      next: ['build'],
    },
    {
      id: 'build',
      title: 'Build',
      goal: 'The change is done.',
      responsible: ['linus'],
      next: ['review'],
    },
    {
      id: 'review',
      title: 'Review',
      goal: 'No open findings.',
      responsible: ['grace'],
      next: ['ship'],
    },
    {
      id: 'ship',
      title: 'Ship',
      goal: 'It is merged.',
      responsible: ['ada'],
    },
  ],
});

const WORK: readonly SeededWorker[] = [
  { member: 'ada', agent: Claude, cost: 0.03, minutes: 1, replies: 9 },
  { member: 'linus', agent: Claude, cost: 0.42, minutes: 8, replies: 3 },
  { member: 'grace', agent: Codex, cost: 0.36, minutes: 4, replies: 2 },
  { member: 'margaret', agent: Claude, cost: 0.17, minutes: 7, replies: 2 },
  { member: 'alan', agent: Claude, cost: 0.38, minutes: 5, replies: 1 },
];

/** An agent that was on the team in its first month, and is not any more. */
const FORMER: SeededWorker = {
  member: 'edsger',
  agent: Claude,
  cost: 0.2,
  minutes: 3,
  replies: 2,
};

const STAGE_MINUTES = { plan: 14, build: 64, review: 22, ship: 9 };

const TOOLS: readonly (readonly [string, string | null, number])[] = [
  ['Read', null, 34],
  ['Bash', null, 27],
  ['Edit', null, 16],
  ['codegraph_explore', 'codegraph', 6],
  ['call_agent', 'geniro', 4],
];

/** Past 92 days a whole history is drawn by weeks. */
const RESULTS_DAYS = 115;

const RESULTS_HISTORY: TeamHistorySeed = {
  slug: RESULTS_TEAM_ID,
  runPrefix: fixtureId('stand-team-results-'),
  days: RESULTS_DAYS,
  outcomesDays: 64,
  commitsDays: 9,
  lead: 'ada',
  workers: (daysAgo) =>
    daysAgo > RESULTS_DAYS - 30 ? [...WORK, FORMER] : WORK,
  tools: TOOLS,
  versions: [{ since: RESULTS_DAYS, team: RESULTS_TEAM }],
  sentBack: 0.1,
  formerStageBefore: 44,
};

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

export type Rows = Map<new () => object, object[]>;

export function add<Row extends object>(
  rows: Rows,
  entity: new () => Row,
  fields: Partial<Row>,
): void {
  const own = rows.get(entity) ?? [];
  own.push(Object.assign(new entity(), fields));
  rows.set(entity, own);
}

export async function insertRows(em: EntityManager, rows: Rows): Promise<void> {
  for (const [entity, own] of rows) {
    for (let at = 0; at < own.length; at += 200) {
      await em.insertMany(entity, own.slice(at, at + 200));
    }
  }
}

/** Takes away what an earlier seed left in the ledgers under this prefix, and nothing else. */
export async function clearTeamHistory(
  em: EntityManager,
  { runPrefix }: Pick<TeamHistorySeed, 'runPrefix'>,
): Promise<void> {
  const ownRuns = { runId: { $like: `${runPrefix}%` } };
  const keptByRun: EntityName<{ runId: string }>[] = [
    UsageEvent,
    UsageActivity,
    ToolCallEvent,
    Goal,
    MemberCommit,
  ];
  for (const entity of keptByRun) {
    await em.nativeDelete(entity, ownRuns);
  }
}

/** Records the versions the history ran; one the registry already holds, whoever recorded it, stays as it is. */
export async function recordTeamVersions(
  em: EntityManager,
  { slug, versions }: Pick<TeamHistorySeed, 'slug' | 'versions'>,
  now: number,
): Promise<void> {
  await em.upsertMany(
    TeamVersion,
    versions.map(({ since, team }) => ({
      slug,
      version: teamVersionOf(team),
      graph: canonicalGraphJson(canonicalGraphOf(team)),
      firstSeenAt: new Date(now - since * 86_400_000),
      createdAt: new Date(now),
      updatedAt: new Date(now),
    })),
    { onConflictAction: 'ignore', disableIdentityMap: true },
  );
}

/**
 * The history of one team whose chats are gone: what its ledgers kept of every
 * chat over its days, as the live writers write it; answers how many chats it
 * wrote. Written after {@link clearTeamHistory}, it replaces its own rows and no other.
 */
export function teamHistoryRows(
  rows: Rows,
  history: TeamHistorySeed,
  now: number,
): number {
  const { runPrefix, days } = history;
  const random = randomFrom(20_261_230);
  const versions = history.versions.map(({ since, team }) => ({
    since,
    version: teamVersionOf(team),
  }));
  let run = 0;
  for (let daysAgo = days; daysAgo >= 0; daysAgo -= 1) {
    const day = new Date(now);
    day.setDate(day.getDate() - daysAgo);
    day.setHours(9, 0, 0, 0);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const chats = weekend
      ? Math.floor(random() * 3)
      : 3 + Math.floor(random() * 5);
    for (let chat = 0; chat < chats; chat += 1) {
      run += 1;
      const startedAt = day.getTime() + chat * 71 * 60_000;
      if (startedAt < now) {
        writeChat(rows, random, history, {
          runId: `${runPrefix}${run}`,
          number: run,
          startedAt,
          daysAgo,
          now,
          version: versions.findLast(({ since }) => daysAgo <= since)!.version,
        });
      }
    }
  }
  return run;
}

/** The Atlas team's history, for the Results page. */
export async function writeTeamResults(em: EntityManager): Promise<void> {
  const { runPrefix } = RESULTS_HISTORY;
  await clearTeamHistory(em, RESULTS_HISTORY);
  await em.nativeDelete(MemberAssessmentRecord, { slug: RESULTS_TEAM_ID });
  const now = Date.now();
  const rows: Rows = new Map();
  await recordTeamVersions(em, RESULTS_HISTORY, now);
  const run = teamHistoryRows(rows, RESULTS_HISTORY, now);
  for (const [index, member] of RESULTS_TEAM.members.entries()) {
    add(rows, MemberAssessmentRecord, {
      slug: RESULTS_TEAM_ID,
      chatRunId: `${runPrefix}analysis`,
      chatKind: 'analysis',
      cardSeq: 12,
      filedAt: new Date(now - 4 * 86_400_000),
      runs: 8,
      runIds: JSON.stringify([`${runPrefix}${run - 9}`]),
      memberId: member.id,
      usefulness: 4,
      quality: [4, 4, 4, 3, 5][index] ?? 4,
      verdict: 'keep',
      summary: 'Does its part of the job and hands it over with evidence.',
      evidence: '[]',
      items: '[]',
      judgeAgent: Codex,
    });
  }
  await insertRows(em, rows);
}

function writeChat(
  rows: Rows,
  random: () => number,
  history: TeamHistorySeed,
  chat: {
    runId: string;
    number: number;
    startedAt: number;
    daysAgo: number;
    now: number;
    version: string;
  },
): void {
  const { runId, number, startedAt, daysAgo, now } = chat;
  const { lead, tools, sentBack: sentBackShare } = history;
  const measured = daysAgo <= history.outcomesDays;
  const size = 0.4 + random() * 1.4 * (daysAgo < 12 ? 1.7 : 1);
  let seq = 0;
  let at = startedAt;
  const inTeam = { runId, teamSlug: history.slug };
  const activity = (key: string, fields: Partial<UsageActivity>): void =>
    add(rows, UsageActivity, {
      ...inTeam,
      dedupKey: `${key}:${runId}:${seq}`,
      occurredAt: new Date(at),
      sourceSeq: seq,
      ...fields,
    });

  add(rows, UsageActivity, {
    ...inTeam,
    kind: 'thread',
    dedupKey: `thread:${runId}`,
    occurredAt: new Date(startedAt),
    teamVersion: chat.version,
    teamVersionInferred: false,
    metricsLedger: measured ? true : null,
  });

  const workers = history.workers(daysAgo);
  for (const worker of workers) {
    if (worker.member !== lead && random() < 0.15) {
      continue;
    }
    const replies = Math.max(1, Math.round(worker.replies * size));
    let callMs = 0;
    let callUsd = 0;
    for (let reply = 0; reply < replies; reply += 1) {
      const durationMs = Math.round(
        worker.minutes * 60_000 * (0.5 + random()) * size,
      );
      const costUsd = worker.cost * (0.5 + random()) * size;
      callMs += durationMs;
      callUsd += costUsd;
      seq += 1;
      at = Math.min(now - 1_000, at + durationMs / 3);
      add(rows, UsageEvent, {
        runId,
        memberId: worker.member,
        seq,
        occurredAt: new Date(at),
        agentKind: worker.agent,
        costUsd,
        estimatedCostUsd: worker.agent === Codex ? costUsd : null,
        inputTokens: 9_000,
        outputTokens: 700,
        durationMs,
        numTurns: 1,
      });
    }
    if (measured && worker.member !== lead) {
      seq += 1;
      activity('call', {
        kind: 'call',
        memberId: random() < 0.2 && worker.member !== 'linus' ? 'linus' : lead,
        peerMemberId: worker.member,
        durationMs: callMs,
        costUsd: callUsd,
        turns: replies,
        ok: random() > 0.03,
      });
    }
  }
  if (!measured) {
    return;
  }

  for (const [stageId, minutes] of Object.entries(STAGE_MINUTES)) {
    const move = (action: 'complete' | 'reopen'): void => {
      seq += 1;
      activity('stage', {
        kind: 'stage',
        memberId: lead,
        stageId,
        stageAction: action,
        durationMs:
          action === 'complete'
            ? Math.round(minutes * 60_000 * (0.6 + random() * 0.8))
            : null,
      });
    };
    move('complete');
    if (random() < (stageId === 'build' ? 0.28 : 0.05)) {
      move('reopen');
      move('complete');
    }
  }
  if (
    history.formerStageBefore !== null &&
    daysAgo > history.formerStageBefore
  ) {
    seq += 1;
    activity('stage', {
      kind: 'stage',
      memberId: lead,
      stageId: 'handover',
      stageAction: 'complete',
      durationMs: 3 * 3_600_000,
    });
  }

  for (const [tool, mcpServer, calls] of tools) {
    for (let call = 0; call < calls; call += 1) {
      seq += 1;
      add(rows, ToolCallEvent, {
        ...inTeam,
        seq,
        occurredAt: new Date(at),
        memberId: WORK[call % WORK.length]!.member,
        agentKind: Claude,
        tool,
        mcpServer,
        ok: random() > 0.06,
        durationMs: Math.round(200 + random() * 4_000),
      });
    }
  }

  const goals = 2 + Math.floor(random() * 4);
  for (let goal = 1; goal <= goals; goal += 1) {
    const draw = random();
    add(rows, Goal, {
      ...inTeam,
      number: goal,
      memberId: lead,
      text: 'Ship the change with its tests',
      source: 'agent',
      status: draw < 0.92 ? 'achieved' : draw < 0.98 ? 'open' : 'not_achieved',
      createdAt: new Date(startedAt),
      updatedAt: new Date(startedAt),
    });
  }

  if (random() < 0.94) {
    const draw = random();
    const outcomeKind: ThreadOutcomeKind =
      draw < 0.9 ? 'success' : draw < 0.98 ? 'partial' : 'failed';
    activity('thread-outcome', { kind: 'thread_outcome', outcomeKind });
  }

  const pullRequests = random() < 0.25 ? 0 : 1 + Math.floor(random() * 2);
  for (let pr = 0; pr < pullRequests; pr += 1) {
    const draw = random();
    const acceptance: RunOutcomeAcceptance =
      daysAgo < 5 && draw < 0.4
        ? 'not_yet'
        : draw < 0.66
          ? 'accepted'
          : draw < 0.975
            ? 'not_needed'
            : 'changes_requested';
    const sentBack =
      acceptance === 'changes_requested' ||
      (acceptance === 'accepted' && random() < sentBackShare);
    seq += 1;
    activity('outcome', {
      kind: 'run_outcome',
      prOwner: 'acme',
      prRepo: 'atlas',
      prNumber: number * 2 + pr,
      prUrl: `https://github.com/acme/atlas/pull/${number * 2 + pr}`,
      outcomeDraft: false,
      outcomeReviewRounds: 1,
      outcomeAcceptance: acceptance,
      outcomeQuestionsAsked: 1,
      outcomeChangesRequestedRounds: sentBack ? 1 : 0,
    });
  }

  if (history.commitsDays !== null && daysAgo <= history.commitsDays) {
    for (let commit = 0; commit < 4; commit += 1) {
      add(rows, MemberCommit, {
        ...inTeam,
        memberId: commit === 3 ? 'margaret' : 'linus',
        sha: `${number}${commit}`.padStart(40, '0'),
        committedAt: new Date(at),
      });
    }
  }
}
