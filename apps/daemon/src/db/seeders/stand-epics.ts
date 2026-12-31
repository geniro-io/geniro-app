import type { EntityManager } from '@mikro-orm/sqlite';

import {
  HOST_PLAN_EPIC_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
  type HostQuestion,
} from '../../v1/agents/chat.types';
import { HOST_MCP_SERVER_NAME } from '../../v1/agents/utils/host-question';
import type { Project } from '../../v1/projects/entity/project.entity';
import { PROJECT_FAILURE_BREAKER_THRESHOLD } from '../../v1/projects/projects.types';
import { AgentKind } from '../../v1/runs/runs.types';
import { EpicCheck } from '../../v1/tasks/entity/epic-check.entity';
import { EpicPlan } from '../../v1/tasks/entity/epic-plan.entity';
import { LabelInstruction } from '../../v1/tasks/entity/label-instruction.entity';
import { TaskView } from '../../v1/tasks/entity/task-view.entity';
import type {
  EpicCheckResult,
  EpicPlanItem,
  EpicPlanState,
} from '../../v1/tasks/epics.types';
import type {
  InstructionKind,
  TaskHandoff,
  TaskType,
  TaskViewFilter,
} from '../../v1/tasks/tasks.types';
import { type Team, TeamSchema } from '../../v1/teams/teams.types';
import { writeProjectRepo } from './fixture-changes-repo';
import {
  type BoardCard,
  boardCardId,
  linkRun,
  patchSeededRun,
  questionCardItem,
  standProjectFolder,
  waitingQuestionExtra,
  writeBoardCard,
  writeBoardProject,
  writeFinishedThread,
  writeFlaggedThread,
} from './stand-seed-helpers';
import {
  fixtureId,
  type PullRequestRef,
  reply,
  say,
  type SeedItem,
  writeChat,
} from './ui-fixtures.seeder';

export const EPICS_TEAM_ID = 'stand-epics-team';

export const EPICS_TEAM: Team = TeamSchema.parse({
  name: 'Dev Team',
  members: [
    { id: 'max', name: 'Max', role: 'Manager', agent: 'claude' },
    { id: 'ada', name: 'Ada', role: 'Engineer', agent: 'claude' },
    { id: 'grace', name: 'Grace', role: 'QA', agent: 'claude' },
    { id: 'rosa', name: 'Rosa', role: 'Researcher', agent: 'claude' },
  ].map((member) => ({ ...member, approval: 'auto' })),
  triggers: [{ kind: 'first-message', member: 'max' }],
  instructionBlocks: [],
});

/**
 * The profile the working threads are stamped with. No boot touches another
 * profile's run, so their rows stay `running` with no agent behind them.
 */
export const WORKING_RUNS_PROFILE = 'stand-another-profile';

const publicPullRequest = (
  owner: string,
  repo: string,
  number: number,
): PullRequestRef => ({
  owner,
  repo,
  number,
  url: `https://github.com/${owner}/${repo}/pull/${number}`,
});

const note = (changed: string, follow: string, leftPlan = ''): TaskHandoff => ({
  changed,
  follow,
  leftPlan,
});

const web = (number: number): string => `epics-web-${number}`;
const api = (number: number): string => `epics-api-${number}`;
const runKey = (key: string): string => `stand-board-${key}`;

type Card = Omit<BoardCard, 'key' | 'report'> & { report?: string };

const WEB_EPICS: readonly Card[] = [
  {
    number: 40,
    type: 'epic',
    title: 'Checkout on one page',
    status: 'in_progress',
    priority: 'high',
    description:
      'A customer pays without leaving the page, on any device. Now every third one leaves between the address and the payment.',
    plannerRunId: fixtureId('stand-epics-plan-web-40'),
    unstarted: true,
  },
  {
    number: 47,
    type: 'epic',
    title: 'The courier app works without a signal',
    status: 'backlog',
    priority: 'medium',
    description:
      'A courier in a basement sees the day’s route and marks a delivery. Everything is sent when the signal is back.',
    plannerRunId: fixtureId('stand-epics-plan-web-47'),
    unstarted: true,
  },
  {
    number: 48,
    type: 'epic',
    title: 'Search that forgives typos',
    status: 'backlog',
    description: '“Snikers” finds sneakers.',
    unstarted: true,
  },
  {
    number: 30,
    type: 'epic',
    title: 'Dark theme',
    status: 'in_review',
    description: 'The shop is comfortable to read at night.',
    unstarted: true,
  },
];

