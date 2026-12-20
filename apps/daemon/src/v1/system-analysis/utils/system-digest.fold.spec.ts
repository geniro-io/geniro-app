import { describe, expect, it } from 'vitest';

import {
  type AgentFlagRunKind,
  type AgentFlagWire,
  DigestToolUsageSchema,
} from '../../agents/chat.types';
import {
  SYSTEM_DIGEST_GONE_FLAGS,
  SYSTEM_DIGEST_SYSTEM_THREADS,
  SYSTEM_DIGEST_TOOL_ERRORS,
  SYSTEM_DIGEST_TOOL_ERRORS_PER_THREAD,
  SYSTEM_DIGEST_TOOLS_PER_THREAD,
  SystemDigestSchema,
  type SystemPeriod,
} from '../system-analysis.types';
import {
  type DigestCandidate,
  type DigestFailedCall,
  digestScore,
  digestToolUsage,
  foldSystemDigest,
  withSystemSlots,
} from './system-digest.fold';

const PERIOD: SystemPeriod = {
  from: '2026-11-01T00:00:00.000Z',
  to: '2026-11-08T00:00:00.000Z',
  days: 7,
};
const AT = new Date('2026-11-05T10:00:00.000Z');

function candidate(
  runId: string,
  over: Partial<DigestCandidate> = {},
): DigestCandidate {
  return {
    runId,
    title: runId,
    kind: 'chat',
    teamSlug: null,
    projectId: null,
    archived: false,
    lastActivityAt: AT,
    snapshotSeq: 9,
    failedTools: [],
    outcome: null,
    unmetGoals: 0,
    refusedApprovals: 0,
    corrections: 0,
    analysisRefusals: 0,
    ...over,
  };
}

function failed(
  tool: string,
  mcpServer: string | null,
  seq = 1,
  error: string | null = null,
): DigestFailedCall {
  return { seq, tool, mcpServer, error };
}

const NO_SIGNALS = {
  workFlags: 0,
  disagreementFlags: 0,
  outcome: null,
  unmetGoals: 0,
  refusedApprovals: 0,
  corrections: 0,
  analysisRefusals: 0,
  failedToolCalls: 0,
  failedToolCallsByKind: { geniro: 0, otherMcp: 0, shell: 0 },
};

function flag(
  runId: string,
  cost: AgentFlagWire['cost'],
  handle = `F-${runId}-${cost}`,
): AgentFlagWire {
  return {
    handle,
    runId,
    seq: 1,
    occurredAt: AT.toISOString(),
    memberId: null,
    callId: null,
    agentKind: null,
    model: null,
    teamSlug: null,
    projectId: null,
    runKind: 'chat',
    runTitle: null,
    cost,
    category: 'other',
    minutesLost: null,
    summary: 'a problem',
    detail: null,
    automatic: false,
  };
}

const USER_THREADS = 30;

function fold(over: Partial<Parameters<typeof foldSystemDigest>[0]> = {}) {
  return foldSystemDigest({
    period: PERIOD,
    candidates: [],
    flags: [],
    goneRunIds: new Set(),
    maxThreads: USER_THREADS,
    ...over,
  });
}

describe('digestScore', () => {
  it('weighs each counted signal, with failed MCP tool calls capped', () => {
    expect(
      digestScore({
        workFlags: 1,
        disagreementFlags: 1,
        outcome: 'partial',
        unmetGoals: 2,
        refusedApprovals: 1,
        corrections: 1,
        analysisRefusals: 1,
        failedToolCalls: 40,
        failedToolCallsByKind: { geniro: 30, otherMcp: 10, shell: 0 },
      }),
    ).toBe(35);
  });

  it('scores a thread with no signal at zero', () => {
    expect(digestScore(NO_SIGNALS)).toBe(0);
  });

  it('weighs failed geniro and other MCP calls, and never shell or file tool failures', () => {
    expect(
      digestScore({
        ...NO_SIGNALS,
        failedToolCalls: 9,
        failedToolCallsByKind: { geniro: 2, otherMcp: 1, shell: 6 },
      }),
    ).toBe(3);
    expect(
      digestScore({
        ...NO_SIGNALS,
        failedToolCalls: 40,
        failedToolCallsByKind: { geniro: 0, otherMcp: 0, shell: 40 },
      }),
    ).toBe(0);
  });
});

