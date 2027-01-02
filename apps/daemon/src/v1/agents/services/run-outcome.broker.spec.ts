import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { Logger } from '@nestjs/common';
import { NotFoundException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Run } from '../../runs/entity/run.entity';
import {
  CHECK_AGENT,
  CHECK_USER,
  goalChecksDb,
} from '../__tests__/goal-checks-db';
import type {
  ItemWire,
  RunOutcomeInput,
  RunOutcomePayload,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import { managerReplyKey } from '../utils/manager-reply';
import { readRunOutcomes } from '../utils/run-outcomes';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import type { ChatArtifactsService } from './chat-artifacts.service';
import { GoalWritersBroker } from './goal-writers.broker';
import type { PullRequestCaptureService } from './pull-request-capture.service';
import { RunOutcomeBroker, type RunOutcomeSink } from './run-outcome.broker';
import { RunOutcomeHistoryService } from './run-outcome-history.service';

const PR_URL = 'https://github.com/acme/platform/pull/87';

type RunColumns = Pick<
  Run,
  | 'teamId'
  | 'pullRequests'
  | 'touchedPullRequests'
  | 'runOutcomes'
  | 'goals'
  | 'threadOutcome'
>;

interface Harness {
  broker: RunOutcomeBroker;
  goalWriters: GoalWritersBroker;
  rows: { memberId: string | null; kind: string; payload: RunOutcomePayload }[];
  run: RunColumns | null;
  /** Each announce asked of the capture pass: the column as it stood then. */
  announced: (string | null)[];
  approvals: { payload: unknown }[];
  reads: { kinds: string[]; range: unknown }[];
  failColumnWrite: boolean;
  /** The artifact ids the run's page listing holds. */
  pages: string[];
  /** What reading the listing throws, if anything. */
  listingError: Error | null;
  listingReads: number;
  /** The seq of the user's newest message, and of the run's newest own turn end. */
  userMessageSeq: number | null;
  turnEndSeq: number | null;
  /** The user's messages, as their rows hold them. */
  userMessages: object[];
}

function setUp(): Harness {
  const harness: Harness = {
    broker: undefined as unknown as RunOutcomeBroker,
    goalWriters: new GoalWritersBroker(),
    rows: [],
    run: {
      teamId: 'dev-team',
      pullRequests: JSON.stringify([
        { owner: 'acme', repo: 'platform', number: 87, url: PR_URL, seq: 2 },
      ]),
      touchedPullRequests: null,
      runOutcomes: null,
      goals: null,
      threadOutcome: null,
    },
    announced: [],
    approvals: [],
    reads: [],
    failColumnWrite: false,
    pages: [],
    listingError: null,
    listingReads: 0,
    userMessageSeq: null,
    turnEndSeq: null,
    userMessages: [],
  };
  const em = { fork: () => em } as unknown as EntityManager;
  const itemDao = {
    newestUserMessages: async () =>
      harness.userMessages.map((payload) => ({
        payload: JSON.stringify(payload),
      })),
    newestUserMessagePerRun: async ([runId]: string[]) =>
      new Map(
        harness.userMessageSeq === null
          ? []
          : [[runId, { seq: harness.userMessageSeq, at: '', text: '' }]],
      ),
    ownFlowRows: async ([window]: { after: number }[]) =>
      harness.turnEndSeq !== null && harness.turnEndSeq > window!.after
        ? [{ seq: harness.turnEndSeq, kind: 'turn_complete', payload: '{}' }]
        : [],
    rowsOfKinds: async (
      _runId: string,
      kinds: readonly string[],
      range: unknown,
    ) => {
      harness.reads.push({ kinds: [...kinds], range });
      // As the table hands them back: `Item.payload` is the column's JSON text.
      if (kinds.includes('run_outcome')) {
        return harness.rows.map((row, at) => ({
          seq: 101 + at,
          payload: JSON.stringify(row.payload),
          createdAt: new Date('2026-10-27T09:00:00.000Z'),
        }));
      }
      return harness.approvals.map((row) => ({
        payload: JSON.stringify(row.payload),
      }));
    },
  } as unknown as ItemDao;
  const runDao = {
    getById: async () => (harness.run === null ? null : { ...harness.run }),
    outcomeContextOf: async () =>
      harness.run === null ? null : { ...harness.run },
    updateWithoutActivity: async (_id: string, data: Partial<Run>) => {
      if (harness.failColumnWrite) {
        throw new Error('database is locked');
      }
      Object.assign(harness.run ?? {}, data);
    },
  } as unknown as RunDao;
  // Two CLIs' question tools, so the count is shown to follow each adapter's
  // own name rather than one CLI's.
  const adapters = {
    all: () =>
      new Map([
        [
          'claude',
          { getConfig: () => ({ questionToolName: 'AskUserQuestion' }) },
        ],
        [
          'cursor-agent',
          { getConfig: () => ({ questionToolName: 'cursor/ask_question' }) },
        ],
        ['other', { getConfig: () => ({ questionToolName: null }) }],
      ]),
  } as unknown as AgentAdapterRegistry;
  const captures = {
    announceOutcome: async () => {
      harness.announced.push(harness.run?.runOutcomes ?? null);
    },
  } as unknown as PullRequestCaptureService;
  harness.broker = new RunOutcomeBroker(
    em,
    runDao,
    new RunOutcomeHistoryService(em, itemDao, adapters),
    captures,
    new AgentEventBus(),
    {
      read: async () => {
        harness.listingReads += 1;
        if (harness.listingError !== null) {
          throw harness.listingError;
        }
        return {
          artifacts: harness.pages.map((artifactId) => ({ artifactId })),
        };
      },
    } as unknown as ChatArtifactsService,
    harness.goalWriters,
    undefined,
    undefined,
    itemDao,
  );
  return harness;
}

function sinkFor(harness: Harness): RunOutcomeSink {
  return {
    persistItem: async (memberId, kind, _role, payload) => {
      harness.rows.push({
        memberId,
        kind,
        payload: payload as RunOutcomePayload,
      });
      return {
        seq: 100 + harness.rows.length,
        createdAt: `2026-12-04T12:00:0${harness.rows.length}.000Z`,
      } as ItemWire;
    },
    recorder: (caller) => {
      const [memberId, conversationId] = caller.split('/');
      return {
        memberId: memberId!,
        conversationId: conversationId ?? null,
        callId: conversationId === undefined ? null : `call-${conversationId}`,
      };
    },
  };
}

const INPUT: RunOutcomeInput = {
  prNumber: 87,
  prUrl: PR_URL,
  draft: true,
  reviewRounds: 0,
  acceptance: 'not_yet',
  summary: null,
};

describe('RunOutcomeBroker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('records one run_outcome row with the identity read from the URL and the run’s team', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    const outcome = await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prUrl: `${PR_URL}/files`,
      reviewRounds: 2,
      acceptance: 'accepted',
      draft: false,
    });

    expect(outcome).toEqual({
      status: 'recorded',
      seq: 101,
      questionsAsked: 0,
      reviewRounds: 2,
    });
    expect(harness.rows).toEqual([
      {
        memberId: 'manager',
        kind: 'run_outcome',
        payload: {
          prOwner: 'acme',
          prRepo: 'platform',
          prNumber: 87,
          prUrl: `${PR_URL}/files`,
          draft: false,
          reviewRounds: 2,
          acceptance: 'accepted',
          questionsAsked: 0,
          teamSlug: 'dev-team',
          nodeId: 'manager',
          conversationId: null,
        },
      },
    ]);
  });

  it('records a pull request with no review count, and a later call with one adds it', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    const record = (reviewRounds: number | null) =>
      harness.broker.record('run-1', 'manager', 'manager', {
        ...INPUT,
        acceptance: 'accepted',
        reviewRounds,
      });

    expect(await record(null)).toMatchObject({
      status: 'recorded',
      reviewRounds: null,
    });
    expect(
      readRunOutcomes(harness.run?.runOutcomes).get('acme/platform#87'),
    ).toMatchObject({ acceptance: 'accepted', reviewRounds: null });
    expect(await record(2)).toMatchObject({
      status: 'recorded',
      reviewRounds: 2,
    });
    // A later call that leaves it out keeps the number already measured.
    expect(await record(null)).toMatchObject({
      status: 'unchanged',
      reviewRounds: 2,
    });
    expect(harness.rows.map((row) => row.payload.reviewRounds)).toEqual([
      null,
      2,
    ]);
  });

  it('keeps the summary the member gave on the row', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      acceptance: 'changes_requested',
      summary: 'The user wants the retry moved behind a flag.',
    });

    expect(harness.rows[0]?.payload).toMatchObject({
      acceptance: 'changes_requested',
      summary: 'The user wants the retry moved behind a flag.',
    });
  });

  it('writes nothing for a call that repeats the pull request’s newest outcome, and records the next change', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    await harness.broker.record('run-1', 'manager', 'manager', INPUT);
    const announcedBefore = harness.announced.length;

    const repeat = await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prUrl: 'https://github.com/ACME/Platform/pull/87',
      summary: 'Same figures, new words.',
    });
    const changed = await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      reviewRounds: 1,
    });

    expect(repeat).toEqual({
      status: 'unchanged',
      seq: 101,
      reviewRounds: 0,
    });
    expect(harness.announced.length).toBe(announcedBefore + 1);
    expect(changed).toMatchObject({ status: 'recorded', seq: 102 });
    expect(harness.rows.map((row) => row.payload.reviewRounds)).toEqual([0, 1]);
  });

  it('judges a repeat by the newest row, not by a pull-request column whose write failed', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    await harness.broker.record('run-1', 'manager', 'manager', INPUT);
    harness.failColumnWrite = true;
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      acceptance: 'changes_requested',
    });

    expect(
      await harness.broker.record('run-1', 'manager', 'manager', INPUT),
    ).toMatchObject({ status: 'recorded', seq: 103 });
    expect(harness.rows.map((row) => row.payload.acceptance)).toEqual([
      'not_yet',
      'changes_requested',
      'not_yet',
    ]);
  });

  it('writes the newest row into a pull-request column that missed it when the agent repeats it', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    await harness.broker.record('run-1', 'manager', 'manager', INPUT);
    harness.failColumnWrite = true;
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const changed = { ...INPUT, acceptance: 'changes_requested' as const };
    await harness.broker.record('run-1', 'manager', 'manager', changed);
    harness.failColumnWrite = false;
    const announcedBefore = harness.announced.length;

    expect(
      await harness.broker.record('run-1', 'manager', 'manager', changed),
    ).toEqual({ status: 'unchanged', seq: 102, reviewRounds: 0 });
    expect(harness.rows).toHaveLength(2);
    expect(
      readRunOutcomes(harness.run?.runOutcomes).get('acme/platform#87'),
    ).toMatchObject({ seq: 102, acceptance: 'changes_requested' });
    expect(harness.announced.length).toBe(announcedBefore + 1);
  });

  it('catches up a pull request the column missed when another pull request is recorded', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    harness.failColumnWrite = true;
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await harness.broker.record('run-1', 'manager', 'manager', INPUT);
    harness.failColumnWrite = false;

    await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prNumber: 90,
      prUrl: 'https://github.com/acme/platform/pull/90',
    });

    const column = readRunOutcomes(harness.run?.runOutcomes);
    expect(column.get('acme/platform#87')).toMatchObject({ seq: 101 });
    expect(column.get('acme/platform#90')).toMatchObject({ seq: 102 });
  });

  it('files the row under the call the recording conversation answers', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'engineer', sinkFor(harness));

    await harness.broker.record('run-1', 'engineer', 'engineer/c7', INPUT);

    expect(harness.rows[0]?.payload).toMatchObject({
      nodeId: 'engineer',
      conversationId: 'c7',
      callId: 'call-c7',
    });
  });

  it('counts every question put to the user on the run, by any CLI, and nothing else', async () => {
    const harness = setUp();
    harness.approvals = [
      // claude, two questions on one card, normalized.
      {
        payload: {
          toolName: 'AskUserQuestion',
          questions: [{ question: 'a' }, { question: 'b' }],
          input: { questions: [{ question: 'a' }, { question: 'b' }] },
        },
      },
      // claude, an older row with no normalized `questions`.
      {
        payload: {
          toolName: 'AskUserQuestion',
          input: { questions: [{ question: 'c' }] },
        },
      },
      // cursor's own question tool.
      {
        payload: {
          toolName: 'cursor/ask_question',
          questions: [{ prompt: 'd' }],
        },
      },
      // geniro's host question tool.
      { payload: { toolName: 'ask_user_question', questions: [{}, {}, {}] } },
      // A permission card is not a question.
      { payload: { toolName: 'Bash', input: { command: 'gh pr view' } } },
    ];
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    const outcome = await harness.broker.record(
      'run-1',
      'manager',
      'manager',
      INPUT,
    );

    expect(outcome).toMatchObject({ questionsAsked: 7 });
    expect(harness.rows[0]?.payload.questionsAsked).toBe(7);
    expect(harness.reads).toEqual([
      { kinds: ['run_outcome'], range: undefined },
      { kinds: ['approval_request'], range: undefined },
    ]);
  });

  it('counts a question card that lists no questions as one question', async () => {
    const harness = setUp();
    harness.approvals = [
      { payload: { toolName: 'AskUserQuestion', questions: [], input: {} } },
      {
        payload: { toolName: 'cursor/ask_question', input: { questions: [] } },
      },
    ];
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    expect(
      await harness.broker.record('run-1', 'manager', 'manager', INPUT),
    ).toMatchObject({ questionsAsked: 2 });
  });

  it('refuses a URL that is not a pull request, and a number that disagrees with it, writing nothing', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    const notAPullRequest = await harness.broker.record(
      'run-1',
      'manager',
      'manager',
      { ...INPUT, prUrl: 'https://github.com/acme/platform/issues/87' },
    );
    const mismatched = await harness.broker.record(
      'run-1',
      'manager',
      'manager',
      { ...INPUT, prNumber: 88 },
    );

    expect(notAPullRequest).toMatchObject({ status: 'refused' });
    expect(mismatched).toEqual({
      status: 'refused',
      reason: 'pr_number 88 does not match pr_url, which names #87',
    });
    expect(harness.rows).toEqual([]);
    expect(harness.announced).toEqual([]);
  });

  it('records a GitLab merge request under its host-qualified key, with its canonical URL on the row', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    const url = 'https://gitlab.example.com/acme/team/web/-/merge_requests/42';

    const first = await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prNumber: 42,
      prUrl: `${url}/diffs?w=1`,
    });
    const repeat = await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prNumber: 42,
      prUrl: url,
    });

    expect(first).toMatchObject({ status: 'recorded', seq: 101 });
    expect(repeat).toEqual({
      status: 'unchanged',
      seq: 101,
      reviewRounds: 0,
    });
    expect(harness.rows[0]?.payload).toMatchObject({
      prOwner: 'acme/team',
      prRepo: 'web',
      prNumber: 42,
      prUrl: url,
    });
    expect([...readRunOutcomes(harness.run?.runOutcomes).keys()]).toEqual([
      'gitlab.example.com/acme/team/web!42',
    ]);
  });

  it('keeps the newest outcome per pull request on the run and announces it on the list', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    await harness.broker.record('run-1', 'manager', 'manager', INPUT);
    await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      reviewRounds: 1,
      acceptance: 'accepted',
    });
    await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prNumber: 90,
      prUrl: 'https://github.com/acme/platform/pull/90',
    });

    const outcomes = readRunOutcomes(harness.run?.runOutcomes);
    expect(outcomes.get('acme/platform#87')).toMatchObject({
      seq: 102,
      acceptance: 'accepted',
      reviewRounds: 1,
    });
    expect(outcomes.get('acme/platform#90')).toMatchObject({ seq: 103 });
    // Announced through the capture pass after each column write, so every
    // announce reads the column that write left.
    expect(
      harness.announced.map(
        (column) => readRunOutcomes(column).get('acme/platform#87')?.seq,
      ),
    ).toEqual([101, 102, 102]);
  });

  it('files an outcome under the same pull request whatever case the URL writes owner and repo in', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    await harness.broker.record('run-1', 'manager', 'manager', INPUT);
    await harness.broker.record('run-1', 'manager', 'manager', {
      ...INPUT,
      prUrl: 'https://github.com/ACME/Platform/pull/87',
      acceptance: 'accepted',
    });

    expect([...readRunOutcomes(harness.run?.runOutcomes).entries()]).toEqual([
      ['acme/platform#87', expect.objectContaining({ seq: 102 })],
    ]);
  });

  it('answers recorded when the row was written but the run’s list could not be updated', async () => {
    const harness = setUp();
    harness.failColumnWrite = true;
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    const warn = vi
      .spyOn(
        (harness.broker as unknown as { log: { warn: () => void } }).log,
        'warn',
      )
      .mockImplementation(() => undefined);

    const outcome = await harness.broker.record(
      'run-1',
      'manager',
      'manager',
      INPUT,
    );

    expect(outcome).toMatchObject({ status: 'recorded', seq: 101 });
    expect(harness.rows).toHaveLength(1);
    expect(harness.announced).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('answers without waiting on the announce, and logs one that fails', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    const warn = vi
      .spyOn(
        (harness.broker as unknown as { log: { warn: () => void } }).log,
        'warn',
      )
      .mockImplementation(() => undefined);
    let rejectAnnounce: (err: Error) => void = () => undefined;
    (
      harness.broker as unknown as {
        captures: { announceOutcome: () => Promise<void> };
      }
    ).captures.announceOutcome = () =>
      new Promise((_resolve, reject) => {
        rejectAnnounce = reject;
      });

    const outcome = await harness.broker.record(
      'run-1',
      'manager',
      'manager',
      INPUT,
    );
    expect(outcome).toMatchObject({ status: 'recorded', seq: 101 });

    rejectAnnounce(new Error('listing failed'));
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
  });

  it('refuses a run that no longer exists, writing nothing', async () => {
    const harness = setUp();
    harness.run = null;
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    expect(
      await harness.broker.record('run-1', 'manager', 'manager', INPUT),
    ).toEqual({ status: 'refused', reason: 'this run no longer exists' });
    expect(harness.rows).toEqual([]);
  });

  it('is unavailable to a member no pass registered', async () => {
    const harness = setUp();

    expect(harness.broker.canUse('run-1', 'manager')).toBe(false);
    expect(
      await harness.broker.record('run-1', 'manager', 'manager', INPUT),
    ).toMatchObject({ status: 'unavailable' });
  });
});