const WEB_TASKS: readonly Card[] = [
  {
    number: 41,
    type: 'feature',
    title: 'Put the address and the payment on one page',
    status: 'done',
    epic: web(40),
    priority: 'high',
    description: 'One form instead of two pages. Keep the saved addresses.',
    report:
      'The address and the card are now one form. Old links to /checkout/payment open the same page.',
    handoff: note(
      'One component, CheckoutForm, holds both steps. The address is saved on blur.',
      'Add new fields to CheckoutForm, not to the old pages. Errors go through fieldError().',
      'The plan asked to delete the old pages. They still serve old links, so they stay until the last task.',
    ),
  },
  {
    number: 42,
    type: 'task',
    title: 'Move the checkout tests to Playwright',
    status: 'done',
    epic: web(40),
    description: 'The old suite cannot fill the card iframe.',
    report: '14 checkout tests run in Playwright in 48 seconds.',
    handoff: note(
      'Tests live in e2e/checkout. The card is filled through payFrame().',
      'Every task that touches the checkout adds a test there.',
    ),
  },
  {
    number: 43,
    type: 'feature',
    title: 'Keep the cart when the customer changes device',
    status: 'in_progress',
    epic: web(40),
    blockedBy: [web(41)],
    priority: 'high',
    labels: ['phone'],
    description:
      'A cart started on the phone is there on the laptop after sign-in. When both have items, merge them and keep the larger quantity.',
  },
  {
    number: 44,
    type: 'bug',
    title: 'Promo code disappears after a refresh',
    status: 'in_review',
    epic: web(40),
    blockedBy: [web(41)],
    priority: 'medium',
    labels: ['payments'],
    description:
      'Enter a promo code, refresh the page: the discount is gone and the total goes up.',
    report:
      'The code now lives in the saved cart. A test refreshes the page twice and checks the total.',
    handoff: note(
      'The cart has a promoCode field.',
      'Read the discount from the cart, not from the page address.',
    ),
  },
  {
    number: 45,
    type: 'improvement',
    title: 'Say what went wrong when a card is declined',
    status: 'todo',
    epic: web(40),
    blockedBy: [web(43), web(44)],
    labels: ['payments', 'auto'],
    description:
      'Now every refusal says “Payment failed”. Tell the customer what to do: another card, another amount, call the bank.',
    unstarted: true,
  },
  {
    number: 46,
    type: 'feature',
    title: 'Add Apple Pay',
    status: 'todo',
    epic: web(40),
    blockedBy: [web(43)],
    labels: ['payments', 'phone'],
    description: 'Show the button only where Apple Pay works.',
    unstarted: true,
  },
  {
    number: 52,
    type: 'bug',
    title: 'Delivery slot is saved in the wrong time zone',
    status: 'in_progress',
    priority: 'urgent',
    description:
      'Picking 10:00 in Safari saves 10:00 UTC, so the courier comes two hours late.',
  },
  {
    number: 54,
    type: 'research',
    title: 'Which e-signature service fits us',
    status: 'in_review',
    agentKind: AgentKind.Codex,
    description:
      'Compare three services on price, EU storage and an API for templates.',
    report:
      'Two services fit. The first keeps data in the EU and costs less under 500 documents a month.',
  },
  {
    number: 60,
    type: 'research',
    title: 'Why the sitemap lists closed pages',
    status: 'in_review',
    description: 'Search still sends people to products we stopped selling.',
    report:
      'The sitemap is built once a week and never drops a page. Two ways to fix it:\n\n- build it on every publish\n- drop closed pages when a product closes',
  },
  {
    number: 58,
    type: 'bug',
    title: 'Payment webhook is sent twice',
    status: 'failed',
    priority: 'high',
    labels: ['payments', 'auto'],
    description: 'The provider retries after 5 seconds and we answer in 6.',
    runStatus: 'failed',
  },
  {
    number: 53,
    type: 'bug',
    title: 'Totals jump while the page loads',
    status: 'backlog',
    priority: 'high',
    labels: ['phone'],
    description:
      'On a phone the total appears a second late and pushes the button down.',
    unstarted: true,
  },
  {
    number: 55,
    type: 'improvement',
    title: 'Load the chart library only on the reports page',
    status: 'todo',
    labels: ['auto'],
    teamSlug: 'stand-removed-team',
    description: 'The library adds 310 KB to every page.',
    unstarted: true,
  },
  {
    number: 56,
    type: 'task',
    title: 'Remove the old cart endpoint',
    status: 'backlog',
    labels: ['auto'],
    description: 'Nothing has called /v1/cart/legacy since September.',
    unstarted: true,
  },
  {
    number: 57,
    type: 'feature',
    title: 'Gift cards',
    status: 'backlog',
    unstarted: true,
  },
  {
    number: 59,
    type: 'improvement',
    title: 'Ask for less at sign-up',
    status: 'backlog',
    priority: 'low',
    labels: ['design'],
    description: 'Only the email. The rest at the first order.',
    unstarted: true,
  },
  {
    number: 61,
    type: 'research',
    title: 'Why customers leave at the delivery step',
    status: 'backlog',
    unstarted: true,
  },
  {
    number: 31,
    type: 'task',
    title: 'Name every colour by its meaning',
    status: 'done',
    epic: web(30),
    report: 'All colours come from tokens.',
    handoff: note('Tokens are in theme.css.', 'No hex values in components.'),
    unstarted: true,
  },
  {
    number: 32,
    type: 'feature',
    title: 'Theme switch in the account menu',
    status: 'done',
    epic: web(30),
    blockedBy: [web(31)],
    report: 'Light, dark and “as the system”.',
    handoff: note(
      'The choice is saved per device.',
      'Read the theme from useTheme().',
    ),
    unstarted: true,
  },
  {
    number: 33,
    type: 'improvement',
    title: 'Product photos on a dark ground',
    status: 'done',
    epic: web(30),
    blockedBy: [web(31)],
    labels: ['design'],
    report: 'Photos with a white ground get a soft frame.',
    handoff: note('PhotoFrame does it.', 'Use PhotoFrame for every photo.'),
    unstarted: true,
  },
];