describe('withSystemSlots', () => {
  it('keeps the ranked items in order, each group under its own cap', () => {
    const ranked: { id: string; kind: AgentFlagRunKind }[] = [
      { id: 'u1', kind: 'chat' },
      { id: 's1', kind: 'lessons' },
      { id: 's2', kind: 'lessons' },
      { id: 's3', kind: 'lessons' },
      { id: 'u2', kind: 'chat' },
      { id: 'u3', kind: 'chat' },
    ];

    const kept = withSystemSlots(ranked, (item) => item.kind, {
      user: 2,
      system: 1,
    });

    expect(kept.map((item) => item.id)).toEqual(['u1', 's1', 'u2']);
  });
});

describe('foldSystemDigest', () => {
  it('leaves out a thread with no signal, and counts only threads that have one', () => {
    const digest = fold({
      candidates: [candidate('quiet'), candidate('busy')],
      flags: [flag('busy', 'work')],
    });

    expect(digest.threads.map((thread) => thread.runId)).toEqual(['busy']);
    expect(digest.totals.threadsWithSignals).toBe(1);
  });

  it('ranks the most troubled thread first', () => {
    const digest = fold({
      candidates: [
        candidate('refused', { analysisRefusals: 1 }),
        candidate('failed', { outcome: 'failed' }),
        candidate('flagged'),
      ],
      flags: [flag('flagged', 'work')],
    });

    expect(digest.threads.map((thread) => thread.runId)).toEqual([
      'flagged',
      'failed',
      'refused',
    ]);
  });

  it('orders ties by newest activity, then by run id', () => {
    const older = new Date('2026-11-04T10:00:00.000Z');
    const digest = fold({
      candidates: [
        candidate('a', { lastActivityAt: older }),
        candidate('c'),
        candidate('b'),
      ],
      flags: [flag('a', 'work'), flag('b', 'work'), flag('c', 'work')],
    });

    expect(digest.threads.map((thread) => thread.runId)).toEqual([
      'b',
      'c',
      'a',
    ]);
  });

  it('caps the threads it lists at maxThreads, the most troubled ones, counting every thread with a signal', () => {
    const candidates = Array.from({ length: USER_THREADS + 1 }, (_, index) =>
      candidate(`r${String(index).padStart(2, '0')}`, {
        analysisRefusals: index + 1,
      }),
    );

    const digest = fold({ candidates });

    expect(digest.threads).toHaveLength(USER_THREADS);
    expect(digest.threads[0]?.runId).toBe('r30');
    expect(digest.threads.map((thread) => thread.runId)).not.toContain('r00');
    expect(digest.totals.threadsWithSignals).toBe(USER_THREADS + 1);
  });

  it("pins as many of the user's threads as maxThreads asks for, and counts every thread of the period", () => {
    const candidates = Array.from({ length: 5 }, (_, index) =>
      candidate(`r${index}`, { analysisRefusals: index + 1 }),
    );

    const digest = fold({ candidates, maxThreads: 3 });

    expect(digest.threads.map((thread) => thread.runId)).toEqual([
      'r4',
      'r3',
      'r2',
    ]);
    expect(digest.totals.threadsInPeriod).toBe(5);
    expect(digest.totals.threadsWithSignals).toBe(5);
  });

  it("pins up to SYSTEM_DIGEST_SYSTEM_THREADS of geniro's own threads, the most troubled first", () => {
    expect(SYSTEM_DIGEST_SYSTEM_THREADS).toBe(10);
    const lessons = Array.from(
      { length: SYSTEM_DIGEST_SYSTEM_THREADS + 2 },
      (_, index) =>
        candidate(`lesson${String(index).padStart(2, '0')}`, {
          kind: 'lessons',
          analysisRefusals: index + 1,
        }),
    );

    const digest = fold({ candidates: lessons });

    expect(digest.threads.map((thread) => thread.runId)).toEqual(
      lessons
        .slice(-SYSTEM_DIGEST_SYSTEM_THREADS)
        .map((item) => item.runId)
        .reverse(),
    );
  });

  it("pins geniro's own threads beside the user threads, even when every user thread outranks them", () => {
    const users = Array.from({ length: USER_THREADS }, (_, index) =>
      candidate(`user${String(index).padStart(2, '0')}`, {
        analysisRefusals: index + 20,
      }),
    );

    const digest = fold({
      candidates: [
        candidate('reflection', { kind: 'lessons', analysisRefusals: 1 }),
        ...users,
      ],
    });

    expect(digest.threads).toHaveLength(USER_THREADS + 1);
    expect(digest.threads.map((thread) => thread.runId)).toContain(
      'reflection',
    );
  });

  it("pins an earlier system analysis among geniro's own threads, with its kind", () => {
    const users = Array.from({ length: USER_THREADS }, (_, index) =>
      candidate(`user${String(index).padStart(2, '0')}`, {
        analysisRefusals: index + 20,
      }),
    );

    const digest = fold({
      candidates: [
        ...users,
        candidate('past-system', {
          kind: 'system_analysis',
          analysisRefusals: 1,
        }),
      ],
    });

    expect(
      digest.threads.find((thread) => thread.runId === 'past-system')?.kind,
    ).toBe('system_analysis');
    expect(digest.threads).toHaveLength(USER_THREADS + 1);
    expect(digest.totals.systemThreads).toBe(1);
  });

  it('keeps each group under its own cap: a system thread never takes a user slot, nor a user thread a system one', () => {
    const users = Array.from({ length: USER_THREADS + 1 }, (_, index) =>
      candidate(`user${String(index).padStart(2, '0')}`, {
        analysisRefusals: index + 1,
      }),
    );
    const lessons = Array.from(
      { length: SYSTEM_DIGEST_SYSTEM_THREADS + 5 },
      (_, index) =>
        candidate(`lesson${String(index).padStart(2, '0')}`, {
          kind: 'lessons',
          analysisRefusals: index + 1,
        }),
    );

    const digest = fold({ candidates: [...users, ...lessons] });

    const pinned = digest.threads.map((thread) => thread.runId);
    expect(pinned.filter((runId) => runId.startsWith('user'))).toHaveLength(
      USER_THREADS,
    );
    expect(pinned.filter((runId) => runId.startsWith('lesson'))).toHaveLength(
      SYSTEM_DIGEST_SYSTEM_THREADS,
    );
    expect(pinned).not.toContain('user00');
    expect(pinned).not.toContain('lesson00');
    expect(digest.totals.threadsWithSignals).toBe(
      users.length + lessons.length,
    );
  });

  it('marks a flag of a system thread beyond the cap as not readable', () => {
    const lessons = Array.from(
      { length: SYSTEM_DIGEST_SYSTEM_THREADS + 1 },
      (_, index) =>
        candidate(`lesson${index}`, {
          kind: 'lessons',
          analysisRefusals: index === 0 ? 0 : index + 2,
        }),
    );

    const digest = fold({
      candidates: lessons,
      flags: [
        flag('lesson10', 'work', 'F-top'),
        flag('lesson0', 'work', 'F-low'),
      ],
    });

    expect(digest.threads.map((thread) => thread.runId)).not.toContain(
      'lesson0',
    );
    expect(digest.flags.map((item) => [item.handle, item.readable])).toEqual([
      ['F-top', true],
      ['F-low', false],
    ]);
    expect(digest.totals.flags).toBe(2);
  });

  it('lists a flag of a run it does not read, marked as not readable', () => {
    const digest = fold({
      candidates: [candidate('busy'), candidate('quiet')],
      flags: [
        flag('busy', 'work', 'F-busy'),
        flag('not-a-candidate', 'work', 'F-elsewhere'),
      ],
    });

    expect(digest.flags.map((item) => [item.handle, item.readable])).toEqual([
      ['F-busy', true],
      ['F-elsewhere', false],
    ]);
    expect(digest.totals.flags).toBe(2);
    expect(digest.excludedFlags).toBeUndefined();
  });

  it('carries the source a flag claims for its instructions, for a live thread and a deleted one, and nothing for a flag recorded before it', () => {
    const team = {
      ...flag('busy', 'disagreement', 'F-team'),
      category: 'user_instructions' as const,
      sourceClaim: { source: 'team' as const, ref: 'dev-team' },
    };
    const gone = {
      ...flag('deleted', 'disagreement', 'F-gone'),
      category: 'user_instructions' as const,
      sourceClaim: { source: 'project' as const, ref: 'Geniro' },
    };
    const digest = fold({
      candidates: [candidate('busy')],
      flags: [team, flag('busy', 'work', 'F-old'), gone],
      goneRunIds: new Set(['deleted']),
    });

    expect(digest.flags.map((item) => [item.handle, item.sourceClaim])).toEqual(
      [
        ['F-team', { source: 'team', ref: 'dev-team' }],
        ['F-old', undefined],
      ],
    );
    expect(digest.goneFlags?.map((item) => item.sourceClaim)).toEqual([
      { source: 'project', ref: 'Geniro' },
    ]);
  });

  it('lists a flag of a deleted run under goneFlags, and never among the flags', () => {
    const digest = fold({
      candidates: [candidate('busy')],
      flags: [flag('busy', 'work', 'F-busy'), flag('gone', 'work', 'F-gone')],
      goneRunIds: new Set(['gone']),
    });

    expect(digest.goneFlags.map((item) => item.handle)).toEqual(['F-gone']);
    expect(digest.flags.map((item) => item.handle)).toEqual(['F-busy']);
  });

  it('keeps the newest gone flags, at most the limit', () => {
    const flags = Array.from({ length: SYSTEM_DIGEST_GONE_FLAGS + 1 }, (_, i) =>
      flag('gone', 'work', `F-g${i}`),
    );

    const digest = fold({ flags, goneRunIds: new Set(['gone']) });

    expect(digest.goneFlags).toHaveLength(SYSTEM_DIGEST_GONE_FLAGS);
    expect(digest.goneFlags[0]?.handle).toBe('F-g1');
    expect(digest.goneFlags.at(-1)?.handle).toBe(
      `F-g${SYSTEM_DIGEST_GONE_FLAGS}`,
    );
    expect(digest.excludedFlags).toBe(1);
    expect(digest.excludedFlagsReason).toContain('deleted threads');
  });

  it('groups failed tool calls by tool and server, most frequent first, at most the per-thread limit', () => {
    const calls = [
      ...Array.from({ length: 3 }, () => failed('read', null)),
      ...Array.from({ length: 2 }, () => failed('bash', 'git')),
      ...['t4', 't3', 't2', 't1', 't0', 't5'].map((tool) => failed(tool, null)),
    ];

    const digest = fold({
      candidates: [candidate('busy', { failedTools: calls })],
    });
    const [thread] = digest.threads;

    expect(thread?.failedTools).toHaveLength(SYSTEM_DIGEST_TOOLS_PER_THREAD);
    expect(thread?.failedTools.slice(0, 3)).toEqual([
      { tool: 'read', mcpServer: null, failures: 3 },
      { tool: 'bash', mcpServer: 'git', failures: 2 },
      { tool: 't0', mcpServer: null, failures: 1 },
    ]);
    expect(thread?.signals.failedToolCalls).toBe(calls.length);
    expect(thread?.signals.failedToolCallsByKind).toEqual({
      geniro: 0,
      otherMcp: 2,
      shell: 9,
    });
  });

  it('counts the lessons threads among the system threads', () => {
    const digest = fold({
      candidates: [
        candidate('reflection', { kind: 'lessons', analysisRefusals: 1 }),
        candidate('chat'),
      ],
      flags: [flag('chat', 'work')],
    });

    expect(digest.totals.systemThreads).toBe(1);
  });

  it('counts the failed tool calls of every thread, ranked or not, split by where the tool came from', () => {
    const digest = fold({
      candidates: [
        candidate('a', {
          failedTools: [failed('x', null, 1), failed('x', null, 2)],
        }),
        candidate('b', {
          failedTools: [
            failed('y', 'geniro', 1, 'INVALID_ARGS: no'),
            failed('z', 'git', 2),
          ],
        }),
      ],
    });

    expect(digest.threads.map((thread) => thread.runId)).toEqual(['b']);
    expect(digest.totals.failedToolCalls).toBe(4);
    expect(digest.totals.failedToolCallsByKind).toEqual({
      geniro: 1,
      otherMcp: 1,
      shell: 2,
    });
  });

  it('leaves out a thread whose only signal is shell and file tool failures', () => {
    const digest = fold({
      candidates: [
        candidate('shell-only', {
          failedTools: Array.from({ length: 30 }, (_, seq) =>
            failed('Bash', null, seq),
          ),
        }),
      ],
    });

    expect(digest.threads).toEqual([]);
    expect(digest.totals.threadsWithSignals).toBe(0);
    expect(digest.totals.failedToolCallsByKind?.shell).toBe(30);
  });

  it("signs each thread's geniro tool failures with digits and ids masked, most frequent first, at most the per-thread limit", () => {
    const calls = [
      failed(
        'stop_monitor',
        'geniro',
        10,
        'INVALID_ARGS: already ended: exit code 1',
      ),
      failed(
        'stop_monitor',
        'geniro',
        20,
        'INVALID_ARGS: already ended: exit code 137',
      ),
      failed(
        'stop_monitor',
        'geniro',
        30,
        'INVALID_ARGS: already ended: exit code 2',
      ),
      failed(
        'await_agent',
        'geniro',
        40,
        'NO_SUCH_CALL: 1f2e3d4c-aaaa-bbbb-cccc-0123456789ab',
      ),
      ...['t1', 't2', 't3', 't4', 't5'].map((tool, index) =>
        failed(tool, 'geniro', 50 + index, `E: ${tool}`),
      ),
      failed('Bash', null, 90, 'Exit code 2'),
    ];

    const digest = fold({
      candidates: [candidate('busy', { failedTools: calls })],
    });
    const errors = digest.threads[0]?.geniroToolErrors ?? [];

    expect(errors).toHaveLength(SYSTEM_DIGEST_TOOL_ERRORS_PER_THREAD);
    expect(errors.slice(0, 2)).toEqual([
      {
        tool: 'stop_monitor',
        signature: 'INVALID_ARGS: already ended: exit code #',
        count: 3,
        example: { runId: 'busy', seq: 10 },
      },
      {
        tool: 'await_agent',
        signature: 'NO_SUCH_CALL: <id>',
        count: 1,
        example: { runId: 'busy', seq: 40 },
      },
    ]);
    expect(errors.map((error) => error.tool)).not.toContain('Bash');
  });

  it("signs the period's geniro tool failures over every thread, counting every call past the cap", () => {
    const tools = Array.from(
      { length: SYSTEM_DIGEST_TOOL_ERRORS + 2 },
      (_, index) => `tool_${String(index).padStart(2, '0')}`,
    );
    const digest = fold({
      candidates: [
        candidate('quiet', {
          failedTools: [
            failed(
              'stop_monitor',
              'geniro',
              5,
              'INVALID_ARGS: already ended: exit code 1',
            ),
          ],
        }),
        candidate('busy', {
          failedTools: [
            failed(
              'stop_monitor',
              'geniro',
              7,
              'INVALID_ARGS: already ended: exit code 9',
            ),
            ...tools.map((tool, index) =>
              failed(tool, 'geniro', 100 + index, 'NOT_FOUND'),
            ),
          ],
        }),
      ],
      flags: [flag('busy', 'work')],
    });

    expect(digest.totals.geniroToolErrorGroups).toBe(tools.length + 1);
    expect(digest.geniroToolErrors).toHaveLength(SYSTEM_DIGEST_TOOL_ERRORS);
    expect(digest.geniroToolErrors?.[0]).toEqual({
      tool: 'stop_monitor',
      signature: 'INVALID_ARGS: already ended: exit code #',
      count: 2,
      threads: 2,
      readable: true,
      example: { runId: 'busy', seq: 7 },
      error: 'INVALID_ARGS: already ended: exit code 9',
    });
  });

  it('names an example from a thread the digest reads first, and marks one only an unread thread has', () => {
    const ranked = Array.from({ length: USER_THREADS }, (_, index) =>
      candidate(`read-${String(index).padStart(2, '0')}`, {
        analysisRefusals: 1,
        failedTools: [failed('goals', 'geniro', 1, 'INVALID_ARGS: no goal 4')],
      }),
    );
    const unread = candidate('unread', {
      lastActivityAt: new Date('2026-11-02T10:00:00.000Z'),
      failedTools: [
        failed('goals', 'geniro', 9, 'INVALID_ARGS: no goal 7'),
        failed('browser_click', 'geniro', 10, 'NO_SUCH_TAB: tab 3'),
      ],
    });

    const digest = fold({ candidates: [unread, ...ranked] });
    const byTool = new Map(
      (digest.geniroToolErrors ?? []).map((error) => [error.tool, error]),
    );

    expect(digest.threads.map((thread) => thread.runId)).not.toContain(
      'unread',
    );
    expect(byTool.get('goals')).toMatchObject({
      count: USER_THREADS + 1,
      readable: true,
    });
    expect(byTool.get('goals')?.example.runId).not.toBe('unread');
    expect(byTool.get('browser_click')).toMatchObject({
      count: 1,
      readable: false,
      example: { runId: 'unread', seq: 10 },
    });
  });

  it('signs a geniro tool failure whose error text could not be read apart from the others', () => {
    const digest = fold({
      candidates: [
        candidate('busy', {
          failedTools: [failed('goals', 'geniro', 3, null)],
        }),
      ],
    });

    expect(digest.geniroToolErrors?.[0]).toMatchObject({
      tool: 'goals',
      signature: '(no error text)',
      count: 1,
    });
  });

  it('carries each read thread its identity, snapshot and score', () => {
    const digest = fold({
      candidates: [candidate('busy', { teamSlug: 'team', archived: true })],
      flags: [flag('busy', 'work')],
    });

    expect(digest.threads[0]).toMatchObject({
      runId: 'busy',
      teamSlug: 'team',
      archived: true,
      snapshotSeq: 9,
      lastActivityAt: AT.toISOString(),
      score: 5,
    });
    expect(digest.period).toEqual(PERIOD);
  });
});

