import type { EntityManager } from '@mikro-orm/sqlite';

import type {
  GoalSource,
  GoalStatus,
  RunGoal,
  StageChangePayload,
} from '../../v1/agents/chat.types';
import { goalIdOf } from '../../v1/agents/services/goals.service';
import { writeRunGoals } from '../../v1/agents/utils/run-goals';
import { writeRunStageProgress } from '../../v1/agents/utils/stage-progress';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { type StageMove, TeamSchema } from '../../v1/teams/teams.types';
import { foldStages } from '../../v1/teams/utils/stage-fold';
import { teamSnapshotOf } from '../../v1/teams/utils/team-snapshot';
import type {
  PullRequestRef,
  SeedItem,
  TeamRunSpec,
} from './ui-fixtures.seeder';

export const RELEASE_TEAM_ID = 'stand-release-crew';

const RELEASE_TEAM = TeamSchema.parse({
  name: 'Release crew',
  mode: 'relay',
  members: [
    {
      id: 'planner',
      name: 'Planner',
      role: 'Scopes the release and opens the plan',
      agent: 'claude',
      approval: 'auto',
    },
    {
      id: 'builder',
      name: 'Builder',
      role: 'Bumps the versions and opens the PR',
      agent: 'claude',
      approval: 'auto',
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      role: 'Checks the release candidate',
      agent: 'claude',
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'planner' }],
  instructionBlocks: [],
  stages: [
    {
      id: 'plan',
      title: 'Plan',
      goal: 'The scope and the release branch are agreed',
      responsible: ['planner'],
      next: ['build'],
    },
    {
      id: 'build',
      title: 'Build',
      goal: 'The versions are bumped and the draft PR is open',
      responsible: ['builder'],
      next: ['review'],
    },
    {
      id: 'review',
      title: 'Review',
      goal: 'The release candidate passes review',
      responsible: ['reviewer'],
      next: ['ship'],
    },
    {
      id: 'ship',
      title: 'Ship',
      goal: 'The PR is merged and tagged',
      responsible: ['planner'],
    },
  ],
});

const RELEASE_MEMBERS: TeamRunSpec['members'] = [
  { id: 'planner', agentKind: AgentKind.Claude },
  {
    id: 'builder',
    agentKind: AgentKind.Claude,
    context: { tokens: 118_000, windowTokens: 200_000, estimated: false },
  },
  { id: 'reviewer', agentKind: AgentKind.Claude, status: 'pending' },
];

interface GoalSeed {
  number: number;
  text: string;
  source: GoalSource;
  status: GoalStatus;
  evidence: string | null;
  memberId: string;
  closedSecondsAgo: number | null;
}

const CREATED_SECONDS_AGO = 2_400;

const GOALS: readonly GoalSeed[] = [
  {
    number: 1,
    text: 'The release notes cover every change merged since 2.3',
    source: 'user',
    status: 'achieved',
    evidence: 'The changelog fragment lists the 14 merged changes.',
    memberId: 'planner',
    closedSecondsAgo: 1_725,
  },
  {
    number: 2,
    text: 'Every package reads 2.4.0',
    source: 'agent',
    status: 'achieved',
    evidence: 'pnpm -r exec reports 2.4.0 in all 9 packages.',
    memberId: 'builder',
    closedSecondsAgo: 1_686,
  },
  {
    number: 3,
    text: 'The release branch is cut from main at the planned commit',
    source: 'agent',
    status: 'achieved',
    evidence: 'release/2.4 points at the commit the plan named.',
    memberId: 'builder',
    closedSecondsAgo: 1_668,
  },
  {
    number: 4,
    text: 'The release checklist is ticked on the draft PR',
    source: 'agent',
    status: 'open',
    evidence: null,
    memberId: 'builder',
    closedSecondsAgo: null,
  },
  {
    number: 5,
    text: 'The release candidate passes the smoke test and review',
    source: 'agent',
    status: 'open',
    evidence: null,
    memberId: 'reviewer',
    closedSecondsAgo: null,
  },
];

const BRANCH_QUESTION = 'seed-fixture-release-branch';
const PR_CREATE = 'toolu_seed_release_pr';
const PR_URL = 'https://github.com/geniro-io/geniro-app/pull/78';

export interface ReleaseTeamRun {
  team: TeamRunSpec;
  items: SeedItem[];
  pullRequests: PullRequestRef[];
  extra: { stageProgress: string; currentLead: string; goals: string };
}

/**
 * A team run on a four-stage relay, at stage 2: the plan is done and the
 * builder leads the build. Its goals sit in `run_goals`, which the seeder
 * writes here, and its stage moves are the rows the stage service folds.
 */
