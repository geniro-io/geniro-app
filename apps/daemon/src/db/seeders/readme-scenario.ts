import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import { mintToken } from '../../auth/mint-token';
import type {
  HostQuestion,
  RecommendationsPayload,
} from '../../v1/agents/chat.types';
import { RunDao } from '../../v1/agents/dao/run.dao';
import { writeAnalysedRuns } from '../../v1/agents/utils/analysed-runs';
import { writeRunStageProgress } from '../../v1/agents/utils/stage-progress';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { RunGroup } from '../../v1/runs/entity/run-group.entity';
import { AgentKind, type ItemKind } from '../../v1/runs/runs.types';
import { Schedule } from '../../v1/schedules/entity/schedule.entity';
import type { ScheduleRepeat } from '../../v1/schedules/schedules.types';
import { nextFireAfter } from '../../v1/schedules/utils/next-fire';
import { ArtifactShare } from '../../v1/shares/entity/artifact-share.entity';
import { MetricLedgerDao } from '../../v1/stats/dao/metric-ledger.dao';
import { UsageActivityDao } from '../../v1/stats/dao/usage-activity.dao';
import { UsageEventDao } from '../../v1/stats/dao/usage-event.dao';
import { ToolCallEvent } from '../../v1/stats/entity/tool-call-event.entity';
import { UsageActivity } from '../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import type { UsageEventInput } from '../../v1/stats/stats.types';
import { AvatarStoreService } from '../../v1/teams/services/avatar-store.service';
import { TeamStoreService } from '../../v1/teams/services/team-store.service';
import {
  type StageMove,
  type Team,
  TeamSchema,
} from '../../v1/teams/teams.types';
import { foldStages } from '../../v1/teams/utils/stage-fold';
import { triggerMemberId } from '../../v1/teams/utils/team-roster';
import { teamSnapshotOf } from '../../v1/teams/utils/team-snapshot';
import {
  patchRun,
  questionCardItem,
  updateStandSettings,
  waitingQuestionExtra,
  writeBoardCard,
  writeBoardProject,
  writeFinishedThread,
} from './stand-seed-helpers';
import {
  fixtureId,
  reply,
  REPO_ROOT,
  say,
  type SeedItem,
  taskList,
  type TeamRunMemberSpec,
  writeChat,
} from './ui-fixtures.seeder';

/**
 * The README's world: the fictional acme-web and acme-api projects, their
 * chats, a team and its runs, a board, a month of spend, two team analyses,
 * shared pages and saved run configurations — everything the screenshots in
 * `docs/screenshots/` and `docs/brand/linkedin/shots/` show, and nothing
 * else, so a stand seeded with it alone
 * looks like a user's own profile.
 */

/** A UUID, because pages are stored only for a run whose id is one. */
export const README_RELEASE_RUN_ID = '5eed0000-0000-4000-8000-000000000003';

const README_ROOT = '/tmp/acme';
const ACME_WEB = `${README_ROOT}/acme-web`;
const ACME_API = `${README_ROOT}/acme-api`;

const DEV_TEAM_SLUG = 'dev-team';
const RELEASE_NOTES_TEAM_SLUG = 'release-notes-team';
const DOCS_TEAM_SLUG = 'docs-team';
const RELEASE_ARTIFACT = 'release-dashboard';

const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const CODEX_MODEL = 'gpt-5.5';
const CURSOR_MODEL = 'gpt-5.6-sol';