const POINTER_REFUSAL =
  'a pointer needs `subject`: what it is about, like "pr:971" or "file:docs/api.md"';

/** A call a script made, as its own result row records it. */
function innerFailure(
  tool: string,
  seq: number,
  error: string,
  executeId: string,
  index = 1,
): DigestFailedCall {
  return {
    ...failed(tool, 'geniro', seq, error),
    callId: `${executeId}#${index}`,
    parentCallId: executeId,
  };
}

/** The `execute` call that ended in an error, with the envelope its result row holds. */
function executeFailure(
  seq: number,
  executeId: string,
  kind: string,
  message: string,
): DigestFailedCall {
  return {
    ...failed(
      'execute',
      'geniro',
      seq,
      JSON.stringify({
        logs: [],
        calls: 1,
        error: { kind, message },
        started: {
          note: 'These calls started before the script failed.',
          calls: [],
        },
      }),
    ),
    callId: executeId,
    parentCallId: null,
    scriptFailure: { kind, message },
  };
}

describe('foldSystemDigest incidents', () => {
  it('counts a refusal a script passed on once as an incident, though its two rows are both failed calls', () => {
    const digest = fold({
      candidates: [
        candidate('c0cdd2ef', {
          failedTools: [
            innerFailure('pointer', 9537, POINTER_REFUSAL, 'toolu_a'),
            executeFailure(9538, 'toolu_a', 'tool', POINTER_REFUSAL),
          ],
        }),
      ],
    });

    expect(digest.totals.failedToolCalls).toBe(2);
    expect(digest.totals.failedToolCallsByKind?.geniro).toBe(2);
    expect(digest.threads[0]?.signals.failedToolCalls).toBe(2);
    expect(digest.geniroIncidents).toEqual({
      rawFailedCalls: 2,
      incidents: 1,
      groups: 1,
      rows: [
        {
          rootTool: 'pointer',
          errorCode: null,
          signature: 'a pointer needs <q>: what it is about, like <q> or <q>',
          incidents: 1,
          calls: 2,
          threads: 1,
          readable: true,
          example: { runId: 'c0cdd2ef', seq: 9537 },
          wrapperSeq: 9538,
          error: POINTER_REFUSAL,
        },
      ],
    });
  });

  it("signs an execute failure by what the script's error says, so one cause is one group and every call is still counted", () => {
    const digest = fold({
      candidates: [
        candidate('busy', {
          failedTools: [
            executeFailure(
              10,
              'toolu_a',
              'runtime',
              'TypeError: x is undefined',
            ),
            executeFailure(
              20,
              'toolu_b',
              'runtime',
              'TypeError: y is undefined',
            ),
            executeFailure(
              30,
              'toolu_c',
              'calls',
              'the script made more than 200 calls',
            ),
            executeFailure(
              40,
              'toolu_d',
              'calls',
              'the script made more than 150 calls',
            ),
          ],
        }),
      ],
    });
    const errors = digest.geniroToolErrors ?? [];

    expect(digest.totals.failedToolCalls).toBe(4);
    expect(errors.map((error) => [error.signature, error.count])).toEqual([
      ['the script made more than # calls', 2],
      ['TypeError: x is undefined', 1],
      ['TypeError: y is undefined', 1],
    ]);
    expect(errors[0]?.error).toBe('the script made more than 200 calls');
    expect(digest.threads[0]?.geniroToolErrors?.[0]?.signature).toBe(
      'the script made more than # calls',
    );
  });

  it("does not merge two independent child refusals with the script's own runtime error", () => {
    const digest = fold({
      candidates: [
        candidate('busy', {
          failedTools: [
            innerFailure('pointer', 1, POINTER_REFUSAL, 'toolu_a', 1),
            innerFailure(
              'await_agent',
              2,
              'NO_SUCH_CALL: call 7',
              'toolu_a',
              2,
            ),
            executeFailure(
              3,
              'toolu_a',
              'runtime',
              'TypeError: x is undefined',
            ),
          ],
        }),
      ],
    });

    expect(digest.geniroIncidents).toMatchObject({
      rawFailedCalls: 3,
      incidents: 3,
      groups: 3,
    });
    expect(
      digest.geniroIncidents?.rows.map((row) => [
        row.rootTool,
        row.errorCode,
        row.calls,
        row.wrapperSeq,
      ]),
    ).toEqual([
      ['await_agent', 'NO_SUCH_CALL', 1, null],
      ['execute', 'runtime', 1, null],
      ['pointer', null, 1, null],
    ]);
  });

  it('names an incident example from a thread the digest reads, and marks one only an unread thread has', () => {
    const ranked = Array.from({ length: USER_THREADS }, (_, index) =>
      candidate(`read-${String(index).padStart(2, '0')}`, {
        analysisRefusals: 1,
        failedTools: [failed('goals', 'geniro', 1, 'INVALID_ARGS: no goal 4')],
      }),
    );
    const unread = candidate('unread', {
      lastActivityAt: new Date('2026-11-02T10:00:00.000Z'),
      failedTools: [
        innerFailure('browser_click', 9, 'NO_SUCH_TAB: tab 3', 'toolu_u'),
        executeFailure(10, 'toolu_u', 'tool', 'NO_SUCH_TAB: tab 3'),
      ],
    });

    const digest = fold({ candidates: [unread, ...ranked] });
    const rows = digest.geniroIncidents?.rows ?? [];

    expect(rows.find((row) => row.rootTool === 'goals')).toMatchObject({
      incidents: USER_THREADS,
      calls: USER_THREADS,
      threads: USER_THREADS,
      readable: true,
    });
    expect(rows.find((row) => row.rootTool === 'browser_click')).toMatchObject({
      incidents: 1,
      calls: 2,
      readable: false,
      example: { runId: 'unread', seq: 9 },
      wrapperSeq: 10,
    });
  });

  it('lists the first SYSTEM_DIGEST_TOOL_ERRORS incident groups and counts every one', () => {
    const tools = Array.from(
      { length: SYSTEM_DIGEST_TOOL_ERRORS + 2 },
      (_, index) => `tool_${String(index).padStart(2, '0')}`,
    );
    const digest = fold({
      candidates: [
        candidate('busy', {
          failedTools: tools.map((tool, index) =>
            failed(tool, 'geniro', 100 + index, 'NOT_FOUND'),
          ),
        }),
      ],
    });

    expect(digest.geniroIncidents?.groups).toBe(tools.length);
    expect(digest.geniroIncidents?.incidents).toBe(tools.length);
    expect(digest.geniroIncidents?.rows).toHaveLength(
      SYSTEM_DIGEST_TOOL_ERRORS,
    );
  });

  it('reports no incident when no geniro call failed', () => {
    const digest = fold({
      candidates: [candidate('busy', { failedTools: [failed('Bash', null)] })],
      flags: [flag('busy', 'work')],
    });

    expect(digest.geniroIncidents).toEqual({
      rawFailedCalls: 0,
      incidents: 0,
      groups: 0,
      rows: [],
    });
  });

  it('keeps the incidents through the schema a frozen digest is read with, and reads a digest frozen without them', () => {
    const digest = fold({
      candidates: [
        candidate('busy', {
          failedTools: [
            innerFailure('pointer', 1, POINTER_REFUSAL, 'toolu_a'),
            executeFailure(2, 'toolu_a', 'tool', POINTER_REFUSAL),
          ],
        }),
      ],
    });
    const frozenBefore = { ...digest, geniroIncidents: undefined };

    expect(digest.geniroIncidents?.incidents).toBe(1);
    expect(SystemDigestSchema.parse(digest).geniroIncidents).toEqual(
      digest.geniroIncidents,
    );
    expect(SystemDigestSchema.parse(frozenBefore).geniroIncidents).toBe(
      undefined,
    );
  });
});