export function releaseTeamRun(
  em: EntityManager,
  runId: string,
  now: number,
): ReleaseTeamRun {
  const at = (secondsAgo: number): Date => new Date(now - secondsAgo * 1000);
  const message = (
    role: 'user' | 'assistant',
    memberId: string | null,
    secondsAgo: number,
    text: string,
  ): SeedItem => ({
    kind: 'message',
    role,
    memberId,
    secondsAgo,
    payload: { text },
  });
  const turnComplete = (memberId: string, secondsAgo: number): SeedItem => ({
    kind: 'turn_complete',
    memberId,
    secondsAgo,
    payload: { usage: { costUsd: 0.4, durationMs: 19_000 } },
  });
  const toolCall = (
    memberId: string,
    secondsAgo: number,
    id: string,
    command: string,
  ): SeedItem => ({
    kind: 'tool_call',
    memberId,
    secondsAgo,
    payload: { id, name: 'Bash', input: { command } },
  });
  const toolResult = (
    memberId: string,
    secondsAgo: number,
    id: string,
    result: string,
  ): SeedItem => ({
    kind: 'tool_result',
    memberId,
    secondsAgo,
    payload: { id, name: 'Bash', result, isError: false },
  });
  const planDone: StageChangePayload = {
    action: 'complete',
    stageId: 'plan',
    stageTitle: 'Plan',
    text: 'Scope agreed; release branch chosen.',
    rev: 1,
    by: { kind: 'agent', nodeId: 'planner' },
  };
  const handOff: StageChangePayload = {
    action: 'handoff',
    stageId: 'build',
    stageTitle: 'Build',
    text: 'Plan agreed; the builder takes the release branch.',
    rev: 2,
    by: { kind: 'system' },
    lead: 'builder',
  };
  const prResult = toolResult('builder', 1_660, PR_CREATE, PR_URL);
  const items: SeedItem[] = [
    message(
      'user',
      null,
      1_800,
      'Cut the 2.4.0 release: scope it, bump the versions, open the PR, and review it before it ships.',
    ),
    message(
      'assistant',
      'planner',
      1_790,
      'Plan: a changelog fragment, the version bump and a draft PR. One question first: where does the branch come from?',
    ),
    {
      kind: 'approval_request',
      memberId: 'planner',
      secondsAgo: 1_785,
      payload: {
        id: BRANCH_QUESTION,
        toolName: 'AskUserQuestion',
        nodeId: 'planner',
        questions: [
          {
            question: 'Cut the release from a release branch or from main?',
            header: 'Branch',
            multiSelect: false,
            options: [
              {
                label: 'Release branch',
                description: 'Keep main open for the next cycle.',
              },
              { label: 'main', description: 'Ship straight from main.' },
            ],
          },
        ],
      },
    },
    {
      kind: 'approval_verdict',
      memberId: 'planner',
      secondsAgo: 1_760,
      payload: {
        id: BRANCH_QUESTION,
        nodeId: 'planner',
        allow: true,
        answer: 'Release branch',
      },
    },
    turnComplete('planner', 1_755),
    { kind: 'stage_change', secondsAgo: 1_740, payload: planDone },
    { kind: 'stage_change', secondsAgo: 1_738, payload: handOff },
    message(
      'assistant',
      'builder',
      1_700,
      'Bumping the versions and writing the changelog fragment.',
    ),
    toolCall(
      'builder',
      1_690,
      'toolu_seed_release_bump',
      'pnpm -r exec npm version 2.4.0 --no-git-tag-version',
    ),
    toolResult(
      'builder',
      1_685,
      'toolu_seed_release_bump',
      '2.4.0 set in 9 packages',
    ),
    toolCall(
      'builder',
      1_670,
      PR_CREATE,
      'gh pr create --draft --base main --head release/2.4 --title "chore(release): 2.4.0"',
    ),
    prResult,
    message(
      'assistant',
      'builder',
      1_640,
      'The draft PR is open. Goals 4 and 5 stay open until the checklist is ticked and the candidate passes review.',
    ),
    turnComplete('builder', 1_630),
  ];

  for (const goal of GOALS) {
    em.create(Goal, {
      runId,
      number: goal.number,
      teamSlug: RELEASE_TEAM_ID,
      memberId: goal.memberId,
      text: goal.text,
      source: goal.source,
      status: goal.status,
      evidence: goal.evidence,
      closedAt:
        goal.closedSecondsAgo === null ? null : at(goal.closedSecondsAgo),
      createdAt: at(CREATED_SECONDS_AGO),
      updatedAt: at(CREATED_SECONDS_AGO),
    });
  }
  const projection: RunGoal[] = GOALS.map((goal) => ({
    id: goalIdOf(goal.number),
    text: goal.text,
    source: goal.source,
    status: goal.status,
    evidence: goal.evidence,
    memberId: goal.memberId,
    createdAt: at(CREATED_SECONDS_AGO).toISOString(),
    closedAt:
      goal.closedSecondsAgo === null
        ? null
        : at(goal.closedSecondsAgo).toISOString(),
  }));

  const moves: StageMove[] = [
    {
      action: 'complete',
      stageId: 'plan',
      text: planDone.text,
      by: planDone.by,
      at: at(1_740).toISOString(),
    },
  ];

  return {
    team: {
      teamId: RELEASE_TEAM_ID,
      snapshot: teamSnapshotOf(RELEASE_TEAM),
      members: RELEASE_MEMBERS,
    },
    items,
    pullRequests: [
      {
        owner: 'geniro-io',
        repo: 'geniro-app',
        number: 78,
        url: PR_URL,
        seq: items.indexOf(prResult) + 1,
      },
    ],
    extra: {
      stageProgress: writeRunStageProgress(
        foldStages(RELEASE_TEAM.stages ?? [], moves),
      ),
      currentLead: 'builder',
      goals: writeRunGoals(projection),
    },
  };
}