const API_EPIC: Card = {
  number: 10,
  type: 'epic',
  title: 'Public API, version 2',
  status: 'in_progress',
  description: 'Partners build on a stable API.',
  unstarted: true,
};

const API_TASKS: readonly Card[] = [
  {
    number: 9,
    type: 'task',
    title: 'Move the changelog out of the README',
    status: 'todo',
    unstarted: true,
  },
  {
    number: 12,
    type: 'feature',
    title: 'Rate limits per key',
    status: 'in_progress',
    epic: api(10),
    priority: 'high',
  },
  {
    number: 14,
    type: 'bug',
    title: 'Paging skips a row when items are deleted',
    status: 'in_review',
    epic: api(10),
    report: 'Paging now goes by id.',
    handoff: note('Pages are cut by id.', 'Never page by offset.'),
  },
  {
    number: 15,
    type: 'task',
    title: 'Write the migration guide',
    status: 'todo',
    epic: api(10),
    blockedBy: [api(12)],
    unstarted: true,
  },
];

const CHECKOUT_DONE_WHEN = [
  'The order goes through on one page, on a phone and on a computer',
  'A cart started on the phone is there on the laptop',
  'A declined card says what to do next',
  'The old links still open the checkout',
];
const CHECKOUT_CHANGE_NOTE =
  'WEB-43 found that the new checkout cannot read carts saved by the old one.';