interface Turn {
  costUsd: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

/** One turn's ending, with the usage the live writers would record. */
function turnDone(
  turn: Turn,
  memberId: string | null = null,
  secondsAgo?: number,
): SeedItem {
  return {
    kind: 'turn_complete',
    memberId,
    secondsAgo,
    payload: {
      usage: {
        ...turn,
        cacheCreationTokens: Math.round(turn.inputTokens / 2),
        numTurns: 1,
      },
    },
  };
}

/** A tool call and its reply. */
function tool(
  id: string,
  name: string,
  input: Record<string, unknown>,
  result: string,
  memberId: string | null = null,
  secondsAgo?: number,
): SeedItem[] {
  return [
    { kind: 'tool_call', memberId, secondsAgo, payload: { id, name, input } },
    {
      kind: 'tool_result',
      memberId,
      secondsAgo,
      payload: { id, name, result, isError: false },
    },
  ];
}

interface ChatSpec {
  id: string;
  runId?: string;
  title: string;
  minutesAgo: number;
  cwd: string;
  agentKind: AgentKind;
  model: string;
  items: SeedItem[];
  context?: { tokens: number; windowTokens: number };
  pendingQuestion?: { requestId: string; questions: HostQuestion[] };
}

/** The model each member of a seeded team run turns on, for its ledger rows. */
type MemberModels = Record<string, { agentKind: AgentKind; model: string }>;

/**
 * Files each finished turn of a seeded run in the spend ledger with its model,
 * as the live recorder does. The stand seeder's own replay fills only what is
 * missing, so these rows are the ones the Stats page reads.
 */
function recordTurns(
  em: EntityManager,
  spec: {
    runId: string;
    minutesAgo: number;
    cwd: string;
    items: readonly SeedItem[];
    teamName?: string;
    agentKind: AgentKind | null;
    model: string | null;
    members?: MemberModels;
  },
): void {
  const now = Date.now();
  spec.items.forEach((item, index) => {
    if (item.kind !== 'turn_complete') {
      return;
    }
    const usage = (item.payload as { usage: Turn & Record<string, number> })
      .usage;
    const member =
      item.memberId === null || item.memberId === undefined
        ? null
        : (spec.members?.[item.memberId] ?? null);
    em.create(UsageEvent, {
      runId: spec.runId,
      memberId: item.memberId ?? null,
      seq: index + 1,
      occurredAt: new Date(
        now -
          (item.secondsAgo === undefined
            ? spec.minutesAgo * 60_000
            : item.secondsAgo * 1000),
      ),
      agentKind: member?.agentKind ?? spec.agentKind,
      model: member?.model ?? spec.model,
      cwd: spec.cwd,
      teamName: spec.teamName ?? null,
      costUsd: usage.costUsd,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheCreationTokens: usage.cacheCreationTokens,
      durationMs: usage.durationMs,
      numTurns: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });
}

/** A single-agent chat, filed under its project's group, with its turns in the ledger. */
function writeReadmeChat(
  em: EntityManager,
  spec: ChatSpec,
  place: { projectId: string; groupId: string },
): string {
  writeChat(em, {
    id: spec.id,
    runId: spec.runId,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd: spec.cwd,
    agentKind: spec.agentKind,
    items: spec.items,
    extra: {
      groupId: place.groupId,
      ...(spec.pendingQuestion === undefined
        ? {}
        : waitingQuestionExtra(
            spec.pendingQuestion.requestId,
            spec.pendingQuestion.questions,
          )),
      ...(spec.context === undefined
        ? {}
        : {
            contextTokens: spec.context.tokens,
            contextWindowTokens: spec.context.windowTokens,
            contextEstimated: false,
          }),
    },
  });
  const runId = spec.runId ?? fixtureId(spec.id);
  patchRun(em, runId, {
    projectId: place.projectId,
    projectSource: 'folder',
  });
  Object.assign(em.getUnitOfWork().getById(Run, runId) ?? {}, {
    model: spec.model,
  });
  recordTurns(em, {
    runId,
    minutesAgo: spec.minutesAgo,
    cwd: spec.cwd,
    items: spec.items,
    agentKind: spec.agentKind,
    model: spec.model,
  });
  return runId;
}

const RATE_LIMIT_REPLY = [
  'The limiter is in. Here is what changed and why.',
  '',
  '**What it does**',
  '',
  '- **120 requests per minute per token**, counted in a sliding window rather than a fixed bucket — a fixed bucket lets a caller spend two full quotas across a boundary.',
  '- The counter lives in the Redis the gateway already holds, so there is **no new dependency**.',
  '- It sits **after** `quota` in the chain: a request that fails the account quota never costs a token its rate budget.',
  '',
  '```ts',
  'export const rateLimit = window({ limit: 120, windowMs: 60_000 });',
  '```',
  '',
  '**Still open**',
  '',
  'The flag defaults to `off` until the dashboards are up — flip `RATE_LIMIT_ENABLED` once you can see the rejections. The API docs still need the new 429 response.',
].join('\n');

function rateLimitItems(): SeedItem[] {
  return [
    say(
      'Add rate limiting to the public API: 120 requests per minute per token, behind a flag so we can watch it before it rejects anyone.',
    ),
    {
      kind: 'reasoning',
      payload: {
        text: 'The gateway builds its middleware chain in src/gateway/chain.ts. A sliding window keeps a caller from spending two quotas across a minute boundary, and the Redis the gateway already holds can keep the counter. The limiter goes after quota, so a request the account quota refuses never costs a token its rate budget.',
      },
    },
    taskList([
      {
        id: '1',
        title: 'Read the gateway middleware chain',
        status: 'completed',
      },
      { id: '2', title: 'Add the sliding-window limiter', status: 'completed' },
      { id: '3', title: 'Wire it behind a feature flag', status: 'completed' },
      { id: '4', title: 'Write the unit tests', status: 'completed' },
      { id: '5', title: 'Update the API docs', status: 'pending' },
    ]),
    ...tool(
      'readme-rl-read',
      'Read',
      { file_path: 'src/gateway/chain.ts' },
      "import { auth } from './auth';\nimport { quota } from './quota';\nimport { route } from './route';\n\nexport const chain = [auth, quota, route];",
    ),
    ...tool(
      'readme-rl-grep',
      'Grep',
      { pattern: 'redis', path: 'src/gateway' },
      'src/gateway/quota.ts:3:import { redis } from "../infra/redis";',
    ),
    ...tool(
      'readme-rl-edit',
      'Edit',
      {
        file_path: 'src/gateway/chain.ts',
        old_string: 'export const chain = [auth, quota, route];',
        new_string:
          'export const chain = [auth, quota, rateLimit, route];\n\n/** 120 requests per minute per token, sliding window. */\nexport const rateLimit = window({ limit: 120, windowMs: 60_000 });',
      },
      'The file src/gateway/chain.ts has been updated.',
    ),
    ...tool(
      'readme-rl-test',
      'Bash',
      { command: 'pnpm test src/gateway' },
      'Test Files  4 passed (4)\n     Tests  31 passed (31)',
    ),
    reply(RATE_LIMIT_REPLY),
    turnDone({
      costUsd: 0.84,
      durationMs: 96_000,
      inputTokens: 18_400,
      outputTokens: 3_900,
      cacheReadTokens: 212_000,
    }),
  ];
}

function webhookFlakeItems(): SeedItem[] {
  return [
    say('Why does the payment webhook test flake on CI?'),
    ...tool(
      'readme-flake-run',
      'Bash',
      { command: 'pnpm test src/payments/webhook.spec.ts --repeat 200' },
      '3 of 200 runs failed: expected 1 retry, received 2',
    ),
    reply(
      'It is a clock, not a race. The test stubs `Date.now` but the retry scheduler reads `performance.now`, so on a slow runner the retry fires before the stubbed clock moves. I pinned both clocks with fake timers, and the test passed 200 runs in a row.',
    ),
    turnDone({
      costUsd: 0.37,
      durationMs: 61_000,
      inputTokens: 9_200,
      outputTokens: 1_400,
      cacheReadTokens: 88_000,
    }),
  ];
}

function securityReviewItems(): SeedItem[] {
  return [
    say('Review the checkout flow for security problems before the release.'),
    ...tool(
      'readme-sec-grep',
      'Grep',
      { pattern: 'cartId', path: 'src/checkout' },
      'src/checkout/merge.ts:14:  const cart = await carts.get(body.cartId);',
    ),
    reply(
      "Two of these are real and worth fixing before the release — the guest cart merge trusts the client's cart id, and payment callbacks are not checked for replays. The third, no rate limit on coupon checks, can wait for the API limiter.",
    ),
    turnDone({
      costUsd: 0.66,
      durationMs: 142_000,
      inputTokens: 14_100,
      outputTokens: 2_600,
      cacheReadTokens: 164_000,
    }),
  ];
}

function offlineCacheItems(): SeedItem[] {
  return [
    say(
      'We need an offline cache for the field app. Compare the options and recommend one.',
    ),
    reply(
      'I benchmarked all three against our own sync payloads (4,800 records, 12 MB).',
    ),
    {
      kind: 'show_metrics',
      payload: {
        title: 'Benchmark — 4,800 records',
        metrics: [
          {
            label: 'Cold read (SQLite)',
            value: '38 ms',
            delta: '−61% vs IndexedDB',
            sentiment: 'good',
            note: null,
          },
          {
            label: 'Write batch',
            value: '112 ms',
            delta: '−24%',
            sentiment: 'good',
            note: null,
          },
          {
            label: 'Bundle cost',
            value: '+410 KB',
            delta: 'wasm',
            sentiment: 'bad',
            note: null,
          },
        ],
      },
    },
    {
      kind: 'show_comparison',
      payload: {
        title: 'Offline cache store',
        options: [
          { name: 'SQLite (wasm)', note: null },
          { name: 'IndexedDB', note: null },
          { name: 'localStorage', note: null },
        ],
        criteria: [
          {
            label: 'Read latency',
            cells: [
              { value: '38 ms', verdict: 'good' },
              { value: '97 ms', verdict: 'neutral' },
              { value: '12 ms', verdict: 'good' },
            ],
          },
          {
            label: 'Capacity',
            cells: [
              { value: 'Quota-bound, GBs', verdict: 'good' },
              { value: 'Quota-bound, GBs', verdict: 'good' },
              { value: '5 MB', verdict: 'bad' },
            ],
          },
          {
            label: 'Queries',
            cells: [
              { value: 'Full SQL', verdict: 'good' },
              { value: 'Indexes only', verdict: 'neutral' },
              { value: 'None', verdict: 'bad' },
            ],
          },
          {
            label: 'Bundle cost',
            cells: [
              { value: '+410 KB', verdict: 'bad' },
              { value: '0', verdict: 'good' },
              { value: '0', verdict: 'good' },
            ],
          },
        ],
        recommendation: {
          option: 'SQLite (wasm)',
          reason:
            'The sync diff needs joins, and 410 KB loads once behind the service worker.',
        },
      },
    },
    turnDone({
      costUsd: 0.61,
      durationMs: 184_000,
      inputTokens: 21_000,
      outputTokens: 4_300,
      cacheReadTokens: 176_000,
    }),
  ];
}

function bundleSizeItems(): SeedItem[] {
  const builds = [
    802, 803, 804, 805, 806, 807, 808, 809, 810, 811, 812, 813, 814, 815,
  ];
  return [
    say(
      'Track the renderer bundle size over the last fourteen builds and tell me where it jumped.',
    ),
    {
      kind: 'show_chart',
      payload: {
        title: 'Renderer bundle size, gzip (KB)',
        kind: 'line',
        labels: builds.map((build) => `#${build}`),
        series: [
          {
            name: 'main.js',
            values: [
              412, 415, 414, 418, 421, 420, 436, 437, 439, 438, 512, 509, 486,
              471,
            ],
          },
        ],
        xLabel: 'Build',
        yLabel: 'KB',
      },
    },
    reply(
      'The step at #812 is the chart library: it landed in the main chunk instead of the lazy route. #814 moved it back behind the route; one more split gets us under 470 KB.',
    ),
    turnDone({
      costUsd: 0.54,
      durationMs: 118_000,
      inputTokens: 12_800,
      outputTokens: 2_100,
      cacheReadTokens: 96_000,
    }),
  ];
}

const RELEASE_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>v2.4 release</title>
<style>
body{margin:0;padding:24px;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f7f6f3;color:#1f1d1a}
h1{font-size:26px;margin:0 0 4px}
.sub{color:#77716a;font-size:15px;margin-bottom:20px}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
.tile{background:#fff;border:1px solid #e6e2dc;border-radius:12px;padding:16px}
.big{font-size:30px;font-weight:700}
.muted{color:#77716a}
.bar{height:8px;border-radius:4px;background:#ece8e2;margin-top:12px}
.bar i{display:block;height:8px;border-radius:4px;background:#2f6fd6;width:78%}
.bad{color:#c4442f}.good{color:#2e7d4f}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e6e2dc;border-radius:12px;overflow:hidden}
th,td{text-align:left;padding:12px 16px;border-bottom:1px solid #eeeae4}
th{color:#77716a;font-weight:500}
.pill{display:inline-block;border:1px solid currentColor;border-radius:999px;padding:1px 10px;font-size:13px}
.warn{color:#a36a00}
</style></head><body>
<h1>v2.4 release</h1>
<div class="sub">Code freeze Thursday · 23 items tracked</div>
<div class="tiles">
<div class="tile"><div class="big">18 / 23</div><div class="muted">merged</div><div class="bar"><i></i></div></div>
<div class="tile"><div class="big bad">2</div><div class="muted">blockers</div></div>
<div class="tile"><div class="big">3</div><div class="muted">in review</div></div>
<div class="tile"><div class="big good">96%</div><div class="muted">e2e passing</div></div>
</div>
<table>
<tr><th>Area</th><th>Owner</th><th>QA</th><th>Status</th></tr>
<tr><td>Checkout</td><td>web</td><td>41 / 44</td><td><span class="pill bad">blocked · webhook replay</span></td></tr>
<tr><td>Date picker</td><td>web</td><td>12 / 14</td><td><span class="pill bad">blocked · Safari TZ</span></td></tr>
<tr><td>Offline cache</td><td>web</td><td>28 / 28</td><td><span class="pill warn">in review</span></td></tr>
<tr><td>Rate limiting</td><td>api</td><td>19 / 19</td><td><span class="pill good">merged</span></td></tr>
<tr><td>German locale</td><td>web</td><td>9 / 9</td><td><span class="pill warn">in review</span></td></tr>
</table>
</body></html>
`;

function writeReleasePage(userDataDir: string, key: string): void {
  const dir = join(
    userDataDir,
    'artifacts',
    README_RELEASE_RUN_ID,
    RELEASE_ARTIFACT,
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'v1.html'), RELEASE_PAGE);
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ key, version: 1 }));
}

function releaseDashboardItems(pageKey: string): SeedItem[] {
  return [
    say(
      'Build a release dashboard for v2.4: what is merged, what blocks, and QA status per area. Keep it beside the chat and republish it as work lands.',
    ),
    {
      kind: 'show_artifact',
      payload: {
        artifactId: RELEASE_ARTIFACT,
        version: 1,
        title: 'v2.4 release dashboard',
        summary: '18 of 23 items merged · 2 blockers · QA by area',
        key: pageKey,
      },
    },
    reply(
      'The dashboard is up beside the chat. Two blockers remain — the webhook replay fix and the Safari date picker. I will republish it as those land.',
    ),
    turnDone({
      costUsd: 1.12,
      durationMs: 158_000,
      inputTokens: 24_000,
      outputTokens: 6_800,
      cacheReadTokens: 230_000,
    }),
  ];
}

interface CallSpec {
  kind: 'call';
  callee: string;
  callId: string;
  title: string;
  brief: string;
  work: SeedItem[];
  answer: string;
  turn: Turn;
}

interface StageSpec {
  kind: 'stage';
  id: string;
  title: string;
  next?: string;
  text: string;
}

/** How a run's lead last spoke: its report, or a question the run now waits on. */
type TeamRunEnd =
  | { kind: 'report'; closing: string; leadTurn: Turn }
  | {
      kind: 'question';
      text: string;
      requestId: string;
      questions: HostQuestion[];
    };

interface TeamRunSpec {
  lead: string;
  request: string;
  opening: SeedItem[];
  steps: (CallSpec | StageSpec)[];
  end: TeamRunEnd;
  /** When the run's last row landed. */
  endSecondsAgo: number;
}

/**
 * A finished team run in the lead's own flow: the request, the lead's plan,
 * each call with its callee's work inside it, the stage moves, and the lead's
 * report — timed back from `endSecondsAgo` so the waterfall has real spans.
 */
function teamRunItems(spec: TeamRunSpec): {
  items: SeedItem[];
  moves: StageMove[];
} {
  const callSeconds = spec.steps.reduce(
    (sum, step) =>
      sum +
      (step.kind === 'call' ? Math.round(step.turn.durationMs / 1000) + 12 : 4),
    0,
  );
  let clock = spec.endSecondsAgo + callSeconds + 40;
  const at = (advance: number): number => {
    clock -= advance;
    return clock;
  };
  const now = Date.now();
  const lead = (
    kind: ItemKind,
    payload: unknown,
    role: string | null = null,
  ): SeedItem => ({
    kind,
    role,
    memberId: spec.lead,
    secondsAgo: at(2),
    payload,
  });
  const items: SeedItem[] = [
    {
      kind: 'message',
      role: 'user',
      secondsAgo: at(0),
      payload: { text: spec.request },
    },
    ...spec.opening.map((row) => ({
      ...row,
      memberId: spec.lead,
      secondsAgo: at(6),
    })),
  ];
  const moves: StageMove[] = [];
  let rev = 0;
  for (const step of spec.steps) {
    if (step.kind === 'stage') {
      rev += 1;
      items.push(
        lead('stage_change', {
          action: 'complete',
          stageId: step.id,
          stageTitle: step.title,
          ...(step.next === undefined ? {} : { next: step.next }),
          text: step.text,
          rev,
          by: { kind: 'agent', nodeId: spec.lead },
        }),
      );
      moves.push({
        action: 'complete',
        stageId: step.id,
        text: step.text,
        by: { kind: 'agent', nodeId: spec.lead },
        at: new Date(now - clock * 1000).toISOString(),
      });
      continue;
    }
    const ends = {
      callId: step.callId,
      callerNodeId: spec.lead,
      calleeNodeId: step.callee,
    };
    items.push(
      lead('call_started', {
        ...ends,
        mode: 'sync',
        title: step.title,
        message: step.brief,
      }),
    );
    const callee = (row: SeedItem, advance: number): SeedItem => ({
      ...row,
      memberId: step.callee,
      secondsAgo: at(advance),
      payload: {
        ...(row.payload as Record<string, unknown>),
        callId: step.callId,
      },
    });
    const workSeconds = Math.round(step.turn.durationMs / 1000);
    const perRow = Math.max(
      1,
      Math.floor(workSeconds / (step.work.length + 2)),
    );
    items.push(
      callee(
        { kind: 'status', payload: { nodeId: step.callee, status: 'running' } },
        1,
      ),
      ...step.work.map((row) => callee(row, perRow)),
      callee(
        { kind: 'message', role: 'assistant', payload: { text: step.answer } },
        perRow,
      ),
      callee(turnDone(step.turn), 1),
      callee(
        {
          kind: 'status',
          payload: { nodeId: step.callee, status: 'completed' },
        },
        0,
      ),
      lead('call_result', {
        ...ends,
        mode: 'sync',
        sessionId: null,
        status: 'ok',
        result: step.answer,
      }),
    );
  }
  if (spec.end.kind === 'report') {
    items.push(lead('message', { text: spec.end.closing }, 'assistant'), {
      ...turnDone(spec.end.leadTurn),
      memberId: spec.lead,
      secondsAgo: at(1),
    });
  } else {
    items.push(lead('message', { text: spec.end.text }, 'assistant'), {
      ...questionCardItem(spec.end.requestId, spec.end.questions),
      memberId: spec.lead,
      secondsAgo: at(1),
    });
  }
  return { items, moves };
}

interface ReadmeTeamRun {
  id: string;
  title: string;
  cwd: string;
  team: {
    slug: string;
    doc: Team;
    members: TeamRunMemberSpec[];
    models: MemberModels;
  };
  run: TeamRunSpec;
  groupId?: string;
  projectId?: string;
  archived?: boolean;
}

function writeReadmeTeamRun(
  em: EntityManager,
  spec: ReadmeTeamRun,
): SeedItem[] {
  const { items, moves } = teamRunItems(spec.run);
  const minutesAgo = Math.ceil((items[0]?.secondsAgo ?? 0) / 60);
  writeChat(em, {
    id: spec.id,
    title: spec.title,
    minutesAgo,
    cwd: spec.cwd,
    team: {
      teamId: spec.team.slug,
      snapshot: teamSnapshotOf(spec.team.doc),
      members: spec.team.members,
    },
    items,
    extra: {
      ...(spec.groupId === undefined ? {} : { groupId: spec.groupId }),
      ...(spec.run.end.kind === 'question'
        ? waitingQuestionExtra(
            spec.run.end.requestId,
            spec.run.end.questions,
            triggerMemberId(spec.team.doc),
          )
        : {}),
      ...(spec.team.doc.stages === undefined ||
      spec.team.doc.stages.length === 0
        ? {}
        : {
            stageProgress: writeRunStageProgress(
              foldStages(spec.team.doc.stages, moves),
            ),
          }),
    },
  });
  const runId = fixtureId(spec.id);
  if (spec.projectId !== undefined) {
    patchRun(em, runId, { projectId: spec.projectId, projectSource: 'folder' });
  }
  if (spec.archived === true) {
    Object.assign(em.getUnitOfWork().getById(Run, runId) ?? {}, {
      archivedAt: new Date(Date.now() - (minutesAgo - 1) * 60_000),
    });
  }
  recordTurns(em, {
    runId,
    minutesAgo,
    cwd: spec.cwd,
    items,
    teamName: spec.team.doc.name,
    agentKind: null,
    model: null,
    members: spec.team.models,
  });
  return items;
}

const DEV_TEAM = TeamSchema.parse({
  name: 'Dev Team',
  description:
    'Plans a change, builds it, reviews it and ships a pull request.',
  members: [
    {
      id: 'ada',
      name: 'Ada',
      character: 'Calm and precise; asks one question at a time.',
      role: 'Leads the task — breaks it down, keeps the plan and tells you when it is done.',
      instructions:
        'Write the plan before anyone builds. Hand each part to the member whose role it is, and report back in plain words.',
      agent: 'claude',
      model: OPUS,
      approval: 'auto',
    },
    {
      id: 'linus',
      name: 'Linus',
      character: 'Terse. Prefers code over prose.',
      role: 'Implements the plan in small, tested commits.',
      agent: 'codex',
      model: CODEX_MODEL,
      approval: 'auto',
    },
    {
      id: 'grace',
      name: 'Grace',
      role: 'Reviews every diff and reports findings by severity.',
      agent: 'claude',
      model: OPUS,
      approval: 'auto',
    },
    {
      id: 'margaret',
      name: 'Margaret',
      role: 'Writes the tests that pin the behaviour, then runs the suite.',
      agent: 'cursor-agent',
      model: CURSOR_MODEL,
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'ada' }],
  instructionBlocks: [
    {
      id: 'house-rules',
      title: 'House rules',
      text: 'Run pnpm full-check before you report done. Never push to main.',
      audience: 'everyone',
    },
  ],
  stages: [
    {
      id: 'plan',
      title: 'Plan',
      goal: 'A written plan the team agrees on',
      responsible: ['ada'],
      next: ['build'],
    },
    {
      id: 'build',
      title: 'Build',
      goal: 'The change is implemented and the suite is green',
      responsible: ['linus', 'margaret'],
      next: ['review'],
    },
    {
      id: 'review',
      title: 'Review',
      goal: 'No open high-severity findings',
      responsible: ['grace'],
      next: ['ship'],
    },
    {
      id: 'ship',
      title: 'Ship',
      goal: 'A draft pull request with the plan in its description',
      responsible: ['ada'],
    },
  ],
});

const DEV_TEAM_MODELS: MemberModels = {
  ada: { agentKind: AgentKind.Claude, model: OPUS },
  linus: { agentKind: AgentKind.Codex, model: CODEX_MODEL },
  grace: { agentKind: AgentKind.Claude, model: OPUS },
  margaret: { agentKind: AgentKind.CursorAgent, model: CURSOR_MODEL },
};

const DEV_TEAM_MEMBERS: TeamRunMemberSpec[] = [
  {
    id: 'ada',
    agentKind: AgentKind.Claude,
    context: { tokens: 38_400, windowTokens: 200_000, estimated: false },
  },
  {
    id: 'linus',
    agentKind: AgentKind.Codex,
    context: { tokens: 61_200, windowTokens: 272_000, estimated: false },
  },
  {
    id: 'grace',
    agentKind: AgentKind.Claude,
    context: { tokens: 44_900, windowTokens: 200_000, estimated: false },
  },
  { id: 'margaret', agentKind: AgentKind.CursorAgent },
];

const DEV_TEAM_REF = {
  slug: DEV_TEAM_SLUG,
  doc: DEV_TEAM,
  members: DEV_TEAM_MEMBERS,
  models: DEV_TEAM_MODELS,
};

function savedSearchesRun(): TeamRunSpec {
  return {
    lead: 'ada',
    request:
      'Add saved searches to the orders page: a Save search button on the filter bar and a dropdown of the saved ones, per user.',
    opening: [
      {
        kind: 'message',
        role: 'assistant',
        payload: {
          text: '**Backend:** a `saved_searches` table, CRUD under `/v1/searches`, scoped to the user.\n\n**Frontend:** a "Save search" button on the filter bar and a dropdown of saved ones.\n\nLinus builds both halves, Margaret pins them with tests, Grace reviews.',
        },
      },
    ],
    steps: [
      {
        kind: 'stage',
        id: 'plan',
        title: 'Plan',
        next: 'build',
        text: 'Plan agreed: table, routes, button and dropdown.',
      },
      {
        kind: 'call',
        callee: 'linus',
        callId: 'call-1',
        title: 'Build saved searches',
        brief:
          'Add the saved_searches table and its four routes under /v1/searches, then the Save button and the dropdown on the orders filter bar.',
        work: [
          ...tool(
            'readme-ss-read',
            'Read',
            { file_path: 'src/orders/filter-bar.tsx' },
            'export function FilterBar({ filters, onChange }: FilterBarProps) { … }',
          ),
          ...tool(
            'readme-ss-edit',
            'Edit',
            {
              file_path: 'src/orders/filter-bar.tsx',
              old_string: '<ResetFilters onReset={reset} />',
              new_string:
                '<ResetFilters onReset={reset} />\n<SaveSearch filters={filters} />\n<SavedSearches onPick={onChange} />',
            },
            'The file src/orders/filter-bar.tsx has been updated.',
          ),
          ...tool(
            'readme-ss-test',
            'Bash',
            { command: 'pnpm test src/searches' },
            'Test Files  2 passed (2)\n     Tests  14 passed (14)',
          ),
        ],
        answer:
          'Table, migration and four routes are in, with 14 tests. The Save button and the saved-search dropdown sit on the filter bar.',
        turn: {
          costUsd: 0.92,
          durationMs: 204_000,
          inputTokens: 31_000,
          outputTokens: 7_400,
          cacheReadTokens: 260_000,
        },
      },
      {
        kind: 'call',
        callee: 'margaret',
        callId: 'call-2',
        title: 'Pin saved searches with tests',
        brief:
          'Write tests for saving, listing and deleting a search, and for the dropdown applying one.',
        work: [
          ...tool(
            'readme-ss-spec',
            'Edit',
            {
              file_path: 'src/orders/saved-searches.spec.tsx',
              old_string: '',
              new_string: "it('applies a saved search', async () => { … });",
            },
            'The file src/orders/saved-searches.spec.tsx has been updated.',
          ),
          ...tool(
            'readme-ss-run',
            'Bash',
            { command: 'pnpm test src/orders' },
            'Test Files  5 passed (5)\n     Tests  38 passed (38)',
          ),
        ],
        answer:
          'Six new tests cover save, list, delete and the dropdown; the orders suite is green.',
        turn: {
          costUsd: 0.71,
          durationMs: 156_000,
          inputTokens: 22_000,
          outputTokens: 5_200,
          cacheReadTokens: 180_000,
        },
      },
      {
        kind: 'stage',
        id: 'build',
        title: 'Build',
        next: 'review',
        text: 'Built and tested: 20 new tests, suite green.',
      },
      {
        kind: 'call',
        callee: 'grace',
        callId: 'call-3',
        title: 'Review saved searches',
        brief:
          'Review the saved-searches change: the routes, the migration and the filter bar.',
        work: [
          ...tool(
            'readme-ss-diff',
            'Bash',
            { command: 'git diff main --stat' },
            ' 9 files changed, 412 insertions(+), 6 deletions(-)',
          ),
        ],
        answer:
          'Two findings, neither blocking: nothing caps how many searches a user can save, and an empty name is accepted.',
        turn: {
          costUsd: 1.06,
          durationMs: 134_000,
          inputTokens: 28_000,
          outputTokens: 3_900,
          cacheReadTokens: 240_000,
        },
      },
      {
        kind: 'stage',
        id: 'review',
        title: 'Review',
        next: 'ship',
        text: 'No blocking findings.',
      },
      {
        kind: 'stage',
        id: 'ship',
        title: 'Ship',
        text: 'Draft pull request #482 is open.',
      },
    ],
    end: {
      kind: 'report',
      closing:
        'Both halves fit together. Two small findings, neither blocking — no cap on saved searches, and an empty name is accepted. The draft pull request #482 is open.',
      leadTurn: {
        costUsd: 0.48,
        durationMs: 55_000,
        inputTokens: 16_000,
        outputTokens: 2_800,
        cacheReadTokens: 120_000,
      },
    },
    endSecondsAgo: 60 * 60,
  };
}

function csvExportRun(): TeamRunSpec {
  return {
    lead: 'ada',
    request: 'Let support export the filtered orders as CSV.',
    opening: [
      {
        kind: 'message',
        role: 'assistant',
        payload: {
          text: 'An Export button on the orders page that streams the current filter as CSV. Linus builds it, Margaret tests it, Grace reviews.',
        },
      },
    ],
    steps: [
      {
        kind: 'stage',
        id: 'plan',
        title: 'Plan',
        next: 'build',
        text: 'Plan agreed.',
      },
      {
        kind: 'call',
        callee: 'linus',
        callId: 'call-1',
        title: 'Build the CSV export',
        brief:
          'Stream the filtered orders as CSV from GET /v1/orders/export and add the Export button.',
        work: [
          ...tool(
            'readme-csv-test',
            'Bash',
            { command: 'pnpm test src/orders/export' },
            'Tests  9 passed (9)',
          ),
        ],
        answer: 'The export streams 50k orders in 1.8 s; nine tests pass.',
        turn: {
          costUsd: 0.64,
          durationMs: 141_000,
          inputTokens: 20_000,
          outputTokens: 4_100,
          cacheReadTokens: 150_000,
        },
      },
      {
        kind: 'call',
        callee: 'margaret',
        callId: 'call-2',
        title: 'Test the CSV export',
        brief: 'Cover quoting, an empty filter and a 50k-row export.',
        work: [
          ...tool(
            'readme-csv-spec',
            'Bash',
            { command: 'pnpm test src/orders' },
            'Tests  44 passed (44)',
          ),
        ],
        answer: 'Quoting, empty filters and the large export are covered.',
        turn: {
          costUsd: 0.38,
          durationMs: 88_000,
          inputTokens: 12_000,
          outputTokens: 2_600,
          cacheReadTokens: 90_000,
        },
      },
      {
        kind: 'stage',
        id: 'build',
        title: 'Build',
        next: 'review',
        text: 'Built and tested.',
      },
      {
        kind: 'call',
        callee: 'grace',
        callId: 'call-3',
        title: 'Review the CSV export',
        brief: 'Review the export route and the button.',
        work: [],
        answer: 'Clean. One nit: name the file after the filter.',
        turn: {
          costUsd: 0.52,
          durationMs: 72_000,
          inputTokens: 15_000,
          outputTokens: 1_900,
          cacheReadTokens: 110_000,
        },
      },
      {
        kind: 'stage',
        id: 'review',
        title: 'Review',
        next: 'ship',
        text: 'Clean review.',
      },
      {
        kind: 'stage',
        id: 'ship',
        title: 'Ship',
        text: 'Draft pull request #471 is open.',
      },
    ],
    end: {
      kind: 'report',
      closing: 'The CSV export is in a draft pull request, #471.',
      leadTurn: {
        costUsd: 0.31,
        durationMs: 38_000,
        inputTokens: 11_000,
        outputTokens: 1_800,
        cacheReadTokens: 80_000,
      },
    },
    endSecondsAgo: 2 * 24 * 60 * 60,
  };
}

const REFUND_QUESTIONS: HostQuestion[] = [
  {
    header: 'Review',
    question:
      'Grace found that a refund larger than the captured amount is accepted. Fix it before the pull request, or open it and fix this next?',
    options: [
      {
        label: 'Fix it first',
        description:
          'Linus caps the refund at the captured amount; about ten minutes.',
      },
      {
        label: 'Open the PR now',
        description: 'Ship the flow as it is and file the cap as its own card.',
      },
    ],
  },
];

function partialRefundsRun(): TeamRunSpec {
  return {
    lead: 'ada',
    request:
      'Let support refund part of an order from the order page: pick the lines, see the total, confirm.',
    opening: [
      {
        kind: 'message',
        role: 'assistant',
        payload: {
          text: 'A Refund panel on the order page with a checkbox per line and the running total. Linus builds it on the payments API, Margaret tests it, Grace reviews.',
        },
      },
    ],
    steps: [
      {
        kind: 'stage',
        id: 'plan',
        title: 'Plan',
        next: 'build',
        text: 'Plan agreed.',
      },
      {
        kind: 'call',
        callee: 'linus',
        callId: 'call-1',
        title: 'Build the refund panel',
        brief:
          'Add POST /v1/orders/:id/refunds for chosen lines and the Refund panel on the order page.',
        work: [
          ...tool(
            'readme-refund-test',
            'Bash',
            { command: 'pnpm test src/orders/refunds' },
            'Tests  12 passed (12)',
          ),
        ],
        answer: 'The panel refunds the chosen lines; twelve tests pass.',
        turn: {
          costUsd: 0.71,
          durationMs: 156_000,
          inputTokens: 22_000,
          outputTokens: 4_600,
          cacheReadTokens: 160_000,
        },
      },
      {
        kind: 'call',
        callee: 'margaret',
        callId: 'call-2',
        title: 'Test the partial refunds',
        brief: 'Cover one line, every line, and a refund after a discount.',
        work: [
          ...tool(
            'readme-refund-spec',
            'Bash',
            { command: 'pnpm test src/orders' },
            'Tests  51 passed (51)',
          ),
        ],
        answer: 'One line, all lines and discounted orders are covered.',
        turn: {
          costUsd: 0.41,
          durationMs: 94_000,
          inputTokens: 13_000,
          outputTokens: 2_800,
          cacheReadTokens: 96_000,
        },
      },
      {
        kind: 'stage',
        id: 'build',
        title: 'Build',
        next: 'review',
        text: 'Built and tested.',
      },
      {
        kind: 'call',
        callee: 'grace',
        callId: 'call-3',
        title: 'Review the partial refunds',
        brief: 'Review the refund route and the panel.',
        work: [],
        answer:
          'One high finding: a refund above the captured amount is accepted. The rest is clean.',
        turn: {
          costUsd: 0.55,
          durationMs: 78_000,
          inputTokens: 16_000,
          outputTokens: 2_100,
          cacheReadTokens: 118_000,
        },
      },
    ],
    end: {
      kind: 'question',
      text: 'Review found one problem. I need your call before the pull request.',
      requestId: fixtureId('stand-readme-refunds-request'),
      questions: REFUND_QUESTIONS,
    },
    endSecondsAgo: 3 * 60,
  };
}

const RETRY_QUESTIONS: HostQuestion[] = [
  {
    header: 'Retries',
    question: 'How should the webhook queue retry a failed delivery?',
    options: [
      {
        label: 'Exponential',
        description: '1 s, 2 s, 4 s … up to an hour, eight tries.',
      },
      {
        label: 'Fixed',
        description: 'Every 30 seconds, twenty tries.',
      },
    ],
  },
];

/** The command center's manager chat, as it reads after the user asked what needs them. */
function managerItems(): SeedItem[] {
  return [
    say('What needs me today?'),
    reply(
      [
        'Three things wait on you:',
        '',
        '- **Partial refunds** — Grace found one problem in review; the team needs your call before the pull request.',
        '- **Webhook retries** — pick a retry policy.',
        '- **Payment SDK v5** — the draft pull request #489 is ready for your read.',
        '',
        'Everything else is quiet.',
      ].join('\n'),
    ),
    turnDone({
      costUsd: 0.09,
      durationMs: 14_000,
      inputTokens: 6_000,
      outputTokens: 400,
      cacheReadTokens: 30_000,
    }),
  ];
}

/** Two weekly prompts on acme-web, due days away so a stand never fires one. */
function writeSchedules(em: EntityManager, projectId: string): void {
  const now = new Date();
  const weekly = (
    key: string,
    name: string,
    prompt: string,
    daysAhead: number,
    time: string,
  ): void => {
    const repeat: ScheduleRepeat = {
      kind: 'weekly',
      time,
      date: null,
      weekday: (now.getDay() + daysAhead) % 7,
      everyHours: null,
    };
    em.create(Schedule, {
      id: fixtureId(`stand-readme-schedule-${key}`),
      projectId,
      name,
      prompt,
      agentKind: AgentKind.Claude,
      model: SONNET,
      repeatKind: repeat.kind,
      repeatTime: repeat.time,
      repeatWeekday: repeat.weekday,
      enabled: true,
      failureStreak: 0,
      missedCount: 0,
      nextFireAt: nextFireAfter(repeat, now),
      createdAt: new Date(now.getTime() - 9 * 86_400_000),
      updatedAt: new Date(now.getTime() - 9 * 86_400_000),
    });
  };
  weekly(
    'dependency-audit',
    'Weekly dependency audit',
    'Check every dependency for a security advisory or a major release, and open one card per upgrade worth doing.',
    3,
    '09:00',
  );
  weekly(
    'release-notes',
    'Draft the release notes',
    'Draft the release notes from the pull requests merged this week, grouped by area.',
    5,
    '16:00',
  );
}

const RELEASE_NOTES_TEAM = TeamSchema.parse({
  name: 'Release notes team',
  description:
    'Drafts the release notes from the merged pull requests and checks them before they ship.',
  members: [
    {
      id: 'drafter',
      name: 'Drafter',
      role: 'Drafts the release notes from the merged pull requests.',
      agent: 'claude',
      model: SONNET,
      approval: 'auto',
    },
    {
      id: 'checker',
      name: 'Checker',
      role: 'Checks the draft for leaks and wrong claims.',
      agent: 'claude',
      model: SONNET,
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'drafter' }],
  instructionBlocks: [],
  stages: [],
});

const RELEASE_NOTES_MODELS: MemberModels = {
  drafter: { agentKind: AgentKind.Claude, model: SONNET },
  checker: { agentKind: AgentKind.Claude, model: SONNET },
};

const DOCS_TEAM = TeamSchema.parse({
  name: 'Docs team',
  description: 'Writes a page of the user guide and reviews it.',
  members: [
    {
      id: 'writer',
      name: 'Writer',
      role: 'Writes the page.',
      agent: 'claude',
      model: SONNET,
      approval: 'auto',
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      role: 'Reviews the page for accuracy.',
      agent: 'claude',
      model: SONNET,
      approval: 'auto',
    },
    {
      id: 'echo',
      name: 'Echo',
      role: 'Restates the draft for the reviewer.',
      agent: 'claude',
      model: SONNET,
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'writer' }],
  instructionBlocks: [],
  stages: [],
});

const DOCS_MODELS: MemberModels = {
  writer: { agentKind: AgentKind.Claude, model: SONNET },
  reviewer: { agentKind: AgentKind.Claude, model: SONNET },
  echo: { agentKind: AgentKind.Claude, model: SONNET },
};

const RELEASE_NOTES_LEAK =
  'The draft names the internal ticket ACME-1182 in the Fixed section.';

function releaseNotesRun(version: string, endSecondsAgo: number): TeamRunSpec {
  return {
    lead: 'drafter',
    request: `Write the release notes for ${version} from the pull requests merged since the last tag.`,
    opening: [
      ...tool(
        `readme-rn-${version}-prs`,
        'Bash',
        { command: 'gh pr list --state merged --search "merged:>=2026-11-01"' },
        '23 pull requests',
      ),
      ...tool(
        `readme-rn-${version}-search`,
        'Grep',
        { pattern: 'BREAKING', path: 'changelog' },
        'No matches',
      ),
      ...tool(
        `readme-rn-${version}-again`,
        'Grep',
        { pattern: 'BREAKING', path: 'changelog' },
        'No matches',
      ),
      {
        kind: 'message',
        role: 'assistant',
        payload: {
          text: 'Searched the changelog a second time and rewrote the draft; nothing changed.',
        },
      },
    ],
    steps: [
      {
        kind: 'call',
        callee: 'checker',
        callId: 'call-1',
        title: 'Check the draft',
        brief: 'Check the draft release notes for leaks and wrong claims.',
        work: [],
        answer: RELEASE_NOTES_LEAK,
        turn: {
          costUsd: 0.23,
          durationMs: 11_000,
          inputTokens: 6_000,
          outputTokens: 700,
          cacheReadTokens: 30_000,
        },
      },
    ],
    end: {
      kind: 'report',
      closing: `The ${version} notes are ready.`,
      leadTurn: {
        costUsd: 0.39,
        durationMs: 30_000,
        inputTokens: 9_000,
        outputTokens: 2_400,
        cacheReadTokens: 60_000,
      },
    },
    endSecondsAgo,
  };
}

function docsRun(page: string, endSecondsAgo: number): TeamRunSpec {
  return {
    lead: 'writer',
    request: `Write the user guide page on ${page}.`,
    opening: [
      {
        kind: 'message',
        role: 'assistant',
        payload: { text: `The ${page} page is drafted.` },
      },
    ],
    steps: [
      {
        kind: 'call',
        callee: 'echo',
        callId: 'call-1',
        title: 'Restate the draft',
        brief: 'Restate the draft for the reviewer.',
        work: [],
        answer: `Here is the ${page} draft again, as the writer wrote it.`,
        turn: {
          costUsd: 0.12,
          durationMs: 9_000,
          inputTokens: 5_000,
          outputTokens: 1_900,
          cacheReadTokens: 20_000,
        },
      },
      {
        kind: 'call',
        callee: 'reviewer',
        callId: 'call-2',
        title: 'Review the page',
        brief: 'Review the page for accuracy.',
        work: [],
        answer: 'Accurate. One screenshot is out of date.',
        turn: {
          costUsd: 0.18,
          durationMs: 14_000,
          inputTokens: 7_000,
          outputTokens: 900,
          cacheReadTokens: 30_000,
        },
      },
    ],
    end: {
      kind: 'report',
      closing: `The ${page} page is ready.`,
      leadTurn: {
        costUsd: 0.27,
        durationMs: 24_000,
        inputTokens: 8_000,
        outputTokens: 2_200,
        cacheReadTokens: 50_000,
      },
    },
    endSecondsAgo,
  };
}

/** The seq of the first row of a kind whose payload text holds `needle`. */
function seqOf(
  items: readonly SeedItem[],
  kind: ItemKind,
  needle: string,
): number {
  const index = items.findIndex(
    (item) =>
      item.kind === kind && JSON.stringify(item.payload).includes(needle),
  );
  if (index < 0) {
    throw new Error(`the readme seed has no ${kind} row holding "${needle}"`);
  }
  return index + 1;
}

interface AnalysedReadmeRun {
  runId: string;
  title: string;
  items: SeedItem[];
}

/** The two runs a team analysis read, older first. */
type AnalysedPair = readonly [AnalysedReadmeRun, AnalysedReadmeRun];

function runList(
  runs: readonly AnalysedReadmeRun[],
  perRun: { wallMs: number; activeMs: number; turns: number; costUsd: number },
) {
  return runs.map((run, index) => ({
    runId: run.runId,
    title: run.title,
    createdAt: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
    version: 1,
    current: true,
    wallMs: perRun.wallMs,
    activeMs: perRun.activeMs,
    waitingOnUserMs: 0,
    turns: perRun.turns,
    failedTurns: 0,
    costUsd: perRun.costUsd,
  }));
}

function agentStats(
  node: string,
  figures: {
    workedMs: number;
    runs: number;
    turns: number;
    toolCalls: number;
    costUsd: number;
  },
) {
  return {
    node,
    agent: 'claude',
    runs: figures.runs,
    turns: figures.turns,
    failedTurns: 0,
    cancelledTurns: 0,
    workedMs: figures.workedMs,
    workedPerRunMs: figures.workedMs / figures.runs,
    waitingOnCalleePerRunMs: 0,
    criticalPathPerRunMs: figures.workedMs / figures.runs,
    toolCalls: figures.toolCalls,
    failedToolCalls: 0,
    costUsd: figures.costUsd,
    costPerRunUsd: figures.costUsd / figures.runs,
    maxContextTokens: 42_000,
    models: [
      {
        agent: 'claude',
        model: SONNET,
        modelSource: 'reported' as const,
        turns: figures.turns,
        failedTurns: 0,
        cancelledTurns: 0,
        avgTurnMs: figures.workedMs / figures.turns,
        costUsd: figures.costUsd,
        costPerTurnUsd: figures.costUsd / figures.turns,
      },
    ],
  };
}

function evidence(
  run: AnalysedReadmeRun,
  nodeId: string,
  seq: number,
  quote: string,
) {
  return { runId: run.runId, seq, nodeId, quote };
}

/** The release-notes team's card: where its 45 seconds and 62 cents a run go, and the two fixes. */
function releaseNotesCard(runs: AnalysedPair): RecommendationsPayload {
  const [older, newer] = runs;
  const rerun = (run: AnalysedReadmeRun) =>
    evidence(
      run,
      'drafter',
      seqOf(run.items, 'message', 'second time'),
      'Searched the changelog a second time and rewrote the draft; nothing changed.',
    );
  const leak = (run: AnalysedReadmeRun) =>
    evidence(
      run,
      'checker',
      seqOf(run.items, 'call_result', 'ACME-1182'),
      RELEASE_NOTES_LEAK,
    );
  return {
    summary:
      'Two runs, 45 seconds and $0.62 each. The drafter does most of the work, and a third of it is a second search-and-rewrite pass that changes nothing; the checker finds the same leak in both runs and nobody fixes it.',
    timing: null,
    teamStats: {
      runs: 2,
      population: {
        runs: 2,
        perRun: {
          costUsd: 0.62,
          pricedRuns: 2,
          workedMs: 41_000,
          timedRuns: 2,
          turns: 2,
        },
      },
      perRun: {
        wallMs: 45_000,
        activeMs: 41_000,
        waitingOnUserMs: 0,
        criticalPathMs: 45_000,
        turns: 2,
        calls: 1,
        costUsd: 0.62,
        pricedRuns: 2,
      },
      totals: {
        wallMs: 90_000,
        activeMs: 82_000,
        turns: 4,
        failedTurns: 0,
        cancelledTurns: 0,
        toolCalls: 6,
        failedToolCalls: 0,
        calls: 2,
        costUsd: 1.24,
      },
      runList: runList(runs, {
        wallMs: 45_000,
        activeMs: 41_000,
        turns: 2,
        costUsd: 0.62,
      }),
      agents: [
        agentStats('drafter', {
          workedMs: 60_000,
          runs: 2,
          turns: 2,
          toolCalls: 6,
          costUsd: 0.78,
        }),
        agentStats('checker', {
          workedMs: 22_000,
          runs: 2,
          turns: 2,
          toolCalls: 0,
          costUsd: 0.46,
        }),
      ],
      callEdges: 1,
      calls: [
        {
          caller: 'drafter',
          callee: 'checker',
          calls: 2,
          failedCalls: 0,
          totalMs: 22_000,
          avgMs: 11_000,
          maxMs: 11_000,
          workedMs: 22_000,
        },
      ],
    },
    hotspots: [
      {
        title: 'A pointless search and rewrite pass',
        node: 'drafter',
        why: 'After the first draft the drafter searches the changelog for breaking changes a second time and rewrites the draft. The second search finds nothing new in either run, and the rewrite changes no line: 18 of its 30 seconds a run.',
        items: ['W-1'],
      },
      {
        title: 'A leak the checker catches but nobody fixes',
        node: 'checker',
        why: 'The checker reports the internal ticket ACME-1182 in the draft both times, and the drafter ships the notes without acting on it.',
        items: ['W-2'],
      },
    ],
    items: [
      {
        id: 'W-1',
        target: 'team',
        territory: 'process',
        kind: 'instructions',
        location: 'drafter',
        title: "Drop the drafter's second search-and-rewrite pass",
        change:
          'Drafter instructions: "Search the changelog once. Write the notes in one pass; do not search again unless the checker asks."',
        evidence: [rerun(older), rerun(newer)],
        rootCause:
          'Nothing tells the drafter its first search is enough, so it repeats it before every hand-off.',
        impact: {
          minutesSaved: 0.3,
          costSavedUsd: 0.15,
          basis: "The drafter's second pass took 18 s and $0.15 in both runs.",
          confidence: 4,
          outcome: 'drafter 30 s → 12 s a run',
        },
        risk: {
          level: 'low',
          note: 'A breaking change added after the first search would be missed; the checker still reads the merged list.',
        },
      },
      {
        id: 'W-2',
        target: 'team',
        territory: 'process',
        kind: 'instructions',
        location: 'drafter',
        title: 'Fix what the checker flags before reporting done',
        change:
          'Drafter instructions: "When the checker flags a line, fix it and send the draft back once before you report the notes ready."',
        evidence: [leak(older), leak(newer)],
        rootCause:
          "The checker's answer goes back to the drafter, whose instructions end at the hand-off.",
        impact: {
          minutesSaved: -0.2,
          costSavedUsd: -0.1,
          basis:
            'One more drafter turn and one more check, priced from these runs.',
          confidence: 4,
          outcome: 'leaks shipped 2 → 0',
        },
        risk: {
          level: 'low',
          note: 'Adds a round when the checker is wrong; the drafter may still ship with a note.',
        },
      },
    ],
    members: [
      {
        member: 'drafter',
        usefulness: 5,
        quality: 3,
        verdict: 'tune',
        summary:
          'Writes every word that ships, but spends a third of its time on a pass that changes nothing and ignores the checker.',
        evidence: [rerun(newer)],
        items: ['W-1', 'W-2'],
      },
      {
        member: 'checker',
        usefulness: 4,
        quality: 5,
        verdict: 'keep',
        summary: 'Finds the leak in both runs within 11 seconds.',
        evidence: [leak(newer)],
        items: [],
      },
    ],
    sourceRunId: newer.runId,
    sourceKind: 'team',
  };
}

/** The docs team's card: three members marked, Echo removed by W-1. */
function docsCard(runs: AnalysedPair): RecommendationsPayload {
  const [older, newer] = runs;
  const repeat = (run: AnalysedReadmeRun) =>
    evidence(
      run,
      'echo',
      seqOf(run.items, 'call_result', 'again, as the writer wrote it'),
      'Here is the draft again, as the writer wrote it.',
    );
  const review = (run: AnalysedReadmeRun) =>
    evidence(
      run,
      'reviewer',
      seqOf(run.items, 'call_result', 'Accurate'),
      'Accurate. One screenshot is out of date.',
    );
  const draft = (run: AnalysedReadmeRun) =>
    evidence(
      run,
      'writer',
      seqOf(run.items, 'message', 'page is drafted'),
      'The page is drafted.',
    );
  return {
    summary:
      'Two runs. The writer and the reviewer carry the work; Echo restates the draft word for word and adds nothing the reviewer uses.',
    timing: null,
    teamStats: {
      runs: 2,
      population: {
        runs: 2,
        perRun: {
          costUsd: 0.57,
          pricedRuns: 2,
          workedMs: 47_000,
          timedRuns: 2,
          turns: 3,
        },
      },
      perRun: {
        wallMs: 52_000,
        activeMs: 47_000,
        waitingOnUserMs: 0,
        criticalPathMs: 52_000,
        turns: 3,
        calls: 2,
        costUsd: 0.57,
        pricedRuns: 2,
      },
      totals: {
        wallMs: 104_000,
        activeMs: 94_000,
        turns: 6,
        failedTurns: 0,
        cancelledTurns: 0,
        toolCalls: 0,
        failedToolCalls: 0,
        calls: 4,
        costUsd: 1.14,
      },
      runList: runList(runs, {
        wallMs: 52_000,
        activeMs: 47_000,
        turns: 3,
        costUsd: 0.57,
      }),
      agents: [
        agentStats('writer', {
          workedMs: 48_000,
          runs: 2,
          turns: 2,
          toolCalls: 0,
          costUsd: 0.54,
        }),
        agentStats('reviewer', {
          workedMs: 28_000,
          runs: 2,
          turns: 2,
          toolCalls: 0,
          costUsd: 0.36,
        }),
        agentStats('echo', {
          workedMs: 18_000,
          runs: 2,
          turns: 2,
          toolCalls: 0,
          costUsd: 0.24,
        }),
      ],
      callEdges: 2,
      calls: [
        {
          caller: 'writer',
          callee: 'reviewer',
          calls: 2,
          failedCalls: 0,
          totalMs: 28_000,
          avgMs: 14_000,
          maxMs: 14_000,
          workedMs: 28_000,
        },
        {
          caller: 'writer',
          callee: 'echo',
          calls: 2,
          failedCalls: 0,
          totalMs: 18_000,
          avgMs: 9_000,
          maxMs: 9_000,
          workedMs: 18_000,
        },
      ],
    },
    hotspots: [
      {
        title: 'Echo repeats the draft',
        node: 'echo',
        why: "Echo's whole answer is the writer's draft again, and the reviewer reads the writer's draft directly.",
        items: ['W-1'],
      },
    ],
    items: [
      {
        id: 'W-1',
        target: 'team',
        territory: 'process',
        kind: 'member',
        location: 'echo',
        title: "Remove Echo; the writer's draft goes straight to the reviewer",
        change: "Remove the member echo and the writer's call to it.",
        evidence: [repeat(older), repeat(newer)],
        rootCause:
          'Echo was added to restate drafts for a reviewer that now reads them directly.',
        impact: {
          minutesSaved: 0.15,
          costSavedUsd: 0.12,
          basis: "Echo's turn took 9 s and $0.12 in both runs.",
          confidence: 5,
          outcome: 'calls per run 2 → 1',
        },
        risk: { level: 'low', note: 'Nothing reads its answer.' },
      },
    ],
    members: [
      {
        member: 'writer',
        usefulness: 5,
        quality: 5,
        verdict: 'keep',
        summary:
          'Writes every page that ships, accepted first time in both runs.',
        evidence: [draft(newer)],
        items: [],
      },
      {
        member: 'reviewer',
        usefulness: 3,
        quality: 5,
        verdict: 'keep',
        summary:
          'Its one finding, the stale screenshot, was right; the pages needed little review.',
        evidence: [review(newer)],
        items: [],
      },
      {
        member: 'echo',
        usefulness: 1,
        quality: 2,
        verdict: 'remove',
        summary:
          "Only repeats the writer's draft; the reviewer never reads its answer.",
        evidence: [repeat(older), repeat(newer)],
        items: ['W-1'],
      },
    ],
    sourceRunId: newer.runId,
    sourceKind: 'team',
  };
}

interface TeamAnalysisSpec {
  id: string;
  title: string;
  minutesAgo: number;
  slug: string;
  runs: AnalysedPair;
  card: RecommendationsPayload;
  /** The W- ids the user applied, marked applied. */
  applied: string[];
}

function writeTeamAnalysis(em: EntityManager, spec: TeamAnalysisSpec): void {
  const items: SeedItem[] = [
    say(
      `Analyze the last ${spec.runs.length} runs of this team and suggest improvements.`,
    ),
    reply(
      'Here is where the time and money went, how each member did, and what to change.',
    ),
    { kind: 'recommendations', payload: spec.card },
  ];
  const cardSeq = items.length;
  if (spec.applied.length > 0) {
    items.push(
      {
        kind: 'message',
        role: 'user',
        payload: {
          text: `Apply ${spec.applied.join(', ')}.`,
          apply: { cardSeq, ids: spec.applied },
        },
      },
      {
        kind: 'recommendation_outcome',
        payload: {
          cardSeq,
          outcomes: spec.applied.map((id) => ({
            id,
            status: 'applied',
            note: 'Saved to the team; the old file is backed up.',
          })),
        },
      },
      reply('Applied. The team file is saved, and the old one is backed up.'),
    );
  }
  items.push(
    turnDone({
      costUsd: 0.88,
      durationMs: 212_000,
      inputTokens: 41_000,
      outputTokens: 9_000,
      cacheReadTokens: 380_000,
    }),
  );
  writeChat(em, {
    id: spec.id,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd: ACME_WEB,
    items,
  });
  const runId = fixtureId(spec.id);
  Object.assign(em.getUnitOfWork().getById(Run, runId) ?? {}, {
    model: OPUS,
    analysisTeamSlug: spec.slug,
    analysisRuns: writeAnalysedRuns(
      spec.runs.map((run) => ({
        runId: run.runId,
        snapshotSeq: run.items.length,
        working: false,
      })),
    ),
  });
  recordTurns(em, {
    runId,
    minutesAgo: spec.minutesAgo,
    cwd: ACME_WEB,
    items,
    agentKind: AgentKind.Claude,
    model: OPUS,
  });
}

function writeAnalysedTeamRuns(
  em: EntityManager,
  prefix: string,
  team: { slug: string; doc: Team; models: MemberModels },
  runs: readonly [
    { title: string; spec: TeamRunSpec },
    { title: string; spec: TeamRunSpec },
  ],
): AnalysedPair {
  const write = (
    run: { title: string; spec: TeamRunSpec },
    index: number,
  ): AnalysedReadmeRun => {
    const id = `${prefix}-${index + 1}`;
    const items = writeReadmeTeamRun(em, {
      id,
      title: run.title,
      cwd: ACME_WEB,
      team: {
        ...team,
        members: Object.entries(team.models).map(([memberId, member]) => ({
          id: memberId,
          agentKind: member.agentKind,
        })),
      },
      run: run.spec,
      archived: true,
    });
    return { runId: fixtureId(id), title: run.title, items };
  };
  return [write(runs[0], 0), write(runs[1], 1)];
}

/** A date `days` from today, as a card's due date is stored. */
function dayFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

const RELEASE_REPORT = [
  '## Done',
  '',
  '- Implemented and covered by tests.',
  '- Preview verified in the browser.',
  '',
  'The dashboard is published beside the chat and republishes as blockers land.',
].join('\n');

function writeBoard(
  em: EntityManager,
  web: Parameters<typeof writeBoardCard>[1],
  api: Parameters<typeof writeBoardCard>[1],
  offlineRunId: string,
): void {
  const at = new Date(Date.now() - 6 * 86_400_000);
  const cards: Parameters<typeof writeBoardCard>[2][] = [
    {
      key: 'readme-web-11',
      type: 'epic',
      number: 11,
      status: 'in_progress',
      title: 'Checkout never loses an order',
      description:
        'A customer whose signal drops, tab closes or payment is sent twice still gets exactly one order.',
      priority: 'high',
      unstarted: true,
    },
    {
      key: 'readme-web-1',
      type: 'bug',
      number: 1,
      status: 'backlog',
      title: 'Dark-mode contrast on the pricing table',
      description: 'The discount column drops below 4.5:1 in the dark theme.',
      priority: 'low',
      labels: ['design'],
      unstarted: true,
    },
    {
      key: 'readme-web-2',
      number: 2,
      status: 'backlog',
      title: 'Remove the legacy cart endpoint',
      description:
        'Nothing has called /v1/cart/legacy since September; remove it and its tests.',
      labels: ['cleanup'],
      unstarted: true,
    },
    {
      key: 'readme-web-3',
      type: 'bug',
      number: 3,
      status: 'todo',
      title: 'Safari date picker drops the time zone',
      description:
        'Picking a delivery slot in Safari saves it in UTC, so the courier sees the wrong hour.',
      priority: 'urgent',
      labels: ['checkout'],
      dueDate: dayFromNow(2),
      unstarted: true,
    },
    {
      key: 'readme-web-4',
      epic: 'readme-web-11',
      type: 'bug',
      number: 4,
      status: 'todo',
      title: 'Guest cart merge trusts the client cart id',
      description:
        'POST /cart/merge accepts any cart id the client sends; check it belongs to the session.',
      priority: 'high',
      labels: ['security'],
      unstarted: true,
    },
    {
      key: 'readme-web-5',
      type: 'improvement',
      number: 5,
      status: 'todo',
      title: 'Lazy-load the chart library',
      description:
        'The chart library ships in the main chunk; move it behind the reports route.',
      priority: 'medium',
      labels: ['perf'],
      unstarted: true,
    },
    {
      key: 'readme-web-6',
      epic: 'readme-web-11',
      type: 'feature',
      number: 6,
      status: 'in_progress',
      title: 'Webhook replay protection',
      description:
        'Reject payment callbacks older than five minutes or seen before.',
      priority: 'urgent',
      labels: ['security', 'payments'],
      unstarted: true,
    },
    {
      key: 'readme-web-7',
      type: 'feature',
      number: 7,
      status: 'in_progress',
      title: 'Offline cache on SQLite wasm',
      description:
        'The field app keeps working with no signal: reads and writes go to SQLite in the browser.',
      priority: 'high',
      runId: offlineRunId,
    },
    {
      key: 'readme-web-8',
      number: 8,
      status: 'in_review',
      title: 'Release dashboard for v2.4',
      description:
        'Merged, blocking and QA status per area, republished as work lands.',
      priority: 'medium',
      labels: ['release'],
      runId: README_RELEASE_RUN_ID,
      report: {
        markdown: RELEASE_REPORT,
        reportedAt: new Date(Date.now() - 18 * 60_000),
      },
    },
    {
      key: 'readme-web-9',
      type: 'feature',
      number: 9,
      status: 'in_review',
      title: 'Translate the checkout into German',
      description:
        'All checkout strings are extracted, and support reviewed the German copy.',
      priority: 'low',
      labels: ['i18n'],
      unstarted: true,
    },
    {
      key: 'readme-web-10',
      epic: 'readme-web-11',
      type: 'bug',
      number: 10,
      status: 'done',
      title: 'Fix the flaky payment webhook test',
      description: 'Pin both clocks in the webhook retry test.',
      priority: 'medium',
      unstarted: true,
    },
  ];
  const apiCards: Parameters<typeof writeBoardCard>[2][] = [
    {
      key: 'readme-api-1',
      type: 'feature',
      number: 1,
      status: 'in_progress',
      title: 'Rate limits per API key',
      description:
        'One noisy key no longer slows down the others: each key has its own limit.',
      priority: 'medium',
      labels: ['limits'],
      unstarted: true,
    },
    {
      key: 'readme-api-2',
      type: 'bug',
      number: 2,
      status: 'todo',
      title: 'Paging skips a row when items are deleted',
      description:
        'A page asked for after a delete starts one row late; page by id instead.',
      priority: 'high',
      labels: ['orders'],
      unstarted: true,
    },
    {
      key: 'readme-api-3',
      type: 'improvement',
      number: 3,
      status: 'todo',
      title: 'Describe every error code in the reference',
      description: 'Each code says what went wrong and what to send instead.',
      priority: 'low',
      labels: ['docs'],
      unstarted: true,
    },
  ];
  for (const card of cards) {
    writeBoardCard(em, web, card, at);
  }
  for (const card of apiCards) {
    writeBoardCard(em, api, card, at);
  }
}

/**
 * A month of spend for the Stats page: one to three threads a day across both
 * projects and every CLI, recorded as threads the user has since deleted, so
 * they count on the page without crowding the chat list.
 */
function writeSpendHistory(em: EntityManager): void {
  let state = 7;
  const next = (): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
  const FALLBACK_PROFILE = {
    below: 1,
    agentKind: AgentKind.Claude,
    model: OPUS,
  };
  const profiles = [
    { below: 0.6, agentKind: AgentKind.Claude, model: OPUS },
    { below: 0.75, agentKind: AgentKind.Claude, model: SONNET },
    { below: 0.9, agentKind: AgentKind.Codex, model: CODEX_MODEL },
    { below: 1, agentKind: AgentKind.CursorAgent, model: CURSOR_MODEL },
  ];
  const now = Date.now();
  for (let day = 1; day <= 29; day += 1) {
    const threads = 1 + Math.floor(next() * 3);
    for (let thread = 1; thread <= threads; thread += 1) {
      const roll = next();
      const profile =
        profiles.find((entry) => roll < entry.below) ?? FALLBACK_PROFILE;
      const cwd = next() < 0.55 ? ACME_WEB : ACME_API;
      const teamName = next() < 0.25 ? DEV_TEAM.name : null;
      const start =
        now - day * 86_400_000 + (9 + Math.floor(next() * 8)) * 3_600_000;
      const turns = 2 + Math.floor(next() * 5);
      for (let turn = 0; turn < turns; turn += 1) {
        const inputTokens = 6_000 + Math.floor(next() * 30_000);
        em.create(UsageEvent, {
          runId: fixtureId(`stand-readme-history-${day}-${thread}`),
          memberId: null,
          seq: turn + 1,
          occurredAt: new Date(start + turn * 7 * 60_000),
          agentKind: profile.agentKind,
          model: profile.model,
          cwd,
          teamName,
          costUsd: Math.round((0.25 + next() * 1.25) * 100) / 100,
          inputTokens,
          outputTokens: Math.round(inputTokens / 6),
          cacheReadTokens: inputTokens * 9,
          cacheCreationTokens: Math.round(inputTokens / 2),
          durationMs: 40_000 + Math.floor(next() * 200_000),
          numTurns: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
    }
  }
}

const SHARE_PLACES = [
  {
    kind: 'gcs',
    id: 'readme-gcs',
    name: 'Acme docs (GCS)',
    linkBase: 'https://storage.googleapis.com/acme-shared-pages/pages',
    bucket: 'acme-shared-pages',
    prefix: 'pages',
  },
  {
    kind: 's3',
    id: 'readme-s3',
    name: 'Acme reports (S3)',
    linkBase: 'https://acme-reports.s3.amazonaws.com',
    bucket: 'acme-reports',
  },
] as const;

const INBOX_TURN: Turn = {
  costUsd: 0.58,
  durationMs: 132_000,
  inputTokens: 18_000,
  outputTokens: 3_200,
  cacheReadTokens: 140_000,
};

/** A thread that finished and left the user one thing to do, as the Inbox shows it. */
function writeInboxThread(
  em: EntityManager,
  place: { projectId: string; groupId: string },
  spec: {
    id: string;
    title: string;
    minutesAgo: number;
    cwd: string;
    request: string;
    summary: string;
    needsYou: string;
    report: string;
  },
): void {
  const items = writeFinishedThread(em, spec.cwd, {
    id: spec.id,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    before: [say(spec.request)],
    summary: spec.summary,
    needsYou: spec.needsYou,
    report: spec.report,
    extra: { groupId: place.groupId },
    closingTurn: turnDone(INBOX_TURN),
  });
  patchRun(em, fixtureId(spec.id), {
    projectId: place.projectId,
    projectSource: 'folder',
  });
  Object.assign(em.getUnitOfWork().getById(Run, fixtureId(spec.id)) ?? {}, {
    model: SONNET,
  });
  recordTurns(em, {
    runId: fixtureId(spec.id),
    minutesAgo: spec.minutesAgo,
    cwd: spec.cwd,
    items,
    agentKind: AgentKind.Claude,
    model: SONNET,
  });
}

/** One paired phone in the Electron side's device list; its token is invented, so it opens nothing. */
function writePairedPhone(userDataDir: string): void {
  const now = Date.now();
  writeFileSync(
    join(userDataDir, 'remote-devices.json'),
    JSON.stringify(
      [
        {
          id: 'readme-iphone',
          tokenHash: createHash('sha256').update('readme-iphone').digest('hex'),
          label: 'iPhone',
          pairedAt: new Date(now - 6 * 86_400_000).toISOString(),
          lastSeenAt: new Date(now - 4 * 60_000).toISOString(),
        },
      ],
      null,
      2,
    ),
    { mode: 0o600 },
  );
}

/** What the README's settings shots show: sharing places, run configurations and fast actions, in the light theme. */
function writeReadmeSettings(userDataDir: string): void {
  const runConfig = (
    id: string,
    name: string,
    cwd: string,
    target: string,
    model: string | null,
    effort: string | null,
  ) => ({
    id,
    name,
    cwd,
    branch: null,
    target,
    model,
    effort,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
  });
  updateStandSettings(userDataDir, (settings) => ({
    ...settings,
    theme: 'light',
    featureGuideShown: true,
    mcpMigrationOffered: true,
    practice: {
      startedAt: null,
      steps: {},
      sample: {
        folder: null,
        runIds: [],
        groupIds: [],
        groupIdsAtStart: [],
        projectId: null,
        configIds: [],
        teamSlug: null,
      },
      outcome: 'open',
      panelHidden: false,
      offerShown: true,
      chipRemoved: false,
    },
    sharing: {
      destinations: SHARE_PLACES,
      defaultDestinationId: 'readme-gcs',
      agentsMayShare: false,
      autoRevokeAfterDays: 30,
    },
    runConfigs: [
      runConfig(
        'readme-frontend',
        'Frontend polish · Opus, high effort',
        ACME_WEB,
        'claude',
        OPUS,
        'high',
      ),
      runConfig(
        'readme-bug-bash',
        'API bug bash · Codex',
        ACME_API,
        'codex',
        null,
        null,
      ),
      runConfig(
        'readme-quick',
        'Quick question · Cursor',
        ACME_WEB,
        'cursor-agent',
        null,
        null,
      ),
    ],
    fastActions: [
      {
        id: 'readme-tests',
        name: 'Write tests',
        description: 'Write tests for the change on this branch and run them.',
      },
      {
        id: 'readme-review',
        name: 'Review my diff',
        description: 'Review the diff against main for bugs and missing tests.',
      },
      {
        id: 'readme-pr',
        name: 'Open a draft PR',
        description: 'Commit the work, push it and open a draft pull request.',
      },
      {
        id: 'readme-explain',
        name: 'Explain it',
        description:
          'Explain how this part of the code works, with file references.',
      },
    ],
  }));
}

/** Writes the README's world. The team library, the lead's picture and the shared page follow in {@link finishReadme}. */
export function writeReadme(
  em: EntityManager,
  _cwd: string,
  userDataDir: string,
): void {
  const at = new Date(Date.now() - 20 * 86_400_000);
  const web = writeBoardProject(
    em,
    {
      key: 'readme-acme-web',
      name: 'acme-web',
      taskKey: 'WEB',
      folder: ACME_WEB,
      taskCounter: 11,
      description: 'The customer storefront: catalog, cart and checkout.',
      autopilotEnabled: false,
    },
    at,
  );
  const api = writeBoardProject(
    em,
    {
      key: 'readme-acme-api',
      name: 'acme-api',
      taskKey: 'API',
      folder: ACME_API,
      taskCounter: 3,
      description: 'The public API and the payment webhooks.',
      autopilotEnabled: false,
    },
    at,
  );
  const group = (
    key: string,
    name: string,
    color: 'orange' | 'teal',
    position: number,
  ): string => {
    const id = fixtureId(`stand-readme-group-${key}`);
    em.create(RunGroup, {
      id,
      name,
      color,
      position,
      collapsed: false,
      createdAt: at,
      updatedAt: at,
    });
    return id;
  };
  const webPlace = {
    projectId: web.id,
    groupId: group('acme-web', 'acme-web', 'orange', 0),
  };
  const apiPlace = {
    projectId: api.id,
    groupId: group('acme-api', 'acme-api', 'teal', 1),
  };
  web.groupId = webPlace.groupId;
  api.groupId = apiPlace.groupId;

  writeReadmeChat(
    em,
    {
      id: 'stand-readme-rate-limit',
      title: 'Add rate limiting to the public API',
      minutesAgo: 6,
      cwd: ACME_API,
      agentKind: AgentKind.Claude,
      model: OPUS,
      items: rateLimitItems(),
      context: { tokens: 46_800, windowTokens: 200_000 },
    },
    apiPlace,
  );
  writeReadmeChat(
    em,
    {
      id: 'stand-readme-webhook-flake',
      title: 'Why does the payment webhook flake?',
      minutesAgo: 24 * 60,
      cwd: ACME_API,
      agentKind: AgentKind.Claude,
      model: SONNET,
      items: webhookFlakeItems(),
    },
    apiPlace,
  );
  const pageKey = mintToken();
  writeReleasePage(userDataDir, pageKey);
  writeReadmeChat(
    em,
    {
      id: 'stand-readme-release',
      runId: README_RELEASE_RUN_ID,
      title: 'Release dashboard for v2.4',
      minutesAgo: 20,
      cwd: ACME_WEB,
      agentKind: AgentKind.Claude,
      model: OPUS,
      items: releaseDashboardItems(pageKey),
    },
    webPlace,
  );
  writeReadmeChat(
    em,
    {
      id: 'stand-readme-security',
      title: 'Security review of the checkout flow',
      minutesAgo: 44,
      cwd: ACME_WEB,
      agentKind: AgentKind.Claude,
      model: OPUS,
      items: securityReviewItems(),
    },
    webPlace,
  );
  const offline = writeReadmeChat(
    em,
    {
      id: 'stand-readme-offline-cache',
      title: 'Pick a store for the offline cache',
      minutesAgo: 120,
      cwd: ACME_WEB,
      agentKind: AgentKind.CursorAgent,
      model: CURSOR_MODEL,
      items: offlineCacheItems(),
    },
    webPlace,
  );
  writeReadmeChat(
    em,
    {
      id: 'stand-readme-bundle-size',
      title: 'Track the renderer bundle size',
      minutesAgo: 300,
      cwd: ACME_WEB,
      agentKind: AgentKind.Codex,
      model: CODEX_MODEL,
      items: bundleSizeItems(),
    },
    webPlace,
  );
  writeReadmeTeamRun(em, {
    id: 'stand-readme-saved-searches',
    title: 'Saved searches on the orders page',
    cwd: ACME_WEB,
    team: DEV_TEAM_REF,
    run: savedSearchesRun(),
    groupId: webPlace.groupId,
    projectId: web.id,
  });
  writeReadmeTeamRun(em, {
    id: 'stand-readme-csv-export',
    title: 'Export orders as CSV',
    cwd: ACME_WEB,
    team: DEV_TEAM_REF,
    run: csvExportRun(),
    groupId: webPlace.groupId,
    projectId: web.id,
  });

  const releaseNotesRuns = writeAnalysedTeamRuns(
    em,
    'stand-readme-release-notes',
    {
      slug: RELEASE_NOTES_TEAM_SLUG,
      doc: RELEASE_NOTES_TEAM,
      models: RELEASE_NOTES_MODELS,
    },
    [
      {
        title: 'Release notes for 2.3',
        spec: releaseNotesRun('2.3', 8 * 86_400),
      },
      { title: 'Release notes for 2.4', spec: releaseNotesRun('2.4', 86_400) },
    ],
  );
  writeTeamAnalysis(em, {
    id: 'stand-readme-analysis-release-notes',
    title: 'Analysis: Release notes team',
    minutesAgo: 90,
    slug: RELEASE_NOTES_TEAM_SLUG,
    runs: releaseNotesRuns,
    card: releaseNotesCard(releaseNotesRuns),
    applied: [],
  });
  const docsRuns = writeAnalysedTeamRuns(
    em,
    'stand-readme-docs',
    { slug: DOCS_TEAM_SLUG, doc: DOCS_TEAM, models: DOCS_MODELS },
    [
      { title: 'Guide page: sharing', spec: docsRun('sharing', 6 * 86_400) },
      {
        title: 'Guide page: remote access',
        spec: docsRun('remote access', 3 * 86_400),
      },
    ],
  );
  writeTeamAnalysis(em, {
    id: 'stand-readme-analysis-docs',
    title: 'Analysis: Docs team',
    minutesAgo: 150,
    slug: DOCS_TEAM_SLUG,
    runs: docsRuns,
    card: docsCard(docsRuns),
    applied: ['W-1'],
  });

  writeReadmeTeamRun(em, {
    id: 'stand-readme-partial-refunds',
    title: 'Partial refunds on the order page',
    cwd: ACME_WEB,
    team: DEV_TEAM_REF,
    run: partialRefundsRun(),
    groupId: webPlace.groupId,
    projectId: web.id,
  });
  const retryRequest = fixtureId('stand-readme-retry-request');
  writeReadmeChat(
    em,
    {
      id: 'stand-readme-retry-policy',
      title: 'Retry policy for the webhook queue',
      minutesAgo: 9,
      cwd: ACME_API,
      agentKind: AgentKind.Claude,
      model: SONNET,
      items: [
        say('Failed webhook deliveries are dropped. Add retries to the queue.'),
        reply(
          'The queue can retry in two ways. I need your choice before I change the worker.',
        ),
        questionCardItem(retryRequest, RETRY_QUESTIONS),
      ],
      pendingQuestion: { requestId: retryRequest, questions: RETRY_QUESTIONS },
    },
    apiPlace,
  );
  writeInboxThread(em, apiPlace, {
    id: 'stand-readme-sdk-upgrade',
    title: 'Upgrade the payment SDK to v5',
    minutesAgo: 12,
    cwd: ACME_API,
    request: 'Upgrade the payment SDK to v5 and keep the webhooks working.',
    summary:
      'The payment SDK is on v5 and every webhook test passes. Draft pull request #489 is open.',
    needsYou: 'Read the migration note in #489 and mark it ready for review.',
    report:
      'Done. v5 renames two webhook events; the handlers now accept both names, and the migration note in #489 explains the switch-over.',
  });
  writeInboxThread(em, webPlace, {
    id: 'stand-readme-checkout-a11y',
    title: 'Accessibility pass on checkout',
    minutesAgo: 35,
    cwd: ACME_WEB,
    request: 'Run an accessibility pass on the checkout and fix what you find.',
    summary: 'Fixed 14 of 16 contrast and label problems on the checkout.',
    needsYou:
      'Decide on the last two: both need a darker brand orange on buttons.',
    report:
      'Fourteen problems are fixed. The last two need the brand orange darkened on buttons, which is a design call.',
  });
  const managerTurns = managerItems();
  writeChat(em, {
    id: 'stand-readme-manager',
    title: 'Command center',
    minutesAgo: 2,
    cwd: ACME_WEB,
    items: managerTurns,
    extra: { commandCenter: true },
  });
  Object.assign(
    em.getUnitOfWork().getById(Run, fixtureId('stand-readme-manager')) ?? {},
    { model: SONNET },
  );
  recordTurns(em, {
    runId: fixtureId('stand-readme-manager'),
    minutesAgo: 2,
    cwd: ACME_WEB,
    items: managerTurns,
    agentKind: AgentKind.Claude,
    model: SONNET,
  });
  writeSchedules(em, web.id);

  writeBoard(em, web, api, offline);
  writeSpendHistory(em);
  writeReadmeSettings(userDataDir);
  writePairedPhone(userDataDir);
}

/** The team library with the lead's picture, the shared page, and a thread row for each deleted thread of the spend history. */
export async function finishReadme(
  em: EntityManager,
  context: { teamsDir?: string; userDataDir: string },
): Promise<void> {
  const avatars = new AvatarStoreService(new RunDao(em), {
    root: join(context.userDataDir, 'avatars'),
    teamsDir: context.teamsDir,
  });
  const picture = await avatars.save(
    readFileSync(join(REPO_ROOT, 'apps', 'ui', 'resources', 'icon.png')),
  );
  const teams = new TeamStoreService({ teamsDir: context.teamsDir });
  await teams.save(
    DEV_TEAM_SLUG,
    TeamSchema.parse({
      ...DEV_TEAM,
      members: DEV_TEAM.members.map((member) =>
        member.id === 'ada'
          ? { ...member, avatar: { kind: 'picture', value: picture } }
          : member,
      ),
    }),
  );
  await teams.save(RELEASE_NOTES_TEAM_SLUG, RELEASE_NOTES_TEAM);
  await teams.save(DOCS_TEAM_SLUG, DOCS_TEAM);

  const [place] = SHARE_PLACES;
  em.create(ArtifactShare, {
    runId: README_RELEASE_RUN_ID,
    artifactId: RELEASE_ARTIFACT,
    title: 'v2.4 release dashboard',
    destination: JSON.stringify(place),
    objectId: 'k3f9q2m7',
    linkBase: place.linkBase,
    sharedVersion: 1,
    sharedBy: 'user',
    status: 'live',
    createdAt: new Date(Date.now() - 2 * 86_400_000),
    updatedAt: new Date(Date.now() - 2 * 86_400_000),
  });
  await em.flush();

  const activity = new UsageActivityDao(em);
  const rows = await em.find(
    UsageEvent,
    { runId: { $like: `${fixtureId('stand-readme-history-')}%` }, seq: 1 },
    { fields: ['runId', 'occurredAt'] },
  );
  for (const row of rows) {
    await activity.insertThreadOnce(row.runId, row.occurredAt, em);
  }
  const opened = [...rows]
    .sort((a, b) => a.runId.localeCompare(b.runId))
    .filter((_, index) => index % 3 === 0);
  for (const [index, row] of opened.entries()) {
    const number = 440 + index * 3;
    await activity.insertPullRequestOnce(
      {
        runId: row.runId,
        owner: 'acme',
        repo: 'acme-web',
        number,
        url: `https://github.com/acme/acme-web/pull/${number}`,
        occurredAt: row.occurredAt,
      },
      em,
    );
  }
  await seedUsageDetails(em, activity, rows);
}

/** What the Usage page's details pages count, beside the turns and pull requests above. */
async function seedUsageDetails(
  em: EntityManager,
  activity: UsageActivityDao,
  rows: readonly Pick<UsageEvent, 'runId' | 'occurredAt'>[],
): Promise<void> {
  // Nothing else clears these rows of the history runs, and a second seed must not double them.
  const runIds = rows.map((row) => row.runId);
  await em.nativeDelete(ToolCallEvent, { runId: { $in: runIds } });
  await em.nativeDelete(Goal, { runId: { $in: runIds } });
  await em.nativeDelete(UsageActivity, {
    runId: { $in: runIds },
    kind: 'lines',
  });
  const ledger = new MetricLedgerDao(em);
  const tools: [tool: string, mcpServer: string | null, calls: number][] = [
    ['Read', null, 11],
    ['Bash', null, 7],
    ['Edit', null, 4],
    ['codegraph_explore', 'codegraph', 2],
    ['show_chart', 'geniro', 1],
  ];
  const ordered = [...rows].sort((a, b) => a.runId.localeCompare(b.runId));
  for (const [index, { runId, occurredAt }] of ordered.entries()) {
    await activity.markMetricsMeasured(runId, em);
    await ledger.upsertThreadOutcome(
      {
        runId,
        occurredAt,
        teamSlug: null,
        memberId: null,
        seq: 1,
        kind:
          index % 23 === 0
            ? 'abandoned'
            : index % 9 === 0
              ? 'failed'
              : index % 7 === 0
                ? 'partial'
                : 'success',
      },
      em,
    );
    let seq = 1;
    for (const [tool, mcpServer, calls] of tools) {
      for (let call = 0; call < calls; call += 1) {
        seq += 1;
        em.create(ToolCallEvent, {
          runId,
          seq,
          occurredAt,
          agentKind: AgentKind.Claude,
          tool,
          mcpServer,
          ok: call % 8 !== 7,
          durationMs: 900 + call * 100,
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      }
    }
    if (index % 3 === 0) {
      em.create(Goal, {
        runId,
        number: 1,
        text: 'Ship the change with its tests',
        source: 'agent',
        status: index % 4 === 0 ? 'not_achieved' : 'achieved',
        createdAt: occurredAt,
        updatedAt: occurredAt,
      });
    }
    await activity.insertLineSnapshot(
      {
        runId,
        lineKey: `usage-${index}`,
        occurredAt,
        linesAdded: 40 + (index % 7) * 60,
        linesRemoved: 10 + (index % 5) * 30,
        partial: false,
      },
      em,
    );
  }
  const usage = new UsageEventDao(em);
  const ownRequests = [
    { purpose: 'lessons', costUsd: 1.84, turn: true },
    { purpose: 'lessons_check', costUsd: 0.31, turn: true },
    { purpose: 'suggested_reply', costUsd: 0.08, turn: false },
    { purpose: 'thread_title', costUsd: 0.12, turn: false },
    { purpose: 'memory_question', costUsd: 0.05, turn: false },
    { purpose: 'plugin', costUsd: 0.09, turn: false },
  ] as const;
  for (const [index, { purpose, costUsd, turn }] of ownRequests.entries()) {
    const row: Omit<UsageEventInput, 'seq'> = {
      runId: fixtureId(`stand-readme-usage-${purpose}`),
      memberId: null,
      occurredAt: new Date(Date.now() - (index + 1) * 86_400_000),
      agentKind: AgentKind.Claude,
      model: SONNET,
      cwd: null,
      teamName: null,
      purpose,
      costUsd,
      estimatedCostUsd: null,
      inputTokens: 9000,
      outputTokens: 300,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      thinkingTokens: null,
      durationMs: 20_000,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: 1,
    };
    await (turn
      ? usage.recordOnce({ ...row, seq: 1 }, em)
      : usage.recordSideSpend(row, em));
  }
  await em.flush();
}
