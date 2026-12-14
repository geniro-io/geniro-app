import { describe, expect, it } from 'vitest';

import type {
  HostWake,
  RunStatusEvent,
  StageProgress,
} from '../../agents/chat.types';
import type { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { HostWakeBus } from '../../agents/services/host-wake.bus';
import {
  STAGE_REMINDER_ROW,
  wakeKindOf,
} from '../../agents/utils/thread-answer';
import { member, teamOf } from '../__tests__/team-builders';
import type { StageMoveResult, Team } from '../teams.types';
import type { StageMoved } from '../teams.types';
import type { StageService } from './stage.service';
import { StageWakeService } from './stage-wake.service';
import type { TeamExecutorService } from './team-executor.service';

const TEAM: Team = teamOf([member('lead'), member('helper')], {
  stages: [
    { id: 'build', title: 'Build', goal: 'built', next: ['review'] },
    { id: 'review', title: 'Review', goal: 'approved' },
  ],
});

const PROGRESS: StageProgress = {
  rev: 3,
  current: 'build',
  position: { index: 1, total: 2 },
  stages: [],
};

const REOPENED: Extract<StageMoveResult, { ok: true }> = {
  ok: true,
  lead: 'lead',
  team: TEAM,
  stages: TEAM.stages!,
  progress: PROGRESS,
  resets: ['review'],
  payload: {
    action: 'reopen',
    stageId: 'build',
    stageTitle: 'Build',
    text: 'the tests fail',
    rev: 3,
    by: { kind: 'user', via: 'desktop' },
  },
};

type Note = {
  action: 'nudge' | 'stalled';
  stageId: string;
  rev: number;
};

function setUp(options: {
  result?: StageMoveResult;
  archived?: boolean;
  canWake?: boolean;
  continues?: boolean;
  progress?: StageProgress | null;
  waiting?: boolean;
  notes?: Note[];
  noteRefused?: boolean;
  noLead?: boolean;
  leadSpoke?: boolean;
  /** The seq of the row a restart wrote, -1 for none. */
  interruptedAt?: number;
}): {
  service: StageWakeService;
  published: HostWake[];
  continued: { memberId: string; text: string }[];
  moves: unknown[];
  notes: Note[];
  notified: RunStatusEvent[];
  settled: ((runId: string) => void)[];
  setCachedRev: (rev: number) => void;
  bumpGeneration: () => void;
  moved: ((runId: string, moved: StageMoved) => void)[];
  spokeAsked: { memberId: string; seq: number }[];
} {
  const spokeAsked: { memberId: string; seq: number }[] = [];
  const moved: ((runId: string, moved: StageMoved) => void)[] = [];
  let cachedRev = (options.progress ?? PROGRESS).rev;
  let generation = 0;
  const notes: Note[] = [...(options.notes ?? [])];
  const notified: RunStatusEvent[] = [];
  const settled: ((runId: string) => void)[] = [];
  const published: HostWake[] = [];
  const continued: { memberId: string; text: string }[] = [];
  const moves: unknown[] = [];
  const stages = {
    move: async (...args: unknown[]) => {
      moves.push(args);
      return (
        options.result ?? {
          ...REOPENED,
          payload: { ...REOPENED.payload, rev: 2 + moves.length },
        }
      );
    },
    current: async () =>
      options.progress === null
        ? null
        : {
            stages: TEAM.stages!,
            progress: options.progress ?? PROGRESS,
          },
    cached: () => ({
      progress: { ...PROGRESS, rev: cachedRev },
    }),
    generation: () => generation,
    isWaiting: async () => options.waiting === true,
    interruptedAt: async () => options.interruptedAt ?? -1,
    notesOf: async () =>
      notes.map((note, index) => ({ ...note, seq: 10 * (index + 1) })),
    spokeSince: async (_runId: string, memberId: string, seq: number) => {
      spokeAsked.push({ memberId, seq });
      return options.leadSpoke === true;
    },
    onMoved: (listener: (runId: string, moved: StageMoved) => void) => {
      moved.push(listener);
      return () => undefined;
    },
    note: async (
      _runId: string,
      action: 'nudge' | 'stalled',
      stage: { id: string },
      rev: number,
    ) => {
      if (options.noteRefused === true) {
        return false;
      }
      notes.push({ action, stageId: stage.id, rev });
      return true;
    },
  } as unknown as StageService;
  const executor = {
    currentLead: async () => (options.noLead === true ? null : 'lead'),
    canWake: () => options.canWake === true,
    onRunSettledCompleted: (listener: (runId: string) => void) => {
      settled.push(listener);
      return () => undefined;
    },
    continueAsHost: async (_runId: string, memberId: string, text: string) => {
      continued.push({ memberId, text });
      return options.continues === true;
    },
  } as unknown as TeamExecutorService;
  const bus = {
    publish: (wake: HostWake) => published.push(wake),
  } as unknown as HostWakeBus;
  return {
    service: new StageWakeService(stages, executor, bus, {
      publishRunStatus: (event: RunStatusEvent) => notified.push(event),
    } as unknown as AgentEventBus),
    published,
    continued,
    moves,
    notes,
    notified,
    settled,
    setCachedRev: (rev) => {
      cachedRev = rev;
    },
    bumpGeneration: () => {
      generation += 1;
    },
    moved,
    spokeAsked,
  };
}

const REQUEST = {
  action: 'reopen' as const,
  stage: 'build',
  text: 'the tests fail',
};

describe('StageWakeService.userMove', () => {
  it("wakes the lead in its own conversation with the move and the user's reason while a pass can reach it", async () => {
    const h = setUp({ canWake: true });
    const answer = await h.service.userMove('run-1', REQUEST, 'remote', 2);
    expect(answer).toEqual({ progress: PROGRESS, woke: true, hasLead: true });
    expect(h.moves[0]).toEqual([
      'run-1',
      REQUEST,
      { kind: 'user', via: 'remote' },
      { expectedRev: 2 },
    ]);
    expect(h.continued).toEqual([]);
    expect(h.published).toHaveLength(1);
    const [wake] = h.published;
    expect(wake!.owner).toEqual({
      runId: 'run-1',
      memberId: 'lead',
      conversationId: null,
      caller: 'lead',
      target: 'team',
    });
    expect(wake!.prompt).toContain(
      'The user reopened the stage Build (back to pending: Review). Their reason: "the tests fail"',
    );
    expect(wake!.prompt).toContain('Now: Build (build) (1/2).');
    expect(wake!.note).toBe(wake!.prompt);
  });

  it('continues an idle run with no pass through the lead alone, and publishes nothing', async () => {
    const h = setUp({ canWake: false, continues: true });
    const answer = await h.service.userMove('run-1', REQUEST, 'desktop', 2);
    expect(answer.woke).toBe(true);
    expect(h.continued.map((c) => c.memberId)).toEqual(['lead']);
    expect(h.published).toEqual([]);
  });

  it('falls back to the bus — a note owed to the next turn — when the run cannot be continued through the lead alone, and says the lead was not woken', async () => {
    const h = setUp({ canWake: false, continues: false });
    const answer = await h.service.userMove('run-1', REQUEST, 'desktop', 2);
    expect(answer.woke).toBe(false);
    expect(h.continued).toHaveLength(1);
    expect(h.published).toHaveLength(1);
  });

  it('says there is no lead to tell when the team has no trigger, and wakes nobody', async () => {
    const h = setUp({
      canWake: true,
      result: {
        ...REOPENED,
        team: { ...TEAM, triggers: [] },
        lead: null,
      },
    });
    const answer = await h.service.userMove('run-1', REQUEST, 'desktop', 2);
    expect(answer).toEqual({ progress: PROGRESS, woke: false, hasLead: false });
    expect(h.published).toEqual([]);
    expect(h.continued).toEqual([]);
  });

  it('answers a stale revision 409 and any other refusal 400, waking nobody', async () => {
    const stale = setUp({
      result: { ok: false, code: 'STAGE_PROGRESS_CHANGED', message: 'moved' },
    });
    await expect(
      stale.service.userMove('run-1', REQUEST, 'desktop', 0),
    ).rejects.toMatchObject({
      errorCode: 'STAGE_PROGRESS_CHANGED',
      statusCode: 409,
    });
    const refused = setUp({
      result: { ok: false, code: 'NEXT_REQUIRED', message: 'name one' },
    });
    await expect(
      refused.service.userMove('run-1', REQUEST, 'desktop', 0),
    ).rejects.toMatchObject({ errorCode: 'NEXT_REQUIRED', statusCode: 400 });
    expect([...stale.published, ...refused.published]).toEqual([]);
  });

  it('answers an archived run 409 RUN_ARCHIVED, waking nobody', async () => {
    const h = setUp({
      result: { ok: false, code: 'RUN_ARCHIVED', message: 'archived' },
    });
    await expect(
      h.service.userMove('run-1', REQUEST, 'desktop', 0),
    ).rejects.toMatchObject({ errorCode: 'RUN_ARCHIVED', statusCode: 409 });
    expect(h.published).toEqual([]);
  });

  it('gives each move its own wake key, so two moves made while the lead works both reach it', async () => {
    const h = setUp({ canWake: true });
    await h.service.userMove('run-1', REQUEST, 'desktop', 2);
    await h.service.userMove('run-1', REQUEST, 'desktop', 3);
    expect(h.published.map((wake) => wake.key)).toEqual([
      'stage:run-1:3',
      'stage:run-1:4',
    ]);
  });
});

describe('StageWakeService.nudgeIfStalled', () => {
  it('nudges once per (stage, rev), then records stalled and notifies, then says nothing more', async () => {
    const h = setUp({ canWake: true });
    await h.service.nudgeIfStalled('run-1');
    expect(h.notes).toEqual([{ action: 'nudge', stageId: 'build', rev: 3 }]);
    expect(h.published).toHaveLength(1);
    expect(h.published[0]!.prompt).toContain(
      'Stage Build is still open: finish it with move_stage, skip it with a reason, or say what blocks it.',
    );
    expect(h.published[0]!.prompt).toContain(
      "What you already told the user stands on this thread's card: do not repeat it or point back to it.",
    );
    expect(h.published[0]!.prompt).toContain(
      'when it cannot move, say what blocks it or what you need from the user.',
    );
    expect(h.published[0]!.row.message).toBe(STAGE_REMINDER_ROW);
    expect(h.published[0]!.prompt).toContain(
      'one short line, which you do not mark as the answer',
    );
    expect(h.published[0]!.prompt).toContain(
      'an answer they have not had yet, mark it: record_outcome({answer: "final"})',
    );
    expect(wakeKindOf('system', h.published[0]!.row)).toBe('reminder');
    expect(h.notified).toEqual([]);

    await h.service.nudgeIfStalled('run-1');
    expect(h.notes.map((n) => n.action)).toEqual(['nudge', 'stalled']);
    expect(h.published).toHaveLength(1);
    expect(h.notified).toEqual([
      {
        runId: 'run-1',
        status: null,
        notify:
          'Stage Build is still open: the lead was reminded and stopped without moving it or saying what blocks it. Move the stage yourself, or write to the lead.',
      },
    ]);
    expect(h.spokeAsked).toEqual([{ memberId: 'lead', seq: 10 }]);

    await h.service.nudgeIfStalled('run-1');
    expect(h.notes).toHaveLength(2);
    expect(h.notified).toHaveLength(1);
  });

  it('nudges afresh, never red, once a restart cut the run off after the nudge and the stall', async () => {
    const h = setUp({
      canWake: true,
      notes: [
        { action: 'nudge', stageId: 'build', rev: 3 },
        { action: 'stalled', stageId: 'build', rev: 3 },
      ],
      interruptedAt: 25,
    });
    await h.service.nudgeIfStalled('run-1');
    expect(h.notes.map((n) => n.action)).toEqual(['nudge', 'stalled', 'nudge']);
    expect(h.published).toHaveLength(1);
    expect(h.notified).toEqual([]);
  });

  it('writes nothing red when the lead answered the nudge — it said what blocks the stage, so the run waits on the user', async () => {
    const h = setUp({
      canWake: true,
      leadSpoke: true,
      notes: [{ action: 'nudge', stageId: 'build', rev: 3 }],
    });
    await h.service.nudgeIfStalled('run-1');
    expect(h.spokeAsked).toEqual([{ memberId: 'lead', seq: 10 }]);
    expect(h.notes.map((n) => n.action)).toEqual(['nudge']);
    expect(h.notified).toEqual([]);
    expect(h.published).toEqual([]);
  });

  it('drops a held nudge once a move changed the revision, so the lead never reads it beside the move that answered it', async () => {
    const h = setUp({ canWake: true });
    await h.service.nudgeIfStalled('run-1');
    const [nudge] = h.published;
    expect(nudge!.withdrawn?.()).toBe(false);
    h.setCachedRev(4);
    expect(nudge!.withdrawn?.()).toBe(true);
    await h.service.userMove('run-1', REQUEST, 'desktop', 3);
    expect(h.published[1]!.withdrawn).toBeUndefined();
  });

  it('drops a held nudge once the run was archived, even if it comes back at the same revision', async () => {
    const h = setUp({ canWake: true });
    await h.service.nudgeIfStalled('run-1');
    const [nudge] = h.published;
    expect(nudge!.withdrawn?.()).toBe(false);
    h.bumpGeneration();
    expect(nudge!.withdrawn?.()).toBe(true);
  });

  it('wakes nobody when the nudge row was refused — the run was archived or deleted meanwhile', async () => {
    const h = setUp({ canWake: true, noteRefused: true });
    await h.service.nudgeIfStalled('run-1');
    expect(h.published).toEqual([]);
    expect(h.continued).toEqual([]);
  });

  it('writes no stalled row and notifies nobody when the stalled row was refused — the run was archived or deleted meanwhile', async () => {
    const h = setUp({
      canWake: true,
      noteRefused: true,
      notes: [{ action: 'nudge', stageId: 'build', rev: 3 }],
    });
    await h.service.nudgeIfStalled('run-1');
    expect(h.notified).toEqual([]);
  });

  it('writes no nudge row for a team whose trigger starts no agent, and tells the user the stage is stuck at once', async () => {
    const h = setUp({ canWake: true, noLead: true });
    await h.service.nudgeIfStalled('run-1');
    expect(h.notes).toEqual([{ action: 'stalled', stageId: 'build', rev: 3 }]);
    expect(h.published).toEqual([]);
    expect(h.continued).toEqual([]);
    expect(h.notified).toEqual([
      {
        runId: 'run-1',
        status: null,
        notify:
          'Stage Build is still open and no agent is working on it. Move the stage yourself, or write to the team.',
      },
    ]);
    await h.service.nudgeIfStalled('run-1');
    expect(h.notes).toHaveLength(1);
    expect(h.notified).toHaveLength(1);
  });

  it('nudges again once a move has changed the revision', async () => {
    const h = setUp({
      canWake: true,
      notes: [
        { action: 'nudge', stageId: 'build', rev: 2 },
        { action: 'stalled', stageId: 'build', rev: 2 },
      ],
    });
    await h.service.nudgeIfStalled('run-1');
    expect(h.notes.at(-1)).toEqual({
      action: 'nudge',
      stageId: 'build',
      rev: 3,
    });
    expect(h.published).toHaveLength(1);
  });

  it('says nothing for a finished walk, a team without stages, or a run that waits (archived, usage-limit reset)', async () => {
    const finished = setUp({
      canWake: true,
      progress: { ...PROGRESS, current: null },
    });
    const none = setUp({ canWake: true, progress: null });
    const waiting = setUp({ canWake: true, waiting: true });
    for (const h of [finished, none, waiting]) {
      await h.service.nudgeIfStalled('run-1');
      expect(h.notes).toEqual([]);
      expect(h.published).toEqual([]);
      expect(h.notified).toEqual([]);
    }
  });
});

describe('StageWakeService.onModuleInit', () => {
  it('checks a run for an open stage each time the executor says it settled completed', async () => {
    const h = setUp({ canWake: true });
    h.service.onModuleInit();
    expect(h.settled).toHaveLength(1);
    h.settled[0]!('run-1');
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(h.notes).toEqual([{ action: 'nudge', stageId: 'build', rev: 3 }]);
  });
});

describe('StageWakeService without relay hand-offs', () => {
  const MOVED_BY_AGENT: StageMoved = {
    ok: true,
    team: TEAM,
    stages: TEAM.stages!,
    progress: PROGRESS,
    resets: [],
    lead: 'lead',
    payload: {
      action: 'complete',
      stageId: 'build',
      stageTitle: 'Build',
      text: 'built it',
      rev: 3,
      by: { kind: 'agent', nodeId: 'helper' },
    },
    actor: { kind: 'agent', nodeId: 'helper' },
  };

  it('does not follow an agent move: no hand-off row, nobody woken', async () => {
    const h = setUp({ canWake: true });
    h.service.onModuleInit();
    expect(h.moved).toEqual([]);
    expect(h.notes).toEqual([]);
    expect(h.published).toEqual([]);
    expect(h.continued).toEqual([]);
    expect(MOVED_BY_AGENT.actor.kind).toBe('agent');
  });

  it("wakes the trigger member with the user's move, writing no hand-off row", async () => {
    const h = setUp({
      canWake: true,
      result: { ...REOPENED, lead: 'helper' },
    });
    await h.service.userMove('run-1', REQUEST, 'desktop', 2);
    expect(h.published.map((wake) => wake.owner.memberId)).toEqual(['helper']);
    expect(h.published[0]!.prompt).toContain(
      'The user reopened the stage Build',
    );
    expect(h.notes).toEqual([]);
  });
});
