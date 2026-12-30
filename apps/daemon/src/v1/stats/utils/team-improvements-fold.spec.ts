import { describe, expect, it } from 'vitest';

import type {
  GoalLedgerRow,
  RunOutcomeLedgerRow,
  StageLedgerRow,
  TeamRecommendationRow,
  ThreadLedgerRow,
} from '../stats.types';
import {
  foldTeamImprovements,
  type TeamAnalysisChat,
  type TeamImprovementsInput,
} from './team-improvements-fold';
import {
  foldOutcomes,
  newestOutcomes,
  type TeamStatsUsageRow,
} from './team-stats-fold';

/** A Wednesday; its week began on Monday, December 28. */
const NOW = new Date(2026, 11, 30, 18);

function daysAgo(days: number, hour = 9): Date {
  return new Date(2026, 11, 30 - days, hour);
}

function chat(
  runId: string,
  occurredAt: Date,
  version = 'v1',
): ThreadLedgerRow {
  return {
    runId,
    occurredAt,
    slug: 'atlas',
    child: null,
    version,
    inferred: false,
  };
}

let seq = 0;

function outcome(
  runId: string,
  occurredAt: Date,
  acceptance: RunOutcomeLedgerRow['acceptance'],
  changesRequestedRounds: number | null = 0,
): RunOutcomeLedgerRow {
  seq += 1;
  return {
    runId,
    sourceSeq: seq,
    occurredAt,
    teamSlug: 'atlas',
    prOwner: 'acme',
    prRepo: 'atlas',
    prNumber: seq,
    prUrl: `https://github.com/acme/atlas/pull/${seq}`,
    draft: false,
    reviewRounds: 1,
    acceptance,
    questionsAsked: 0,
    changesRequestedRounds,
    msToAccepted: null,
  };
}

function stage(
  runId: string,
  occurredAt: Date,
  action: StageLedgerRow['action'],
  stageId = 'build',
): StageLedgerRow {
  seq += 1;
  return {
    runId,
    seq,
    occurredAt,
    teamSlug: 'atlas',
    memberId: 'lead',
    lead: null,
    stageId,
    action,
    enteredAt: null,
    durationMs: null,
  };
}

function spend(
  runId: string,
  occurredAt: Date,
  costUsd: number | null,
): TeamStatsUsageRow {
  seq += 1;
  return {
    runId,
    seq,
    occurredAt,
    memberId: 'lead',
    agentKind: 'claude',
    costUsd,
    estimatedCostUsd: null,
    durationMs: 1_000,
    numTurns: 1,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    thinkingTokens: null,
    heldMs: null,
  } as TeamStatsUsageRow;
}

function goal(runId: string, fields: Partial<GoalLedgerRow>): GoalLedgerRow {
  return {
    runId,
    status: 'achieved',
    closedBy: 'agent',
    checkSince: null,
    ...fields,
  };
}

function suggestion(
  chatRunId: string,
  filedAt: Date,
  fields: Partial<TeamRecommendationRow> = {},
): TeamRecommendationRow {
  seq += 1;
  return {
    slug: 'atlas',
    chatRunId,
    chatKind: 'analysis',
    cardSeq: 1,
    filedAt,
    libraryVersion: null,
    itemId: `W-${seq}`,
    target: 'team',
    territory: 'own',
    kind: 'role',
    location: 'lead',
    title: `Suggestion ${seq}`,
    change: '',
    rootCause: '',
    minutesSaved: 1,
    costSavedUsd: null,
    expectedOutcome: null,
    confidence: 80,
    risk: 'low',
    selectedAt: null,
    outcome: null,
    outcomeNote: null,
    outcomeAt: null,
    outcomeSeq: null,
    taskId: null,
    applyAction: null,
    ...fields,
  };
}

function applied(chatRunId: string, at: Date, title: string) {
  return suggestion(chatRunId, at, {
    title,
    selectedAt: at,
    outcome: 'applied',
  });
}

function analysis(
  runId: string,
  status: TeamAnalysisChat['status'] = 'completed',
  startedAt = daysAgo(20),
): TeamAnalysisChat {
  return { runId, startedAt, status, archivedAt: null, chats: 20 };
}

