import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import {
  type CodeStamp,
  type GoalAsker,
  type GoalEventRow,
  HOST_GOAL_CHANGE_CARD,
  HOST_GOAL_CHECK_CARD,
  SINGLE_AGENT_NODE,
} from '../../v1/agents/chat.types';
import {
  checkApprovalKey,
  type StoredGoalChange,
} from '../../v1/agents/utils/goal-check-rules';
import {
  changeCardInput,
  goalIdOf,
  goalToWire,
} from '../../v1/agents/utils/goal-wire';
import { writeRunGoals } from '../../v1/agents/utils/run-goals';
import { Goal } from '../../v1/runs/entity/goal.entity';
import { GoalCheck } from '../../v1/runs/entity/goal-check.entity';
import {
  fixtureId,
  reply,
  say,
  type SeedItem,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

const PAYMENTS = 'sh checks/payments.sh';
const RETRY = 'sh checks/retry-charge.sh';
const TYPES = 'sh checks/types.sh';
const INVOICES = 'sh checks/invoices.sh';

const RETRY_OUTPUT = [
  ' FAIL  e2e/retry-charge.spec.ts > charges the order once under three retries',
  'AssertionError: expected 2 to be 1',
  '',
  '- Expected  1',
  '+ Received  2',
  '',
  ' Test Files  1 failed (1)',
  '      Tests  1 failed | 6 passed (7)',
].join('\n');

const PASSED_OUTPUT = [
  ' Test Files  12 passed (12)',
  '      Tests  148 passed (148)',
].join('\n');

const CHECK_SCRIPTS: Readonly<Record<string, string>> = {
  'payments.sh': `cat <<'END'\n${PASSED_OUTPUT}\nEND\n`,
  'retry-charge.sh': `cat <<'END'\n${RETRY_OUTPUT}\nEND\nexit 1\n`,
  'types.sh': 'echo "0 errors"\n',
  'invoices.sh': 'echo "4120 of 4120 invoices migrated"\n',
  'slow.sh': 'sleep 90\necho "done"\n',
};

const ASKER: GoalAsker = {
  memberId: SINGLE_AGENT_NODE,
  conversationId: null,
  caller: '',
};

const minutesAgo = (minutes: number): Date =>
  new Date(Date.now() - minutes * 60_000);

/** A real repository whose checks really run, so Run check on the stand answers as the seeded rows do. */
function writeAtlasRepo(dir: string): CodeStamp {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'checks'), { recursive: true });
  for (const [name, body] of Object.entries(CHECK_SCRIPTS)) {
    writeFileSync(join(dir, 'checks', name), body);
    chmodSync(join(dir, 'checks', name), 0o755);
  }
  writeFileSync(join(dir, 'retry.ts'), 'export const RETRIES = 3;\n');
  const git = (...args: string[]): string =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Stand Fixture',
        GIT_AUTHOR_EMAIL: 'stand-fixture@example.invalid',
        GIT_COMMITTER_NAME: 'Stand Fixture',
        GIT_COMMITTER_EMAIL: 'stand-fixture@example.invalid',
      },
    }).trim();
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git(
    '-c',
    'commit.gpgsign=false',
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-q',
    '-m',
    'feat: retry a failed charge',
  );
  return {
    root: realpathSync(dir),
    sha: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    branch: 'main',
    dirty: false,
  };
}

interface GoalCheckSeed extends Partial<
  Pick<
    GoalCheck,
    | 'setBy'
    | 'activity'
    | 'cardRequestId'
    | 'result'
    | 'lastAttempt'
    | 'exitCode'
    | 'output'
    | 'stampNote'
    | 'proof'
    | 'neverStale'
    | 'timeoutMinutes'
  >
> {
  command: string;
  /** Minutes since it ended; absent when it never ran. */
  ranAgo?: number;
  touched?: string[];
  unidentified?: true;
}

interface GoalSeed
  extends
    Pick<Goal, 'text'>,
    Partial<
      Pick<Goal, 'source' | 'byUser' | 'status' | 'evidence' | 'closedBy'>
    > {
  check?: GoalCheckSeed;
  failedAgo?: number;
  change?: Pick<StoredGoalChange, 'kind' | 'text' | 'reason'> & {
    command?: string;
  };
}

interface GoalThread {
  id: string;
  title: string;
  minutesAgo: number;
  goals: readonly GoalSeed[];
  items: SeedItem[];
}