const COURIER_DONE_WHEN = [
  'The route opens in flight mode',
  'A delivery marked without a signal reaches the server once',
  'The courier sees what has not been sent yet',
];
const DARK_DONE_WHEN = [
  'Every page has a dark version',
  'Text is readable everywhere',
  'The choice survives a reload',
  'Emails look right in dark mail apps',
];
const DARK_RESULTS: readonly EpicCheckResult[] = [
  {
    criterion: 1,
    verdict: 'met',
    evidence: '32 pages opened in both themes',
  },
  {
    criterion: 2,
    verdict: 'not_met',
    evidence: 'Prices on the sale banner: contrast 2.9, needs 4.5',
  },
  {
    criterion: 3,
    verdict: 'met',
    evidence: 'Checked in Safari and Chrome',
  },
  {
    criterion: 4,
    verdict: 'not_checked',
    evidence: 'No dark mail app on the test machine',
  },
];

const newTask = (
  key: string,
  type: EpicPlanItem['type'],
  title: string,
  waitsFor: string[] = [],
  labels: string[] = [],
): EpicPlanItem => ({
  key,
  taskId: null,
  number: null,
  type,
  title,
  description: null,
  labels,
  waitsFor,
  teamSlug: null,
  agentId: null,
  agentKind: null,
  changed: false,
});

const COURIER_PLAN: readonly EpicPlanItem[] = [
  newTask('weigh', 'research', 'Check how much a day’s route weighs'),
  newTask('keep', 'feature', 'Keep the route on the phone', ['weigh']),
  newTask('queue', 'feature', 'Queue the marks and send them later', ['weigh']),
  newTask('unsent', 'improvement', 'Show what is not sent yet', ['queue']),
  newTask(
    'try',
    'task',
    'Test on a real phone with no signal',
    ['keep', 'queue', 'unsent'],
    ['phone'],
  ),
];

const TIME_ZONE_QUESTIONS: HostQuestion[] = [
  {
    header: 'Old orders',
    question:
      'Orders already saved with the wrong hour: correct them or leave them?',
    options: [
      {
        label: 'Correct them',
        description: '41 open orders move by the shop’s own offset.',
      },
      {
        label: 'Leave them',
        description: 'Only new orders are saved right.',
      },
    ],
  },
];

const DARK_BANNER =
  'WEB-30 “Dark theme” was checked as a whole: 1 not met, 1 not checked.';

/** What an approved plan reads as once its cards exist: the lines it was approved with. */
function plannedLines(
  key: (number: number) => string,
  tasks: readonly Card[],
  epic: string,
): EpicPlanItem[] {
  return tasks
    .filter((task) => task.epic === epic)
    .map((task) => ({
      ...newTask(
        key(task.number),
        task.type as EpicPlanItem['type'],
        task.title,
        task.blockedBy,
        task.labels,
      ),
      description: task.description ?? null,
    }));
}

function heldLines(
  key: (number: number) => string,
  tasks: readonly Card[],
  epic: string,
): EpicPlanItem[] {
  return tasks
    .filter((task) => task.epic === epic)
    .map((task) => ({
      ...newTask(
        boardCardId(key(task.number)),
        task.type as EpicPlanItem['type'],
        task.title,
        (task.blockedBy ?? []).map(boardCardId),
        task.labels,
      ),
      taskId: boardCardId(key(task.number)),
      number: task.number,
    }));
}

function writePlan(
  em: EntityManager,
  spec: {
    epic: string;
    revision: number;
    state: EpicPlanState;
    doneWhen: readonly string[];
    items: readonly EpicPlanItem[];
    note?: string;
    runId?: string;
    flagSeq?: number;
  },
  at: Date,
): void {
  em.create(EpicPlan, {
    id: fixtureId(`stand-epics-plan-${spec.epic}-${spec.revision}`),
    epicId: boardCardId(spec.epic),
    revision: spec.revision,
    state: spec.state,
    doneWhen: JSON.stringify(spec.doneWhen),
    items: JSON.stringify(spec.items),
    cancels: '[]',
    note: spec.note ?? null,
    answer: null,
    runId: spec.runId ?? null,
    flagSeq: spec.flagSeq ?? null,
    decidedAt: spec.state === 'proposed' ? null : at,
    createdAt: at,
    updatedAt: at,
  });
}