/** Takes the outcomes as the ledger holds them, a row for each chat. */
function fold({
  outcomes = [],
  ...input
}: Partial<Omit<TeamImprovementsInput, 'accepted'>>) {
  return foldTeamImprovements({
    slug: 'atlas',
    base: null,
    asked: {},
    now: NOW,
    threads: [],
    usage: [],
    polledKinds: [],
    outcomes: newestOutcomes(outcomes),
    accepted: newestOutcomes(
      outcomes.filter(({ acceptance }) => acceptance === 'accepted'),
    ),
    stages: [],
    goals: [],
    recommendations: [],
    analyses: [],
    analysisStarts: new Map(),
    ...input,
  });
}

/** One chat an hour from `from` on, so none falls on another day. */
function chats(
  prefix: string,
  count: number,
  from: Date,
  version = 'v1',
): ThreadLedgerRow[] {
  return Array.from({ length: count }, (_, index) =>
    chat(
      `${prefix}-${index}`,
      new Date(from.getTime() + index * 60_000),
      version,
    ),
  );
}

describe('foldTeamImprovements', () => {
  describe('the measures', () => {
    it('sends back exactly what Results does not count as accepted the first time', () => {
      const at = daysAgo(3);
      const outcomes = [
        ...Array.from({ length: 7 }, () => outcome('run-1', at, 'accepted')),
        outcome('run-1', at, 'accepted', 2),
        outcome('run-1', at, 'accepted', 1),
        outcome('run-1', at, 'changes_requested', 1),
        outcome('run-1', at, 'not_yet', 1),
        outcome('run-1', at, 'not_needed'),
        outcome('run-1', at, 'accepted', null),
        outcome('run-1', at, 'changes_requested', null),
      ];

      const { now } = fold({ threads: [chat('run-1', at)], outcomes });

      expect(now.sentBack).toEqual({
        part: 3,
        whole: 10,
        value: 0.3,
        few: false,
      });
      expect(now.sentBack.value).toBeCloseTo(
        1 - foldOutcomes(outcomes).firstTimeShare!,
      );
    });

    it('counts a pull request two chats recorded once, with the spend of the chat that recorded it last', () => {
      const first = outcome('first', daysAgo(3), 'changes_requested', 1);
      const again = {
        ...outcome('second', daysAgo(1), 'accepted'),
        prNumber: first.prNumber,
        prUrl: first.prUrl,
      };
      const { now } = fold({
        threads: [chat('first', daysAgo(3)), chat('second', daysAgo(2))],
        usage: [
          spend('first', daysAgo(3), 100),
          spend('second', daysAgo(2), 8),
        ],
        outcomes: [first, again],
      });

      expect(now.sentBack).toMatchObject({ part: 1, whole: 1 });
      expect(now.cost).toMatchObject({ usd: 8, accepted: 1 });
    });

    it('keeps the price of a pull request another chat later says needed no acceptance', () => {
      const accepted = Array.from({ length: 10 }, () =>
        outcome('built', daysAgo(3), 'accepted'),
      );
      const { now } = fold({
        threads: [chat('built', daysAgo(4)), chat('looked', daysAgo(1))],
        usage: [spend('built', daysAgo(4), 30), spend('looked', daysAgo(1), 5)],
        outcomes: [
          ...accepted,
          {
            ...outcome('looked', daysAgo(1), 'not_needed'),
            prNumber: accepted[0]!.prNumber,
            prUrl: accepted[0]!.prUrl,
          },
        ],
      });

      expect(now.cost).toMatchObject({ usd: 30, accepted: 10, value: 3 });
      expect(now.sentBack.whole).toBe(9);
    });

    it('counts a reopened stage against the week it was completed in, once however often it was reopened', () => {
      const lastWeek = daysAgo(8);
      const stages = [
        ...Array.from({ length: 9 }, (_, index) =>
          stage(`run-${index}`, lastWeek, 'complete'),
        ),
        ...Array.from({ length: 3 }, (_, index) =>
          stage(`run-${index}`, lastWeek, 'skip', 'plan'),
        ),
        stage('run-0', daysAgo(1), 'reopen'),
        stage('run-0', daysAgo(1), 'reopen'),
        stage('run-1', daysAgo(1), 'reopen', 'plan'),
        stage('run-0', daysAgo(0), 'complete'),
        stage('run-0', daysAgo(0), 'reopen'),
        stage('run-0', daysAgo(0), 'complete'),
        stage('run-5', daysAgo(0), 'complete', 'ship'),
      ];

      const { now, weeks } = fold({
        threads: [chat('run-0', lastWeek)],
        stages,
      });

      expect(now.reopened).toMatchObject({ part: 3, whole: 15, value: 0.2 });
      expect(
        weeks.map(({ reopened: { part, whole } }) => [part, whole]),
      ).toEqual([
        [2, 12],
        [1, 3],
      ]);
    });

    it('divides all a chat cost by its accepted pull requests, and leaves out a chat without a price', () => {
      const at = daysAgo(2);
      const { now } = fold({
        threads: [
          chat('four', at),
          chat('none', at),
          chat('unpriced', at),
          chat('older', daysAgo(20)),
        ],
        asked: { from: daysAgo(6, 0) },
        usage: [
          spend('four', at, 18),
          spend('four', daysAgo(1), 12),
          spend('none', at, 10),
          spend('unpriced', at, null),
          spend('older', at, 500),
        ],
        outcomes: [
          ...Array.from({ length: 4 }, () => outcome('four', at, 'accepted')),
          outcome('none', at, 'not_needed'),
          outcome('unpriced', at, 'accepted'),
          outcome('older', at, 'accepted'),
        ],
      });

      expect(now.cost).toMatchObject({ usd: 30, accepted: 4, value: 7.5 });
    });

    it('proves a goal by a passed check or the user, never by an agent’s word', () => {
      const at = daysAgo(2);
      const checkSince = at;
      const { now } = fold({
        threads: [chat('run-1', at)],
        goals: [
          goal('run-1', { closedBy: 'geniro', checkSince }),
          goal('run-1', { closedBy: 'user', checkSince }),
          goal('run-1', { closedBy: 'agent', checkSince }),
          goal('run-1', { status: 'not_achieved', checkSince }),
          goal('run-1', { status: 'dropped', closedBy: 'user', checkSince }),
          goal('run-1', { status: 'open', closedBy: null, checkSince }),
          goal('run-1', { closedBy: 'user' }),
        ],
      });

      expect(now.proven).toMatchObject({ part: 2, whole: 4 });
      expect(
        fold({ threads: [chat('run-1', at)], goals: [goal('run-1', {})] }).now
          .proven,
      ).toEqual({ part: 0, whole: 0, value: null, few: true });
    });

    it('draws every week of the period, the one that still runs apart', () => {
      const { weeks, previous } = fold({
        threads: [chat('run-1', daysAgo(40))],
        asked: { from: daysAgo(29, 0) },
      });

      expect(weeks.map(({ week, over }) => [week, over])).toEqual([
        ['2026-12-01', true],
        ['2026-12-07', true],
        ['2026-12-14', true],
        ['2026-12-21', true],
        ['2026-12-28', false],
      ]);
      expect(previous).toBeNull();
    });
  });

  describe('what is suggested', () => {
    const filedAt = daysAgo(3);

    it('waits on the newest card until it is applied, kept as a report or its chat is gone', () => {
      const card = [
        suggestion('older', daysAgo(20)),
        suggestion('newest', filedAt, { title: 'Test the empty state' }),
        suggestion('newest', filedAt),
        suggestion('builder', daysAgo(1), { chatKind: 'builder' }),
      ];
      const analyses = [analysis('newest'), analysis('older')];
      const of = (
        recommendations: TeamRecommendationRow[],
        live: TeamAnalysisChat[] = analyses,
      ) =>
        fold({
          recommendations,
          analyses: live,
          analysisStarts: new Map([
            ['older', daysAgo(20)],
            ['newest', filedAt],
          ]),
        });

      const waiting = of(card);
      expect(waiting.analysis).toMatchObject({
        state: 'waiting',
        runId: 'newest',
        at: filedAt.toISOString(),
      });
      expect(waiting.suggestions.map(({ title }) => title)).toEqual([
        'Test the empty state',
        card[2]!.title,
      ]);

      const report = of(
        card.map((row) =>
          row.chatRunId === 'newest' ? { ...row, outcome: 'skipped' } : row,
        ),
      );
      const appliedOne = of(
        card.map((row, index) =>
          index === 1 ? { ...row, selectedAt: daysAgo(1) } : row,
        ),
      );
      const deleted = of(card, [analysis('older')]);
      for (const { analysis: state, suggestions } of [
        report,
        appliedOne,
        deleted,
      ]) {
        expect(state.state).toBe('idle');
        expect(suggestions).toEqual([]);
      }
    });

    it('still waits on the newest analysis’s card after an earlier one was continued and filed another', () => {
      const continuedAt = daysAgo(1);
      const {
        analysis: state,
        suggestions,
        since,
      } = fold({
        threads: [chat('after', daysAgo(2))],
        recommendations: [
          suggestion('older', daysAgo(20)),
          suggestion('newest', filedAt, { title: 'Test the empty state' }),
          suggestion('older', continuedAt, { cardSeq: 9 }),
        ],
        analyses: [analysis('newest'), analysis('older')],
      });

      expect(state).toMatchObject({
        state: 'waiting',
        runId: 'newest',
        at: filedAt.toISOString(),
      });
      expect(suggestions.map(({ title }) => title)).toEqual([
        'Test the empty state',
      ]);
      expect(since).toMatchObject({ at: continuedAt.toISOString(), chats: 0 });
    });

    it('keeps the newest analysis’s suggestions when an earlier one, continued after it, is deleted', () => {
      const { analysis: state, suggestions } = fold({
        recommendations: [
          suggestion('older', daysAgo(20)),
          suggestion('newest', filedAt, { title: 'Test the empty state' }),
          suggestion('older', daysAgo(1), { cardSeq: 9 }),
        ],
        analyses: [analysis('newest', 'completed', filedAt)],
        analysisStarts: new Map([
          ['older', daysAgo(20)],
          ['newest', filedAt],
        ]),
      });

      expect(state).toMatchObject({ state: 'waiting', runId: 'newest' });
      expect(suggestions.map(({ title }) => title)).toEqual([
        'Test the empty state',
      ]);
    });

    it('does not bring an earlier card back once the analysis started after it is deleted, whichever filed last', () => {
      const { analysis: state, suggestions } = fold({
        recommendations: [
          suggestion('older', daysAgo(20)),
          suggestion('newest', filedAt),
          suggestion('older', daysAgo(1), { cardSeq: 9 }),
        ],
        analyses: [analysis('older')],
        analysisStarts: new Map([
          ['older', daysAgo(20)],
          ['newest', filedAt],
        ]),
      });

      expect(state.state).toBe('idle');
      expect(suggestions).toEqual([]);
    });

    it('puts the old card out as soon as a new analysis starts, and leaves it out when that one files nothing', () => {
      const recommendations = [suggestion('older', filedAt)];
      const started = fold({
        recommendations,
        analyses: [analysis('new', 'running'), analysis('older')],
      });
      const endedWithout = fold({
        recommendations,
        analyses: [analysis('new', 'failed'), analysis('older')],
      });

      expect(started.analysis).toMatchObject({
        state: 'running',
        runId: 'new',
      });
      expect(started.suggestions).toEqual([]);
      expect(endedWithout.analysis.state).toBe('idle');
      expect(endedWithout.suggestions).toEqual([]);
    });

    it('does not read as an analysis in progress while the chat only applies what was picked', () => {
      const { analysis: state } = fold({
        recommendations: [
          suggestion('newest', filedAt, { selectedAt: daysAgo(0) }),
        ],
        analyses: [analysis('newest', 'running')],
      });
      expect(state.state).toBe('idle');
    });

    it('counts the chats and sent back pull requests since the newest card, its chat deleted or not', () => {
      const threads = [
        chat('before', daysAgo(5)),
        chat('after-1', daysAgo(2)),
        chat('after-2', daysAgo(1)),
      ];
      const outcomes = [
        outcome('before', daysAgo(1), 'changes_requested', 1),
        outcome('after-1', daysAgo(1), 'accepted', 1),
        outcome('after-2', daysAgo(1), 'accepted'),
      ];

      expect(
        fold({
          threads,
          outcomes,
          recommendations: [suggestion('gone', filedAt)],
        }).since,
      ).toEqual({ at: filedAt.toISOString(), chats: 2, sentBack: 1 });
      const never = fold({ threads, outcomes });
      expect(never.analysis.state).toBe('none');
      expect(never.since).toEqual({ at: null, chats: 3, sentBack: 2 });
    });
  });

  describe('what was applied', () => {
    it('compares the chats before the first press of a day with those after its last, and never one chat twice', () => {
      const first = daysAgo(10, 10);
      const second = daysAgo(10, 15);
      const earlier = daysAgo(20, 10);
      const threads = [
        ...chats('long-ago', 12, daysAgo(60)),
        ...chats('before', 11, daysAgo(15)),
        chat('between', daysAgo(10, 12)),
        ...chats('after', 10, daysAgo(8), 'v2'),
        chat('after-v3', daysAgo(5), 'v3'),
      ];
      const { applied: days } = fold({
        // The page's period never cuts a window.
        asked: { from: daysAgo(3) },
        threads,
        outcomes: [
          ...threads
            .filter(({ runId }) => runId.startsWith('after-'))
            .map(({ runId }) => outcome(runId, daysAgo(1), 'accepted')),
          outcome('before-0', daysAgo(1), 'changes_requested', 1),
        ],
        recommendations: [
          applied('first', earlier, 'Shorter notes'),
          applied('second', first, 'Open the screen'),
          suggestion('second', first),
          applied('third', second, 'Test the empty state'),
          { ...applied('third', second, 'Fix the helper'), target: 'external' },
        ],
        analyses: [analysis('third'), analysis('first')],
      });

      expect(days).toHaveLength(2);
      const [day] = days;
      expect(day).toMatchObject({
        day: '2026-12-20',
        applied: 2,
        offered: 3,
        tasks: 1,
        titles: ['Open the screen', 'Test the empty state'],
        chats: [
          { runId: 'third', gone: false },
          { runId: 'second', gone: true },
        ],
        enough: true,
        open: true,
        versions: 2,
      });
      expect([day!.before.chats, day!.after.chats]).toEqual([11, 11]);
      expect(day!.before.sentBack).toMatchObject({ part: 1, whole: 1 });
      expect(day!.after.sentBack).toMatchObject({ part: 0, whole: 11 });
      expect(days[1]!.before.chats).toBe(0);
    });

    it('opens the last started analysis whose suggestion was applied that day, not one that only filed tasks', () => {
      const { applied: days } = fold({
        recommendations: [
          applied('newer', daysAgo(6, 10), 'Open the screen'),
          applied('older', daysAgo(6, 16), 'Shorter notes'),
          applied('deleted', daysAgo(6, 17), 'One question card'),
          {
            ...applied('task-only', daysAgo(6, 18), 'Fix it'),
            target: 'external',
          },
        ],
        analyses: [analysis('task-only'), analysis('newer'), analysis('older')],
      });

      expect(days[0]).toMatchObject({
        titles: ['Open the screen', 'Shorter notes', 'One question card'],
        tasks: 1,
        chats: [
          { runId: 'newer', gone: false },
          { runId: 'older', gone: false },
          { runId: 'deleted', gone: true },
        ],
      });
    });

    it('takes no more chats after a day once the next one or 30 days passed', () => {
      const openOf = (...days: number[]) =>
        fold({
          recommendations: days.map((ago) =>
            applied(`on-${ago}`, daysAgo(ago), 'Shorter notes'),
          ),
        }).applied.map(({ open }) => open);

      expect(openOf(45, 6, 5)).toEqual([true, false, false]);
      expect(openOf(31)).toEqual([false]);
    });

    it('counts the one version its later chats ran, whoever made it', () => {
      const { applied: days } = fold({
        threads: chats('after', 10, daysAgo(4), 'edited-by-hand'),
        recommendations: [applied('one', daysAgo(6), 'Shorter notes')],
      });

      expect(days[0]!.versions).toBe(1);
    });

    it('makes no day of a press that only filed tasks, nor cuts another day’s chats by it', () => {
      const { applied: days } = fold({
        threads: chats('after', 12, daysAgo(4)),
        recommendations: [
          applied('one', daysAgo(6), 'Shorter notes'),
          { ...applied('two', daysAgo(5), 'Fix it'), target: 'external' },
          suggestion('three', daysAgo(5), {
            selectedAt: daysAgo(5),
            outcome: 'failed',
          }),
        ],
      });

      expect(days.map(({ day, after }) => [day, after.chats])).toEqual([
        ['2026-12-24', 12],
      ]);
    });

    it('says a side has too few chats, whichever it is', () => {
      const sides = (before: number, after: number) =>
        fold({
          threads: [
            ...chats('before', before, daysAgo(9)),
            ...chats('after', after, daysAgo(4)),
          ],
          recommendations: [applied('one', daysAgo(6), 'Shorter notes')],
        }).applied[0]!.enough;

      expect([sides(10, 9), sides(9, 10), sides(10, 10)]).toEqual([
        false,
        false,
        true,
      ]);
    });
  });
});