describe('RunOutcomeBroker — how the thread ended', () => {
  it('records a thread_outcome row, keeps it in the run column, and announces it', async () => {
    const harness = setUp();
    const bus = new AgentEventBus();
    const announced: unknown[] = [];
    bus.allStatuses().subscribe((event) => announced.push(event));
    (harness.broker as unknown as { bus: AgentEventBus }).bus = bus;
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    const outcome = await harness.broker.recordThread(
      'run-1',
      'agent',
      'agent',
      {
        kind: 'partial',
        summary: 'Export works; the README is still open.',
        needsYou: null,
        mainPage: null,
      },
    );

    expect(outcome).toEqual({ status: 'recorded', seq: 101 });
    expect(harness.rows).toEqual([
      {
        memberId: 'agent',
        kind: 'thread_outcome',
        payload: {
          kind: 'partial',
          summary: 'Export works; the README is still open.',
          teamSlug: 'dev-team',
          nodeId: 'agent',
          conversationId: null,
        },
      },
    ]);
    expect(JSON.parse(harness.run!.threadOutcome!)).toEqual({
      kind: 'partial',
      summary: 'Export works; the README is still open.',
      source: 'recorded',
      seq: 101,
      at: '2026-12-04T12:00:01.000Z',
    });
    expect(announced).toEqual([
      {
        runId: 'run-1',
        status: null,
        outcome: {
          kind: 'partial',
          summary: 'Export works; the README is still open.',
          source: 'recorded',
          seq: 101,
          at: '2026-12-04T12:00:01.000Z',
          divergesFromGoals: false,
          needsYou: null,
          action: null,
          mainPage: null,
        },
      },
    ]);
  });

  it('writes nothing when the same outcome already stands', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    const input = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: 'Merge PR #87.',
      mainPage: null,
    };
    await harness.broker.recordThread('run-1', 'agent', 'agent', input);

    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', input),
    ).toEqual({ status: 'unchanged', seq: 101 });
    expect(harness.rows).toHaveLength(1);
  });

  it.each([
    ['the user wrote to the thread', { userMessageSeq: 110 }],
    ['a turn of its own ended', { turnEndSeq: 110 }],
  ])(
    'records the same outcome again once %s after it, so what it asks stands again',
    async (_what, moved) => {
      const harness = setUp();
      harness.broker.register('run-1', 'agent', sinkFor(harness));
      const input = {
        kind: 'partial' as const,
        summary: 'Waiting on the merge.',
        needsYou: 'Merge PR #87.',
        mainPage: null,
      };
      await harness.broker.recordThread('run-1', 'agent', 'agent', input);
      Object.assign(harness, moved);

      expect(
        await harness.broker.recordThread('run-1', 'agent', 'agent', input),
      ).toEqual({ status: 'recorded', seq: 102 });
      expect(JSON.parse(harness.run!.threadOutcome!)).toMatchObject({
        seq: 102,
        needsYou: 'Merge PR #87.',
      });
    },
  );

  it('writes nothing for a plain outcome repeated after a turn of its own ended', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    const input = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: null,
      mainPage: null,
    };
    await harness.broker.recordThread('run-1', 'agent', 'agent', input);
    harness.turnEndSeq = 110;

    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', input),
    ).toEqual({ status: 'unchanged', seq: 101 });
    expect(harness.rows).toHaveLength(1);
  });

  it('records a plain outcome again once the user wrote after it', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    const input = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: null,
      mainPage: null,
    };
    await harness.broker.recordThread('run-1', 'agent', 'agent', input);
    harness.userMessageSeq = 110;

    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', input),
    ).toEqual({ status: 'recorded', seq: 102 });
  });

  it('writes nothing for a repeat when only what came before the record moved', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    harness.userMessageSeq = 90;
    harness.turnEndSeq = 95;
    const input = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: null,
      mainPage: null,
    };
    await harness.broker.recordThread('run-1', 'agent', 'agent', input);

    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', input),
    ).toEqual({ status: 'unchanged', seq: 101 });
    expect(harness.rows).toHaveLength(1);
  });

  it('records a repeat that changes only what the user is asked to do', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    const input = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: 'Look at it.',
      mainPage: null,
    };
    await harness.broker.recordThread('run-1', 'agent', 'agent', input);

    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', {
        ...input,
        action: 'merge',
      }),
    ).toEqual({ status: 'recorded', seq: 102 });
    expect(JSON.parse(harness.run!.threadOutcome!)).toMatchObject({
      action: 'merge',
    });
  });

  it('says it cannot record without a sink for the asker', async () => {
    const harness = setUp();
    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', {
        kind: 'failed',
        summary: 'x',
        needsYou: null,
        mainPage: null,
      }),
    ).toMatchObject({ status: 'unavailable' });
  });

  it('keeps what the user must do and the main page on the row, the column and the announce', async () => {
    const harness = setUp();
    harness.pages = ['plan-1', 'accept-1'];
    const bus = new AgentEventBus();
    const announced: { outcome?: unknown }[] = [];
    bus.allStatuses().subscribe((event) => announced.push(event));
    (harness.broker as unknown as { bus: AgentEventBus }).bus = bus;
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    const outcome = await harness.broker.recordThread(
      'run-1',
      'agent',
      'agent',
      {
        kind: 'success',
        summary: 'PR #87 is ready to merge.',
        needsYou: 'Decide whether to add the ship label.',
        mainPage: 'accept-1',
      },
    );

    expect(outcome).toEqual({ status: 'recorded', seq: 101 });
    expect(harness.rows[0]!.payload).toMatchObject({
      needsYou: 'Decide whether to add the ship label.',
      mainPage: 'accept-1',
    });
    expect(JSON.parse(harness.run!.threadOutcome!)).toMatchObject({
      needsYou: 'Decide whether to add the ship label.',
      mainPage: 'accept-1',
    });
    expect(announced[0]!.outcome).toMatchObject({
      needsYou: 'Decide whether to add the ship label.',
      mainPage: 'accept-1',
    });
  });

  it('stores an empty needs_you as nothing needed, distinct from not saying', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    await harness.broker.recordThread('run-1', 'agent', 'agent', {
      kind: 'success',
      summary: 'Done.',
      needsYou: '',
      mainPage: null,
    });

    expect(harness.rows[0]!.payload).toMatchObject({ needsYou: '' });
    expect(JSON.parse(harness.run!.threadOutcome!).needsYou).toBe('');
    expect(harness.rows[0]!.payload).not.toHaveProperty('mainPage');
  });

  it('records a repeat that changes only what the user must do, or only the main page, as a new row', async () => {
    const harness = setUp();
    harness.pages = ['accept-1'];
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    const base = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: null,
      mainPage: null,
    };
    await harness.broker.recordThread('run-1', 'agent', 'agent', base);

    const asked = await harness.broker.recordThread('run-1', 'agent', 'agent', {
      ...base,
      needsYou: 'Merge it.',
    });
    const paged = await harness.broker.recordThread('run-1', 'agent', 'agent', {
      ...base,
      needsYou: 'Merge it.',
      mainPage: 'accept-1',
    });

    expect(asked).toEqual({ status: 'recorded', seq: 102 });
    expect(paged).toEqual({ status: 'recorded', seq: 103 });
    expect(harness.rows).toHaveLength(3);
  });

  it('refuses a main page when the run vanished under the listing, and answers any other listing failure as one inside geniro', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'agent', sinkFor(harness));
    const input = {
      kind: 'success' as const,
      summary: 'Done.',
      needsYou: null,
      mainPage: 'plan-1',
    };

    harness.listingError = new NotFoundException(
      'RUN_NOT_FOUND',
      'no such chat',
    );
    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', input),
    ).toEqual({ status: 'refused', reason: 'this run no longer exists' });
    harness.listingError = new Error('database is locked');
    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', input),
    ).toMatchObject({ status: 'unavailable', failure: 'internal' });
    expect(harness.rows).toHaveLength(0);
  });

  it('leaves out a main page the thread never published and says so', async () => {
    const harness = setUp();
    harness.pages = ['plan-1'];
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    const outcome = await harness.broker.recordThread(
      'run-1',
      'agent',
      'agent',
      {
        kind: 'success',
        summary: 'Done.',
        needsYou: '',
        mainPage: 'nope',
      },
    );

    expect(outcome).toEqual({
      status: 'recorded',
      seq: 101,
      droppedMainPage: 'nope',
    });
    expect(harness.rows[0]!.payload).not.toHaveProperty('mainPage');
    expect(JSON.parse(harness.run!.threadOutcome!)).not.toHaveProperty(
      'mainPage',
    );
  });
});