function writeGoalThread(
  em: EntityManager,
  code: CodeStamp,
  thread: GoalThread,
): void {
  const runId = fixtureId(thread.id);
  const cards: SeedItem[] = [];
  const commandCards = new Map<
    string,
    { goalId: string; goalText: string; command: string }[]
  >();
  const wire = thread.goals.map((seed, index) => {
    const number = index + 1;
    const status = seed.status ?? 'open';
    const createdAt = minutesAgo(thread.minutesAgo);
    const goal = em.create(
      Goal,
      {
        id: `${runId}-${number}`,
        runId,
        number,
        text: seed.text,
        source: seed.source ?? 'agent',
        byUser: seed.byUser ?? false,
        status,
        evidence: seed.evidence ?? null,
        closedBy: seed.closedBy ?? null,
        closedAt: status === 'open' ? null : minutesAgo(2),
        checkSince: seed.check === undefined ? null : createdAt,
        checkFailedAt:
          seed.failedAgo === undefined ? null : minutesAgo(seed.failedAgo),
        createdAt,
      },
      { partial: true },
    );
    const check =
      seed.check === undefined
        ? undefined
        : em.create(GoalCheck, checkRow(goal, code, seed.check), {
            partial: true,
          });
    const requestId = seed.check?.cardRequestId ?? null;
    if (check !== undefined && requestId !== null) {
      const commands = commandCards.get(requestId) ?? [];
      commands.push({
        goalId: goalIdOf(number),
        goalText: goal.text,
        command: check.command,
      });
      commandCards.set(requestId, commands);
    }
    if (seed.change !== undefined) {
      const { command, ...asked } = seed.change;
      const change: StoredGoalChange = {
        ...asked,
        ...(command === undefined
          ? {}
          : {
              check: {
                command,
                folder: code.root,
                timeoutMinutes: check?.timeoutMinutes ?? 10,
              },
            }),
        basis: {
          text: goal.text,
          status,
          command: check?.command ?? null,
          folder: check?.folder ?? null,
          timeoutMinutes: check?.timeoutMinutes ?? null,
        },
        askedBy: ASKER,
        cardRequestId: `${runId}-change-${number}`,
      };
      goal.pendingChange = JSON.stringify(change);
      cards.push({
        kind: 'approval_request',
        payload: {
          id: change.cardRequestId,
          toolName: HOST_GOAL_CHANGE_CARD,
          input: changeCardInput(goal, check, change),
        },
      });
    }
    return goalToWire(goal, check);
  });
  for (const [id, commands] of commandCards) {
    cards.push({
      kind: 'approval_request',
      payload: {
        id,
        toolName: HOST_GOAL_CHECK_CARD,
        input: {
          commands: commands.map((command) => ({
            ...command,
            folder: code.root,
            timeoutMinutes: 10,
          })),
        },
      },
    });
  }
  writeChat(em, {
    id: thread.id,
    title: thread.title,
    minutesAgo: thread.minutesAgo,
    cwd: code.root,
    items: [...thread.items, ...cards],
    extra: { goals: writeRunGoals(wire) },
  });
}

function checkRow(goal: Goal, code: CodeStamp, seed: GoalCheckSeed) {
  const ended = seed.ranAgo === undefined ? null : minutesAgo(seed.ranAgo);
  const waits = seed.activity === 'waiting_approval';
  return {
    goalId: goal.id,
    runId: goal.runId,
    command: seed.command,
    folder: code.root,
    timeoutMinutes: seed.timeoutMinutes ?? 10,
    setBy: seed.setBy ?? 'agent',
    setByMember: null,
    approvedKey: waits
      ? null
      : checkApprovalKey({
          command: seed.command,
          folder: code.root,
        }),
    approvedBy: waits ? null : ('user' as const),
    activity: seed.activity ?? 'none',
    cardRequestId: seed.cardRequestId ?? null,
    pendingEvidence: null,
    askedBy: waits ? JSON.stringify(ASKER) : null,
    result: seed.result ?? 'none',
    lastAttempt: seed.lastAttempt ?? null,
    exitCode: seed.exitCode ?? null,
    startedAt: ended === null ? null : new Date(ended.getTime() - 72_000),
    finishedAt: ended,
    touched: seed.touched === undefined ? null : JSON.stringify(seed.touched),
    output: seed.output ?? null,
    stamp:
      ended === null || seed.unidentified === true
        ? null
        : JSON.stringify(
            seed.proof === 'stale'
              ? { ...code, tree: '0'.repeat(code.tree.length) }
              : code,
          ),
    stampNote: seed.stampNote ?? null,
    proof: seed.proof ?? 'none',
    neverStale: seed.neverStale ?? false,
  };
}