function hostCall(
  id: string,
  tool: string,
  input: unknown,
  answer: unknown,
): SeedItem[] {
  const name = `mcp__${HOST_MCP_SERVER_NAME}__${tool}`;
  return [
    { kind: 'tool_call', payload: { id, name, input } },
    {
      kind: 'tool_result',
      payload: { id, name, result: JSON.stringify(answer), isError: false },
    },
  ];
}

/** The arguments `plan_epic` was called with for these lines. */
const askedOf = (items: readonly EpicPlanItem[], keyOf: string) =>
  items.map((item) =>
    item.taskId === null
      ? {
          ref: item.key,
          type: item.type,
          title: item.title,
          labels: item.labels,
          waits_for: item.waitsFor,
        }
      : { task: `${keyOf}-${item.number}` },
  );

function writeCards(
  em: EntityManager,
  project: Project,
  key: (number: number) => string,
  cards: readonly Card[],
  at: Date,
): void {
  for (const { report, ...card } of cards) {
    writeBoardCard(
      em,
      project,
      {
        ...card,
        key: key(card.number),
        ...(report === undefined
          ? {}
          : {
              report: {
                markdown: report,
                reportedAt: new Date(at.getTime() - card.number * 60_000),
              },
            }),
      },
      at,
    );
  }
}

function writeWorkingThread(
  em: EntityManager,
  project: Project,
  key: string,
  title: string,
  minutesAgo: number,
  words: string,
): void {
  writeChat(em, {
    id: runKey(key),
    title,
    minutesAgo,
    cwd: project.folder,
    status: 'running',
    items: [say(title), reply(words)],
  });
  linkRun(em, key, { profileId: WORKING_RUNS_PROFILE });
}

function writeWebThreads(em: EntityManager, project: Project): void {
  const cwd = project.folder;
  const titleOf = (number: number): string =>
    WEB_TASKS.find((task) => task.number === number)!.title;
  for (const [number, pullRequest] of [
    [41, 78],
    [42, 77],
  ] as const) {
    writeFinishedThread(em, cwd, {
      id: runKey(web(number)),
      title: titleOf(number),
      minutesAgo: 60 * 24 + number,
      before: [say(titleOf(number))],
      summary: 'The pull request is merged.',
      needsYou: '',
      report: 'The pull request is merged.',
      pullRequests: [publicPullRequest('geniro-io', 'geniro-app', pullRequest)],
    });
  }
  writeWorkingThread(
    em,
    project,
    web(43),
    titleOf(43),
    12,
    'The cart is read after sign-in. Now I merge the two when both hold items.',
  );
  writeFinishedThread(em, cwd, {
    id: runKey(web(44)),
    title: titleOf(44),
    minutesAgo: 34,
    before: [say(titleOf(44))],
    summary: 'The promo code is kept in the saved cart.',
    needsYou: 'Merge the pull request: checks are green.',
    action: 'merge',
    report: 'The promo code is kept in the saved cart and survives a refresh.',
    pullRequests: [publicPullRequest('cli', 'cli', 14294)],
  });
  const questionId = fixtureId('stand-epics-question-request');
  writeChat(em, {
    id: runKey(web(52)),
    title: titleOf(52),
    minutesAgo: 6,
    cwd,
    items: [
      say(titleOf(52)),
      reply('New orders are saved in the shop’s own time zone now.'),
      questionCardItem(questionId, TIME_ZONE_QUESTIONS),
    ],
    extra: waitingQuestionExtra(questionId, TIME_ZONE_QUESTIONS),
  });
  writeFinishedThread(em, cwd, {
    id: runKey(web(54)),
    title: titleOf(54),
    minutesAgo: 95,
    agentKind: AgentKind.Codex,
    before: [say(titleOf(54))],
    summary: 'Two services fit; the first keeps data in the EU.',
    needsYou: 'Read the comparison and pick a service.',
    action: 'check',
    report: 'Two services fit. The comparison is on the card.',
  });
  writeFinishedThread(em, cwd, {
    id: runKey(web(60)),
    title: titleOf(60),
    minutesAgo: 48,
    before: [say(titleOf(60))],
    summary: 'The sitemap never drops a page.',
    needsYou: '',
    report: 'The sitemap is built once a week and never drops a page.',
  });
  linkRun(em, web(60), { attentionAt: new Date(Date.now() - 48 * 60_000) });
  writeChat(em, {
    id: runKey(web(58)),
    title: titleOf(58),
    minutesAgo: 130,
    cwd,
    items: [
      say(titleOf(58)),
      {
        kind: 'error',
        payload: {
          message: 'Run interrupted — the CLI exited with code 1.',
          detail: { exitCode: 1 },
        },
      },
    ],
  });
}