describe('digestToolUsage', () => {
  const row = (subject: string, calls: number) => ({
    subjectKind: 'tool' as const,
    subject,
    source: '',
    calls,
    subagentCalls: 0,
    scriptCalls: 0,
    cliScriptCalls: 0,
    agents: [],
    errors: 0,
    refused: 0,
    avgDurationMs: null,
    avgResultChars: null,
    firstAt: null,
    lastAt: null,
    firstKnownAt: null,
    offeredSessions: null,
    removalEligible: false,
  });

  it('freezes every called subject, the most called first, and every never-called one', () => {
    const rows = Array.from({ length: 152 }, (_, i) => row(`t${i}`, 1_000 - i));
    const usage = digestToolUsage(
      {
        countingSince: '2026-10-01T00:00:00.000Z',
        liveSince: '2026-11-20T00:00:00.000Z',
        originsSince: null,
        rows,
        neverCalled: [
          { ...row('note_thread', 0), source: 'geniro', removalEligible: true },
        ],
      },
      '2026-11-27T10:00:00.000Z',
    );

    expect(usage.rows).toHaveLength(152);
    expect(usage.leftOut).toBe(0);
    expect(usage.subjects).toBe(152);
    expect(usage.rows[0]).toMatchObject({ name: 't0', calls: 1_000 });
    expect(usage.neverCalled).toEqual([
      expect.objectContaining({
        name: 'note_thread',
        removable: true,
        source: 'geniro',
      }),
    ]);
  });

  it('freezes who made the calls: sub-agents, Geniro scripts and the CLI code mode, and since when scripts are told apart', () => {
    const usage = digestToolUsage(
      {
        countingSince: '2026-10-01T00:00:00.000Z',
        liveSince: '2026-11-20T00:00:00.000Z',
        originsSince: '2026-11-05T00:00:00.000Z',
        rows: [
          {
            ...row('Bash', 40),
            subagentCalls: 3,
            scriptCalls: 10,
            cliScriptCalls: 20,
          },
        ],
        neverCalled: [],
      },
      '2026-11-27T10:00:00.000Z',
    );

    expect(usage.originsSince).toBe('2026-11-05T00:00:00.000Z');
    expect(usage.rows[0]).toMatchObject({
      name: 'Bash',
      calls: 40,
      subagent: 3,
      script: 10,
      cliScript: 20,
    });
  });

  it('still reads tool usage frozen before calls were split by origin', () => {
    expect(
      DigestToolUsageSchema.safeParse({
        asOf: '2026-11-27T10:00:00.000Z',
        countingSince: null,
        liveSince: null,
        subjects: 1,
        calls: 4,
        leftOut: 0,
        rows: [
          {
            kind: 'tool',
            name: 'Read',
            source: '',
            calls: 4,
            subagent: 0,
            errors: 0,
            refused: 0,
            avgMs: null,
            avgChars: null,
            firstAt: null,
            lastAt: null,
            knownSince: null,
            offered: null,
            removable: false,
          },
        ],
        neverCalled: [],
      }).success,
    ).toBe(true);
  });

  it('still reads a digest frozen before tool usage existed', () => {
    expect(
      SystemDigestSchema.safeParse({
        period: {
          from: '2026-11-01T00:00:00.000Z',
          to: '2026-11-08T00:00:00.000Z',
          days: 7,
        },
        totals: {
          threadsWithSignals: 0,
          flags: 0,
          failedToolCalls: 0,
          systemThreads: 0,
        },
        flags: [],
        goneFlags: [],
        threads: [],
      }).success,
    ).toBe(true);
  });
});