describe('RunOutcomeBroker — the answer mark', () => {
  it('writes an answer_mark row in the marking member’s transcript, naming the message and the member', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    const marked = await harness.broker.markAnswer(
      'run-1',
      'manager',
      'manager',
      'previous',
    );

    expect(marked).toEqual({ status: 'recorded', seq: 101 });
    expect(harness.rows).toEqual([
      {
        memberId: 'manager',
        kind: 'answer_mark',
        payload: { message: 'previous', nodeId: 'manager' },
      },
    ]);
  });

  it('names the user’s message from the Manager it answers, and marks nothing for a name no such message gave', async () => {
    const harness = setUp();
    harness.userMessages = [
      { clientMessageId: 'own-1', text: 'typed here' },
      { clientMessageId: 'm-1', fromManager: true, text: 'what is that?' },
    ];
    harness.broker.register('run-1', 'manager', sinkFor(harness));
    const markFor = (id: string) =>
      harness.broker.markAnswer(
        'run-1',
        'manager',
        'manager',
        'final',
        undefined,
        managerReplyKey(id),
      );

    expect(await markFor('own-1')).toEqual({ status: 'unknown-reply' });
    expect(harness.rows).toHaveLength(0);
    expect(await markFor('m-1')).toMatchObject({ status: 'recorded' });
    expect(harness.rows[0]?.payload).toMatchObject({
      replyTo: managerReplyKey('m-1'),
    });
  });

  it('stamps the script call that marked it', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'manager', sinkFor(harness));

    await harness.broker.markAnswer('run-1', 'manager', 'manager', 'final', {
      scriptCallId: 'x1#6',
    });

    expect(harness.rows[0]?.payload).toMatchObject({
      message: 'final',
      scriptCallId: 'x1#6',
    });
  });

  it('answers a conversation that answers a call that nothing needs marking, writing nothing', async () => {
    const harness = setUp();
    harness.broker.register('run-1', 'reviewer', sinkFor(harness));

    const marked = await harness.broker.markAnswer(
      'run-1',
      'reviewer',
      'reviewer/call-2',
      'final',
    );

    expect(marked).toEqual({ status: 'in-call' });
    expect(harness.rows).toHaveLength(0);
  });

  it('is unavailable to a member no pass registered', async () => {
    const harness = setUp();

    expect(
      await harness.broker.markAnswer('run-1', 'agent', 'agent', 'final'),
    ).toMatchObject({ status: 'unavailable' });
  });
});