function writeWebEpics(em: EntityManager, project: Project, at: Date): void {
  const cwd = project.folder;
  const checkoutRun = 'stand-epics-plan-web-40';
  const change = [
    ...heldLines(web, WEB_TASKS, web(40)),
    {
      ...newTask(
        'old-carts',
        'task',
        'Read the carts saved by the old checkout',
        [boardCardId(web(43))],
      ),
      description:
        'Carts saved before the new page have no promoCode and keep the address apart.',
    },
  ];
  const changeFlag = writeFlaggedThread(em, cwd, {
    id: checkoutRun,
    title: 'Plan: Checkout on one page',
    minutesAgo: 9,
    before: [
      say('Plan the initiative WEB-40 “Checkout on one page”.'),
      reply(
        'The cart saved by the old checkout has another shape, so one more task is needed.',
      ),
      ...hostCall(
        'stand-epics-plan-40',
        HOST_PLAN_EPIC_TOOL,
        {
          epic: 'WEB-40',
          base_revision: 1,
          note: CHECKOUT_CHANGE_NOTE,
          tasks: askedOf(change, 'WEB').map((line) =>
            'ref' in line ? { ...line, waits_for: ['WEB-43'] } : line,
          ),
        },
        { status: 'proposed', revision: 2, adds: 1, cancels: 0, changes: 0 },
      ),
    ],
    message: `A change to the plan of WEB-40 “Checkout on one page”: ${CHECKOUT_CHANGE_NOTE}`,
    action: 'approve',
  });
  writePlan(
    em,
    {
      epic: web(40),
      revision: 1,
      state: 'approved',
      doneWhen: CHECKOUT_DONE_WHEN,
      items: plannedLines(web, WEB_TASKS, web(40)),
      runId: fixtureId(checkoutRun),
    },
    new Date(at.getTime() - 3 * 86_400_000),
  );
  writePlan(
    em,
    {
      epic: web(40),
      revision: 2,
      state: 'proposed',
      doneWhen: CHECKOUT_DONE_WHEN,
      items: change,
      note: CHECKOUT_CHANGE_NOTE,
      runId: fixtureId(checkoutRun),
      flagSeq: changeFlag,
    },
    new Date(at.getTime() - 9 * 60_000),
  );

  const courierRun = 'stand-epics-plan-web-47';
  const courierFlag = writeFlaggedThread(em, cwd, {
    id: courierRun,
    title: 'Plan: The courier app works without a signal',
    minutesAgo: 22,
    before: [
      say(
        'Plan the initiative WEB-47 “The courier app works without a signal”.',
      ),
      reply('Five tasks cover it. The first one tells how much to keep.'),
      ...hostCall(
        'stand-epics-plan-47',
        HOST_PLAN_EPIC_TOOL,
        {
          epic: 'WEB-47',
          base_revision: 0,
          done_when: COURIER_DONE_WHEN,
          tasks: askedOf(COURIER_PLAN, 'WEB'),
        },
        {
          status: 'proposed',
          revision: 1,
          adds: COURIER_PLAN.length,
          cancels: 0,
          changes: 0,
        },
      ),
    ],
    message:
      'The plan of WEB-47 “The courier app works without a signal” is ready: 5 tasks. Approve it or ask for changes.',
    action: 'approve',
  });
  writePlan(
    em,
    {
      epic: web(47),
      revision: 1,
      state: 'proposed',
      doneWhen: COURIER_DONE_WHEN,
      items: COURIER_PLAN,
      runId: fixtureId(courierRun),
      flagSeq: courierFlag,
    },
    new Date(at.getTime() - 22 * 60_000),
  );

  const checkRun = 'stand-epics-check-web-30';
  const checkFlag = writeFlaggedThread(em, cwd, {
    id: checkRun,
    title: 'Check: Dark theme',
    minutesAgo: 70,
    before: [
      say('Check the initiative WEB-30 “Dark theme” as a whole.'),
      ...hostCall(
        'stand-epics-check-30',
        HOST_REPORT_EPIC_CHECK_TOOL,
        { epic: 'WEB-30', results: DARK_RESULTS },
        { status: 'reported', unmet: 1, unchecked: 1 },
      ),
      reply('One condition is not met: prices on the sale banner.'),
    ],
    message: DARK_BANNER,
    action: 'check',
  });
  writePlan(
    em,
    {
      epic: web(30),
      revision: 1,
      state: 'approved',
      doneWhen: DARK_DONE_WHEN,
      items: plannedLines(web, WEB_TASKS, web(30)),
    },
    new Date(at.getTime() - 6 * 86_400_000),
  );
  for (const id of [checkoutRun, courierRun, checkRun]) {
    patchSeededRun(em, id, {
      projectId: project.id,
      projectSource: 'explicit',
    });
  }
  const finishedAt = new Date(at.getTime() - 70 * 60_000);
  em.create(EpicCheck, {
    id: fixtureId('stand-epics-check-web-30-1'),
    epicId: boardCardId(web(30)),
    planRevision: 1,
    state: 'finished',
    criteria: JSON.stringify(DARK_DONE_WHEN),
    results: JSON.stringify(DARK_RESULTS),
    runId: fixtureId(checkRun),
    commit: '4b1f0c9d2e7a63c58f0a1b2c3d4e5f6071829304',
    flagSeq: checkFlag,
    finishedAt,
    createdAt: finishedAt,
    updatedAt: finishedAt,
  });
}