function goalLine(
  kind: GoalEventRow['kind'],
  goalIds: string[],
  title: string,
  detail: string,
): SeedItem {
  return {
    kind: 'system',
    payload: {
      severity: 'info',
      message: `${title} — ${detail}`,
      goalEvent: { kind, goalIds, title, detail } satisfies GoalEventRow,
    },
  };
}

/** One line of a goal's check, as the rich thread shows it among every other row. */
export const RICH_GOAL_LINE: SeedItem = goalLine(
  'check_passed',
  ['g1'],
  'Check passed',
  'All payment tests pass',
);

const PASSED = {
  result: 'passed',
  exitCode: 0,
  output: PASSED_OUTPUT,
  proof: 'current',
} as const;

const FAILED = { result: 'failed', exitCode: 1, output: RETRY_OUTPUT } as const;

/**
 * Three threads over one real repository: three of four goals proven with one
 * check failed, one goal in every state a check can show, and every card a
 * goal raises. `folder` is replaced on each seed.
 */
export function writeGoalChecks(em: EntityManager, folder: string): void {
  const code = writeAtlasRepo(folder);
  const commit = code.sha?.slice(0, 7) ?? '';

  writeGoalThread(em, code, {
    id: 'stand-goals-one-failed',
    title: 'Checkout: retry failed payments',
    minutesAgo: 6,
    goals: [
      {
        text: 'All payment tests pass',
        source: 'user',
        byUser: true,
        status: 'achieved',
        closedBy: 'geniro',
        evidence: `Geniro ran the check: exit 0 on ${commit}`,
        check: { command: PAYMENTS, setBy: 'user', ranAgo: 2, ...PASSED },
      },
      {
        text: 'One charge per order under retries',
        failedAgo: 1,
        check: { command: RETRY, ranAgo: 1, ...FAILED },
      },
      {
        text: 'Types and lint are clean',
        status: 'achieved',
        closedBy: 'geniro',
        evidence: `Geniro ran the check: exit 0 on ${commit}`,
        check: { command: TYPES, ranAgo: 2, ...PASSED, output: '0 errors' },
      },
      {
        text: 'Rollout plan agreed',
        source: 'user',
        byUser: true,
        status: 'achieved',
        closedBy: 'user',
        evidence: 'Agreed in the call: 10% on Monday, then everyone.',
      },
    ],
    items: [
      say(
        'Retries for failed card payments double-charge some customers. Find the cause, fix it and cover it with tests.',
      ),
      reply(
        'The fix is in. Two checks pass, but the retry test still charges twice, so the goal stays open. I am going back to the worker.',
      ),
      goalLine(
        'check_passed',
        ['g1'],
        'Check passed',
        'All payment tests pass',
      ),
      goalLine(
        'check_passed',
        ['g3'],
        'Check passed',
        'Types and lint are clean',
      ),
      goalLine(
        'check_failed',
        ['g2'],
        'Check failed',
        'One charge per order under retries · exit 1',
      ),
      goalLine(
        'success_refused',
        ['g2'],
        'Success not recorded',
        '1 of 4 goals is not proven',
      ),
      turnComplete(),
    ],
  });

  writeGoalThread(em, code, {
    id: 'stand-goals-states',
    title: 'Every state of a goal’s check',
    minutesAgo: 9,
    goals: [
      { text: 'Not checked yet', check: { command: PAYMENTS } },
      {
        text: 'Passed on this code',
        status: 'achieved',
        closedBy: 'geniro',
        check: { command: PAYMENTS, ranAgo: 3, ...PASSED },
      },
      {
        text: 'Passed in a folder whose code Geniro could not identify',
        status: 'achieved',
        closedBy: 'geniro',
        check: {
          command: PAYMENTS,
          ranAgo: 3,
          ...PASSED,
          proof: 'unidentified',
          stampNote: 'no_repository',
          unidentified: true,
        },
      },
      {
        text: 'Partial captures in several currencies settle once, whatever the order in which the payment provider delivers its webhooks and however often it repeats them',
        failedAgo: 4,
        check: {
          command: `${RETRY} --currencies EUR,USD,GBP,JPY --deliveries shuffled --repeat 5 --reporter verbose`,
          ranAgo: 4,
          ...FAILED,
        },
      },
      {
        text: 'Stopped by the time limit',
        failedAgo: 5,
        check: {
          command: 'sh checks/slow.sh',
          ranAgo: 5,
          result: 'timed_out',
          output: 'Waiting for the gateway…',
        },
      },
      {
        text: 'Stopped by you',
        check: { command: 'sh checks/slow.sh', lastAttempt: 'stopped' },
      },
      {
        text: 'Cut off by a restart',
        check: { command: 'sh checks/slow.sh', lastAttempt: 'interrupted' },
      },
      {
        text: 'The code moved while it ran',
        check: {
          command: TYPES,
          lastAttempt: 'moved',
          touched: ['retry.ts', 'checks/types.sh'],
        },
      },
      {
        text: 'The command could not start',
        check: {
          command: 'no-such-tool --all',
          lastAttempt: 'could_not_start',
        },
      },
      {
        text: 'Out of date',
        status: 'achieved',
        closedBy: 'geniro',
        check: { command: PAYMENTS, ranAgo: 6, ...PASSED, proof: 'stale' },
      },
      {
        text: 'Old invoices are migrated',
        source: 'user',
        byUser: true,
        status: 'achieved',
        closedBy: 'geniro',
        check: {
          command: INVOICES,
          setBy: 'user',
          ranAgo: 6,
          ...PASSED,
          output: '4120 of 4120 invoices migrated',
          proof: 'stale',
          neverStale: true,
        },
      },
      {
        text: 'Rollout plan agreed',
        source: 'user',
        status: 'achieved',
        closedBy: 'agent',
        evidence: 'Agreed with the user in the chat: 10% on Monday.',
      },
      {
        text: 'Release notes read well',
        source: 'user',
        byUser: true,
        status: 'achieved',
        closedBy: 'user',
      },
      {
        text: 'Refunds follow the same path',
        status: 'not_achieved',
        closedBy: 'agent',
        evidence: 'Refunds go through another service.',
      },
      {
        text: 'The old worker is removed',
        status: 'dropped',
        closedBy: 'agent',
        evidence: 'Another team owns it.',
      },
    ],
    items: [
      say('Show me every state a check can be in.'),
      reply('Each goal below stands in one of them.'),
      goalLine(
        'out_of_date',
        ['g10'],
        'Out of date',
        'Out of date · the code changed after the check',
      ),
      goalLine(
        'goal_changed',
        ['g3'],
        'The agent changed a goal',
        'Passed in a folder whose code Geniro could not identify',
      ),
      turnComplete(),
    ],
  });

  writeGoalThread(em, code, {
    id: 'stand-goals-asks',
    title: 'The agent asks about its goals',
    minutesAgo: 4,
    goals: [
      {
        text: 'One charge per order under retries',
        check: {
          command: RETRY,
          activity: 'waiting_approval',
          cardRequestId: fixtureId('stand-goals-asks-commands'),
        },
      },
      {
        text: 'Types and lint are clean',
        check: {
          command: TYPES,
          activity: 'waiting_approval',
          cardRequestId: fixtureId('stand-goals-asks-commands'),
        },
      },
      {
        text: 'All payment tests pass',
        source: 'user',
        byUser: true,
        check: { command: PAYMENTS, setBy: 'user' },
        change: {
          kind: 'change',
          command: 'true',
          reason: 'The suite is too slow for this change.',
        },
      },
      {
        text: 'Refunds settle once',
        failedAgo: 3,
        check: { command: RETRY, ranAgo: 3, ...FAILED },
        change: {
          kind: 'change',
          text: 'Refunds settle once for card payments',
          command: PAYMENTS,
        },
      },
      {
        text: 'Old invoices are migrated',
        source: 'user',
        check: { command: INVOICES },
        change: {
          kind: 'drop',
          reason: 'The migration moved to another task.',
        },
      },
    ],
    items: [
      say('Fix the double charge and keep the suite green.'),
      reply('I need your word on a few of the goals before I go on.'),
      turnComplete(),
    ],
  });
}