describe('RunOutcomeBroker — a success while goals stand open', () => {
  const goal = (
    id: string,
    status: 'open' | 'achieved' | 'not_achieved' | 'dropped',
    text = `Goal ${id}`,
  ) => ({
    id,
    text,
    source: 'agent' as const,
    status,
    evidence: status === 'open' ? null : 'done',
    memberId: null,
    createdAt: '2026-12-04T10:00:00.000Z',
    closedAt: status === 'open' ? null : '2026-12-04T11:00:00.000Z',
  });
  const SUCCESS = {
    kind: 'success' as const,
    summary: 'Everything on the board is merged.',
    needsYou: null,
    mainPage: null,
  };

  /** A team run whose lead writes the goals, and a goals column holding these. */
  function leadRun(...goals: ReturnType<typeof goal>[]): Harness {
    const harness = setUp();
    harness.run!.goals = goals.length === 0 ? null : JSON.stringify(goals);
    harness.broker.register('run-1', 'lead', sinkFor(harness));
    harness.goalWriters.register(
      'run-1',
      'lead',
      { runId: 'run-1' },
      { offeredTo: (conversationId) => conversationId === null },
    );
    return harness;
  }

  const recordSuccess = (harness: Harness, caller = 'lead') =>
    harness.broker.recordThread('run-1', 'lead', caller, SUCCESS);

  it('refuses the lead, naming every open goal and what to do with each, and writes nothing', async () => {
    const harness = leadRun(
      goal('g1', 'open', 'Cover the whole board'),
      goal('g2', 'open'),
      goal('g3', 'achieved'),
      goal('g4', 'open'),
    );

    const outcome = await recordSuccess(harness);

    expect(outcome).toMatchObject({ status: 'refused' });
    const reason = (outcome as { reason: string }).reason;
    expect(reason).toContain('g1 ("Cover the whole board")');
    expect(reason).toContain('g2 ("Goal g2")');
    expect(reason).toContain('g4 ("Goal g4")');
    expect(reason).not.toContain('g3');
    expect(reason).toContain('achieved with the evidence');
    expect(reason).toContain('dropped');
    expect(reason).toContain('not_achieved with the reason');
    expect(reason).toContain('closes none of them for you');
    expect(harness.rows).toEqual([]);
    expect(harness.run!.threadOutcome).toBeNull();
  });

  it('refuses the same success again once a goal was reopened, never answering it as unchanged', async () => {
    const harness = leadRun(goal('g1', 'achieved'));
    expect(await recordSuccess(harness)).toMatchObject({ status: 'recorded' });
    const standing = harness.run!.threadOutcome;
    const rows = harness.rows.length;
    harness.run!.goals = JSON.stringify([goal('g1', 'open')]);

    const again = await recordSuccess(harness);

    expect(again).toMatchObject({ status: 'refused' });
    expect((again as { reason: string }).reason).toContain('g1');
    expect(harness.rows).toHaveLength(rows);
    expect(harness.run!.threadOutcome).toBe(standing);
  });

  it('leaves every goal exactly as it was', async () => {
    const harness = leadRun(goal('g1', 'open'), goal('g2', 'open'));
    const before = harness.run!.goals;

    await recordSuccess(harness);

    expect(harness.run!.goals).toBe(before);
  });

  it('refuses again while they stay open, and records once each is closed', async () => {
    const harness = leadRun(goal('g1', 'open'), goal('g2', 'open'));
    expect(await recordSuccess(harness)).toMatchObject({ status: 'refused' });
    expect(await recordSuccess(harness)).toMatchObject({ status: 'refused' });

    harness.run!.goals = JSON.stringify([
      goal('g1', 'achieved'),
      goal('g2', 'dropped'),
    ]);

    expect(await recordSuccess(harness)).toEqual({
      status: 'recorded',
      seq: 101,
    });
    expect(harness.rows.map((row) => row.kind)).toEqual(['thread_outcome']);
  });

  it('names a goal closed not_achieved as reconciled, leaving the divergence to be shown', async () => {
    const harness = leadRun(goal('g1', 'not_achieved'));

    expect(await recordSuccess(harness)).toEqual({
      status: 'recorded',
      seq: 101,
    });
  });

  it('records a success when the run has no goals', async () => {
    const harness = leadRun();

    expect(await recordSuccess(harness)).toEqual({
      status: 'recorded',
      seq: 101,
    });
  });

  it.each(['partial', 'failed', 'abandoned'] as const)(
    'records %s with goals open',
    async (kind) => {
      const harness = leadRun(goal('g1', 'open'));

      expect(
        await harness.broker.recordThread('run-1', 'lead', 'lead', {
          ...SUCCESS,
          kind,
        }),
      ).toEqual({ status: 'recorded', seq: 101 });
    },
  );

  it('marks an answer alone with goals open', async () => {
    const harness = leadRun(goal('g1', 'open'));

    expect(
      await harness.broker.markAnswer('run-1', 'lead', 'lead', 'final'),
    ).toEqual({ status: 'recorded', seq: 101 });
  });

  it('does not hold a member that cannot close goals', async () => {
    const harness = leadRun(goal('g1', 'open'));
    harness.broker.register('run-1', 'builder', sinkFor(harness));
    harness.goalWriters.register(
      'run-1',
      'builder',
      { runId: 'run-1' },
      {
        offeredTo: () => false,
      },
    );

    expect(
      await harness.broker.recordThread('run-1', 'builder', 'builder', SUCCESS),
    ).toMatchObject({ status: 'recorded' });
  });

  it('does not hold the lead while it answers a call in another conversation', async () => {
    const harness = leadRun(goal('g1', 'open'));

    expect(await recordSuccess(harness, 'lead/chat-2')).toMatchObject({
      status: 'recorded',
    });
  });

  it('does not hold a chat, whose agent registers no goal writer', async () => {
    const harness = setUp();
    harness.run!.teamId = null;
    harness.run!.goals = JSON.stringify([goal('g1', 'open')]);
    harness.broker.register('run-1', 'agent', sinkFor(harness));

    expect(
      await harness.broker.recordThread('run-1', 'agent', 'agent', SUCCESS),
    ).toEqual({ status: 'recorded', seq: 101 });
  });
});