const INSTRUCTIONS: readonly {
  kind: InstructionKind;
  label: TaskType | string;
  /** Read on acme-web alone rather than on every board. */
  webOnly?: true;
  text: string;
}[] = [
  {
    kind: 'type',
    label: 'improvement',
    text: 'Show before and after in the report.',
  },
  {
    kind: 'type',
    label: 'bug',
    text: 'Reproduce it first. Open the pull request only with a test that failed before the fix.',
  },
  {
    kind: 'type',
    label: 'bug',
    webOnly: true,
    text: 'Check Safari on a real phone as well.',
  },
  {
    kind: 'type',
    label: 'research',
    text: 'Answer first, then the reasons. Attach the full text to the task.',
  },
  {
    kind: 'label',
    label: 'auto',
    text: 'Do not ask me anything. Decide as you would recommend and finish with a report.',
  },
  {
    kind: 'label',
    label: 'phone',
    text: 'Look at the result at 360 and 390 px before you report.',
  },
  {
    kind: 'label',
    label: 'phone',
    webOnly: true,
    text: 'Our oldest supported phone is the iPhone SE.',
  },
];

const VIEWS: readonly { name: string; filter: TaskViewFilter }[] = [
  {
    name: 'Bugs',
    filter: { types: ['bug'], labels: [], waiting: false, sources: [] },
  },
  {
    name: 'Phone',
    filter: { types: [], labels: ['phone'], waiting: false, sources: [] },
  },
];

/**
 * Three projects for the board of epics: one with an epic in every phase a
 * person acts on and a thread of every state behind its tasks, one whose
 * autopilot stopped after its failures, and an empty one.
 */
export function writeEpics(
  em: EntityManager,
  _cwd: string,
  userDataDir: string,
): void {
  const at = new Date();
  const shop = writeBoardProject(
    em,
    {
      key: 'epics-acme-web',
      name: 'acme-web',
      taskKey: 'WEB',
      folder: standProjectFolder(userDataDir, 'acme-web'),
      taskCounter: 61,
      description: 'The customer storefront: catalog, cart and checkout.',
      teamSlug: EPICS_TEAM_ID,
      autopilotEnabled: true,
    },
    at,
  );
  const publicApi = writeBoardProject(
    em,
    {
      key: 'epics-acme-api',
      name: 'acme-api',
      taskKey: 'API',
      folder: standProjectFolder(userDataDir, 'acme-api'),
      taskCounter: 15,
      description: 'The public API and the payment webhooks.',
      autopilotEnabled: true,
      autopilotFailureStreak: PROJECT_FAILURE_BREAKER_THRESHOLD,
    },
    at,
  );
  writeBoardProject(
    em,
    {
      key: 'epics-docs-site',
      name: 'docs-site',
      taskKey: 'DOC',
      folder: standProjectFolder(userDataDir, 'docs-site'),
      taskCounter: 0,
      autopilotEnabled: false,
    },
    at,
  );
  writeProjectRepo(shop.folder, '# acme-web\n\nThe customer storefront.\n');
  writeProjectRepo(publicApi.folder, '# acme-api\n\nThe public API.\n');

  writeWebThreads(em, shop);
  writeWebEpics(em, shop, at);
  const tomorrow = new Date(at.getTime() + 86_400_000);
  writeCards(
    em,
    shop,
    web,
    [...WEB_EPICS, ...WEB_TASKS].map((card) =>
      card.number === 52
        ? { ...card, dueDate: tomorrow.toISOString().slice(0, 10) }
        : card,
    ),
    at,
  );

  writeWorkingThread(
    em,
    publicApi,
    api(12),
    'Rate limits per key',
    3,
    'I am adding the counter per key.',
  );
  writeFinishedThread(em, publicApi.folder, {
    id: runKey(api(14)),
    title: 'Paging skips a row when items are deleted',
    minutesAgo: 41,
    before: [say('Paging skips a row when items are deleted')],
    summary: 'Paging goes by id.',
    needsYou: 'Merge the pull request: checks are green.',
    action: 'merge',
    report: 'Paging now goes by id, so a deleted row skips nothing.',
    pullRequests: [publicPullRequest('cli', 'cli', 14292)],
  });
  writeCards(em, publicApi, api, [API_EPIC, ...API_TASKS], at);
  writePlan(
    em,
    {
      epic: api(10),
      revision: 1,
      state: 'approved',
      doneWhen: [
        'Old keys keep working',
        'The guide covers every changed call',
      ],
      items: plannedLines(api, API_TASKS, api(10)),
    },
    new Date(at.getTime() - 2 * 86_400_000),
  );

  VIEWS.forEach(({ name, filter }, index) => {
    const made = new Date(at.getTime() + index * 1_000);
    em.create(TaskView, {
      id: fixtureId(`stand-epics-view-${name.toLowerCase()}`),
      projectId: shop.id,
      name,
      filter: JSON.stringify(filter),
      createdAt: made,
      updatedAt: made,
    });
  });
  for (const { kind, label, webOnly, text } of INSTRUCTIONS) {
    em.create(LabelInstruction, {
      id: fixtureId(
        `stand-epics-instructions-${kind}-${label}${webOnly ? '-web' : ''}`,
      ),
      projectId: webOnly ? shop.id : null,
      kind,
      label,
      instructions: text,
      createdAt: at,
      updatedAt: at,
    });
  }
}