describe('RunOutcomeBroker — a success while a check is not proven', () => {
  let dir: string;
  let db: Awaited<ReturnType<typeof goalChecksDb>>;
  let harness: Harness;
  let broker: RunOutcomeBroker;
  const RUN = 'run-1';

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'goal-success-'));
    db = await goalChecksDb(dir);
    db.proofs.onModuleInit();
    harness = setUp();
    const itemDao = {
      newestUserMessagePerRun: async () => new Map(),
      ownFlowRows: async () => [],
      rowsOfKinds: async () => [],
    } as unknown as ItemDao;
    broker = new RunOutcomeBroker(
      db.em,
      db.runDao,
      new RunOutcomeHistoryService(db.em, itemDao, {
        all: () => new Map(),
      } as unknown as AgentAdapterRegistry),
      {} as unknown as PullRequestCaptureService,
      db.bus,
      {
        read: async () => ({ artifacts: [] }),
      } as unknown as ChatArtifactsService,
      harness.goalWriters,
      db.goals,
      db.proofs,
    );
  });

  afterEach(async () => {
    db.checks.stopRun(RUN);
    await db.registry.settled(RUN, 5_000);
    await db.goals.deliverChecks(RUN, new Set());
    await db.orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  async function checkedGoals(teamId: string | null = null): Promise<void> {
    await db.seedRun(RUN, { teamId });
    const added = await db.goals.add(RUN, CHECK_AGENT, [
      {
        text: 'All payment tests pass',
        source: 'user',
        check: db.check('true'),
      },
      { text: 'Rollout plan agreed', source: 'agent' },
    ]);
    expect(added.status).toBe('ok');
    broker.register(RUN, 'agent', sinkFor(harness));
  }
  const complete = (id: string) =>
    db.checks.complete(RUN, CHECK_AGENT, id, 'all green', 60_000);
  const record = (
    kind: 'success' | 'partial' | 'failed' = 'success',
    member = 'agent',
    caller = member,
  ) =>
    broker.recordThread(RUN, member, caller, {
      kind,
      summary: 'Payments charge once.',
      needsYou: null,
      mainPage: null,
    });
  /** A turn of the run ends, and what follows it has been written. */
  const turnEnds = async () => {
    const reads = db.code.reads;
    db.bus.publish({
      runId: RUN,
      item: { kind: 'turn_complete' },
    } as unknown as Parameters<AgentEventBus['publish']>[0]);
    await vi.waitFor(() => expect(db.code.reads).toBeGreaterThan(reads));
    await db.goals.list(RUN);
    await db.goals.deliverChecks(RUN, new Set());
  };
  /** The outcome clients hold: the newest announce that says one. */
  const served = () =>
    db.announced.findLast((event) => event.outcome !== undefined)?.outcome ??
    null;

  it.each([
    ['a chat', 'agent', 'agent', null],
    ['a member that is not the lead', 'builder', 'builder/c1', 'dev-team'],
  ] as const)(
    'refuses %s, names the goal and why, leaves one line in the thread, and still takes partial and failed',
    async (_who, member, caller, team) => {
      await checkedGoals(team);
      broker.register(RUN, member, sinkFor(harness));

      const refused = await record('success', member, caller);
      expect(refused).toMatchObject({ status: 'refused' });
      const { reason } = refused as { reason: string };
      expect(reason).toContain('g1 ("All payment tests pass")');
      expect(reason).not.toContain('g2');
      await record('success', member, caller);
      expect(db.notes).toMatchObject([
        {
          kind: 'success_refused',
          goalIds: ['g1'],
          detail: '1 of 2 goals is not proven',
        },
      ]);
      expect(harness.rows).toEqual([]);

      expect(await record('partial', member, caller)).toMatchObject({
        status: 'recorded',
      });
      expect(await record('failed', member, caller)).toMatchObject({
        status: 'recorded',
      });
    },
  );

  it('refuses the lead, with the goals that only stay open beside the unproven ones', async () => {
    await checkedGoals('dev-team');
    harness.goalWriters.register(
      RUN,
      'agent',
      { runId: RUN },
      { offeredTo: (conversationId) => conversationId === null },
    );

    const refused = (await record()) as { status: string; reason: string };

    expect(refused.status).toBe('refused');
    expect(refused.reason).toContain('g1');
    expect(refused.reason).toContain('g2');
  });

  it('takes a success once the check passed, and keeps what proved it on the row whatever happens later', async () => {
    await checkedGoals();
    await complete('g1');

    expect(await record()).toMatchObject({ status: 'recorded' });

    expect(harness.rows.at(-1)?.payload).toMatchObject({
      kind: 'success',
      proofs: [
        { goalId: 'g1', sha: db.code.sha, state: 'proven' },
        { goalId: 'g2', state: 'not_proven' },
      ],
    });
  });

  it('counts on the row the goals the chat counts, those closed with no check included', async () => {
    await checkedGoals();
    await complete('g1');
    await db.goals.close(RUN, CHECK_AGENT, 'g2', 'achieved', 'Agreed.');

    expect(await record()).toMatchObject({ status: 'recorded' });

    expect(harness.rows.at(-1)?.payload).toMatchObject({
      proofs: [
        { goalId: 'g1', state: 'proven' },
        { goalId: 'g2', state: 'on_word' },
      ],
    });
  });

  it('refuses a success over code edited since the check, and takes it for a goal marked never out of date', async () => {
    await checkedGoals();
    await complete('g1');
    db.code.tree = 'tree-2';

    expect(await record()).toMatchObject({ status: 'refused' });
    expect((await db.goal(RUN, 'g1')).status).toBe('achieved');

    await db.goals.update(RUN, CHECK_USER, 'g1', {
      check: db.check('true', { neverStale: true }),
    });
    expect(await record()).toMatchObject({ status: 'recorded' });
  });

  it('takes a success where nobody can say which code there is: a passed check counts, an out of date one does not', async () => {
    await checkedGoals();
    db.code.unread = 'no_repository';
    await complete('g1');
    expect((await db.goal(RUN, 'g1')).check?.proof).toBe('unidentified');
    expect(await record()).toMatchObject({ status: 'recorded' });

    db.code.unread = null;
    await db.goals.update(RUN, CHECK_USER, 'g1', { check: db.check('exit 0') });
    await complete('g1');
    db.code.tree = 'tree-2';
    await db.proofs.refresh(RUN);
    db.code.unread = 'no_window';
    expect(await record()).toMatchObject({ status: 'refused' });
  });

  it('shows no success of its own for a thread that fell silent after a refusal, and one once the check passes again', async () => {
    await checkedGoals();
    await complete('g1');
    await db.goals.close(RUN, CHECK_AGENT, 'g2', 'achieved', 'agreed');
    await turnEnds();
    expect(served()).toMatchObject({ kind: 'success', source: 'goals' });

    db.code.tree = 'tree-2';
    expect(await record()).toMatchObject({ status: 'refused' });
    await turnEnds();
    expect(served()).toBeNull();

    await db.runForUser(RUN, 'g1');
    await vi.waitFor(() =>
      expect(served()).toMatchObject({ kind: 'success', source: 'goals' }),
    );
  });

  it('does not take back the success of a thread that ended before the code changed', async () => {
    await checkedGoals();
    await complete('g1');
    await db.goals.close(RUN, CHECK_AGENT, 'g2', 'achieved', 'agreed');
    await turnEnds();

    db.code.tree = 'tree-2';
    await db.proofs.refresh(RUN);

    expect((await db.goal(RUN, 'g1')).check?.proof).toBe('stale');
    expect(served()).toMatchObject({ kind: 'success', source: 'goals' });
  });
});
