import { describe, expect, it, vi } from 'vitest';

import type { AgentEvent, AgentTurnInput, TurnIo } from '../adapter.types';
import { CODEX_SKILL_LOOKUP_TIMEOUT_MS } from './codex.const';
import { CodexSession } from './codex-session';
import type { CodexTurnOptions } from './codex-turn.driver';
import { codexTurnPolicy } from './utils/codex-policy.utils';

const THREAD = 'thread-model-test';
const TURN = 'turn-model-test';

interface SentFrame {
  id?: string;
  method: string;
  params: unknown;
}

/** A session over a captured stdin, through its handshake. */
function openConversation(input: AgentTurnInput) {
  const written: string[] = [];
  const io: TurnIo = {
    write: (payload) => {
      written.push(payload);
      return true;
    },
    emit: () => undefined,
  };
  const optionsFor = (turnInput: AgentTurnInput): CodexTurnOptions => ({
    input: turnInput,
    developerInstructions: '',
    config: null,
    policy: codexTurnPolicy(turnInput.approvalMode),
    autoCompactTokens: null,
    mcpDisabled: turnInput.mcpDisabled ?? [],
  });
  const session = new CodexSession(
    {
      clientVersion: 'test',
      turnOptions: optionsFor,
    },
    input,
  );
  const frames = () => written.map((line) => JSON.parse(line) as SentFrame);
  const request = (method: string) =>
    frames().findLast((frame) => frame.method === method);
  session.onStdinReady(io);
  return { session, io, frames, request };
}

function conversation(requestedModel?: string, reportedModel?: string) {
  const input: AgentTurnInput = {
    prompt: 'Hello',
    cwd: '/repo',
    model: requestedModel,
  };
  const { session, io, request: sent } = openConversation(input);
  const request = (method: string) => sent(method)!;
  const events = session.onMessage({
    id: request('thread/start').id,
    result: { thread: { id: THREAD }, model: reportedModel },
  });
  events.push(
    ...session.onMessage({
      id: request('turn/start').id,
      result: { turn: { id: TURN } },
    }),
  );
  return { session, events, input, io, request };
}

function modelUsage(session: CodexSession, model?: string, threadId = THREAD) {
  const breakdown = { totalTokens: 10, inputTokens: 8, outputTokens: 2 };
  return session.onMessage({
    method: 'thread/tokenUsage/updated',
    params: {
      threadId,
      turnId: TURN,
      tokenUsage: {
        model,
        total: breakdown,
        last: breakdown,
        modelContextWindow: 200_000,
      },
    },
  });
}

function notices(events: AgentEvent[]) {
  return events.filter((event) => event.type === 'notice');
}

describe('the speed tier a turn asks for', () => {
  function started(modelParameters?: Record<string, string>) {
    const { session, request } = openConversation({
      prompt: 'Hello',
      cwd: '/repo',
      model: 'gpt-6.1-sol',
      modelParameters,
    });
    session.onMessage({
      id: request('thread/start')!.id,
      result: { thread: { id: THREAD }, model: 'gpt-6.1-sol' },
    });
    return request;
  }

  it('rides that one turn and never the thread, so nothing outlives it', () => {
    const request = started({ service_tier: 'priority' });

    expect(request('turn/start')!.params).toMatchObject({
      serviceTierForTurn: 'priority',
    });
    expect(request('turn/start')!.params).not.toHaveProperty('serviceTier');
    expect(request('thread/start')!.params).not.toHaveProperty('serviceTier');
  });

  it('turns Fast off as an explicit standard tier', () => {
    expect(
      started({ service_tier: 'default' })('turn/start')!.params,
    ).toMatchObject({ serviceTierForTurn: 'default' });
  });

  it('asks for no tier when none is chosen, leaving the thread’s own', () => {
    expect(started()('turn/start')!.params).not.toHaveProperty(
      'serviceTierForTurn',
    );
  });
});

it('says the prompt was sent with its turn, never while the thread is opening', () => {
  const onPromptSent = vi.fn();
  const { session, request } = openConversation({
    prompt: 'Hello',
    cwd: '/repo',
    onPromptSent,
  });
  expect(request('thread/start')).toBeDefined();
  expect(onPromptSent).not.toHaveBeenCalled();

  session.onMessage({
    id: request('thread/start')!.id,
    result: { thread: { id: THREAD } },
  });
  expect(request('turn/start')).toBeDefined();
  expect(onPromptSent).toHaveBeenCalledTimes(1);
});

describe('a window codex restates rather than measures', () => {
  const count = (turnId: string) => ({
    method: 'thread/tokenUsage/updated',
    params: {
      threadId: THREAD,
      turnId,
      tokenUsage: {
        total: { totalTokens: 100, inputTokens: 100, outputTokens: 0 },
        last: { totalTokens: 10, inputTokens: 10, outputTokens: 0 },
        modelContextWindow: 200_000,
      },
    },
  });
  const carriedAtEnd = (
    session: ReturnType<typeof openConversation>['session'],
    turnId: string,
  ) =>
    session
      .onMessage({
        method: 'turn/completed',
        params: {
          threadId: THREAD,
          turn: { id: turnId, status: 'completed' },
        },
      })
      .find((event) => event.type === 'turn_complete')?.usage?.contextCarried;

  it('calls a window carried until a count arrives under the finished turn’s own id', () => {
    const { session, request, io } = openConversation({
      prompt: 'Hello',
      cwd: '/repo',
    });
    session.onMessage({
      id: request('thread/start')!.id,
      result: { thread: { id: THREAD } },
    });
    session.onMessage(count('earlier-turn'));
    session.onMessage({
      id: request('turn/start')!.id,
      result: { turn: { id: TURN } },
    });
    expect(carriedAtEnd(session, TURN)).toBe(true);

    session.openTurn(io, { prompt: 'again', cwd: '/repo' });
    session.onMessage({
      id: request('turn/start')!.id,
      result: { turn: { id: 'next-turn' } },
    });
    session.onMessage(count('next-turn'));
    expect(carriedAtEnd(session, 'next-turn')).toBeUndefined();
  });
});

describe('the model codex reports for a turn', () => {
  it('posts one notice across the thread and usage reports, naming both ids', () => {
    const { session, events } = conversation('gpt-5.5', 'gpt-5.4');
    events.push(...modelUsage(session, 'gpt-5.4'));
    expect(notices(events)).toHaveLength(1);
    expect(notices(events)[0]?.message).toContain('gpt-5.5');
    expect(notices(events)[0]?.message).toContain('gpt-5.4');
  });

  it('uses a fresh usage report when the served model differs from the thread', () => {
    const { session, events } = conversation('gpt-5.5', 'gpt-5.5');
    events.push(...modelUsage(session, 'gpt-5.4'));
    events.push(...modelUsage(session, 'gpt-5.4'));
    expect(notices(events)).toHaveLength(1);
    const terminal = session.onMessage({
      method: 'turn/completed',
      params: { threadId: THREAD, turn: { id: TURN, status: 'completed' } },
    });
    expect(terminal).toContainEqual(
      expect.objectContaining({
        type: 'turn_complete',
        usage: expect.objectContaining({ contextModel: 'gpt-5.4' }),
      }),
    );
  });

  it('shares its notice allowance with explicit reroutes', () => {
    const { session, events } = conversation('gpt-5.5', 'gpt-5.5');
    const reroute = {
      method: 'model/rerouted',
      params: {
        threadId: THREAD,
        turnId: TURN,
        fromModel: 'gpt-5.5',
        toModel: 'gpt-5.4',
        reason: 'capacity',
      },
    };
    events.push(...session.onMessage(reroute));
    events.push(...modelUsage(session, 'gpt-5.4'));
    events.push(...session.onMessage(reroute));
    expect(notices(events)).toHaveLength(1);
    expect(notices(events)[0]?.message).toContain('capacity');
  });

  it('does not repeat a mismatch when a reroute follows the usage report', () => {
    const { session, events } = conversation('gpt-5.5', 'gpt-5.5');
    events.push(...modelUsage(session, 'gpt-5.4'));
    events.push(
      ...session.onMessage({
        method: 'model/rerouted',
        params: { threadId: THREAD, fromModel: 'gpt-5.5', toModel: 'gpt-5.4' },
      }),
    );
    expect(notices(events)).toHaveLength(1);
  });

  it.each(['default', 'codex-mini-latest', undefined])(
    'does not guess how alias %s resolves',
    (requested) => {
      const { session, events } = conversation(requested, 'gpt-5.5');
      events.push(...modelUsage(session, 'gpt-5.5'));
      expect(notices(events)).toEqual([]);
    },
  );

  it('says nothing when this turn reports no model', () => {
    const { session, events } = conversation('gpt-5.5');
    events.push(...modelUsage(session));
    expect(notices(events)).toEqual([]);
  });

  it('does not compare a sub-agent report to the parent request', () => {
    const { session, events } = conversation('gpt-5.5', 'gpt-5.5');
    events.push(...modelUsage(session, 'gpt-5.4', 'other-thread'));
    expect(notices(events)).toEqual([]);
  });

  it('gives the next turn on a kept process its own notice allowance', () => {
    const { session, events, input, io, request } = conversation(
      'gpt-5.5',
      'gpt-5.5',
    );
    events.push(...modelUsage(session, 'gpt-5.4'));
    session.onMessage({
      method: 'turn/completed',
      params: { threadId: THREAD, turn: { id: TURN, status: 'completed' } },
    });
    session.openTurn(io, input);
    events.push(
      ...session.onMessage({
        id: request('turn/start').id,
        result: { turn: { id: 'next-turn', model: 'gpt-5.4' } },
      }),
    );
    expect(notices(events)).toHaveLength(2);
  });
});

describe('subagent tracking loss', () => {
  it('keeps an unknown child ending distinct from failure, then accepts a reported completion', () => {
    const { session } = conversation();
    session.subagents.set('child', 'spawn-call');
    session.openSubagent('spawn-call');
    expect(
      session.onMessage({
        method: 'turn/completed',
        params: { threadId: 'child', turn: { id: 'child-turn' } },
      }),
    ).toContainEqual(
      expect.objectContaining({
        type: 'subagent_info',
        id: 'spawn-call',
        backgroundOutcome: 'untracked',
      }),
    );
    expect(
      session.onMessage({
        method: 'turn/completed',
        params: {
          threadId: 'child',
          turn: { id: 'child-turn', status: 'completed' },
        },
      }),
    ).toContainEqual(
      expect.objectContaining({
        type: 'subagent_info',
        id: 'spawn-call',
        backgroundOutcome: 'completed',
      }),
    );
  });
});

describe("the user's own codex PermissionRequest hooks", () => {
  const PERMISSION_HOOK = '/home/.codex/hooks.json:permission_request:0:0';
  const HOOKS_LISTED = {
    data: [
      {
        cwd: '/repo',
        errors: [],
        warnings: [],
        hooks: [
          {
            key: PERMISSION_HOOK,
            eventName: 'permissionRequest',
            enabled: true,
            isManaged: false,
          },
          {
            key: '/home/.codex/hooks.json:permission_request:1:0',
            eventName: 'permissionRequest',
            enabled: false,
            isManaged: false,
          },
          {
            key: '/home/.codex/hooks.json:pre_tool_use:0:0',
            eventName: 'preToolUse',
            enabled: true,
            isManaged: false,
          },
        ],
      },
    ],
  };
  const PERMISSION_HOOK_OFF = {
    'hooks.state': { [PERMISSION_HOOK]: { enabled: false } },
  };

  function conversationIn(overrides: Partial<AgentTurnInput> = {}) {
    const { session, frames, request } = openConversation({
      prompt: 'search the shared memory',
      cwd: '/repo',
      approvalMode: 'ask',
      ...overrides,
    });
    return { session, frames, sent: request };
  }

  const configOf = (frame: { params: unknown } | undefined) =>
    (frame?.params as { config?: unknown } | undefined)?.config;

  it.each(['ask', 'acceptEdits', 'plan', 'auto'] as const)(
    'are switched off on a thread opened in %s, so no approval waits on a blocking hook first',
    (approvalMode) => {
      const { session, frames, sent } = conversationIn({ approvalMode });
      expect(frames().map((frame) => frame.method)).toEqual([
        'initialize',
        'initialized',
        'hooks/list',
      ]);
      const list = sent('hooks/list')!;
      expect(list.params).toEqual({ cwds: ['/repo'] });
      session.onMessage({ id: list.id, result: HOOKS_LISTED });
      expect(configOf(sent('thread/start'))).toEqual(PERMISSION_HOOK_OFF);
    },
  );

  it('are switched off on a reopened thread too', () => {
    const { session, sent } = conversationIn({ resumeSessionId: 'thread-1' });
    expect(sent('thread/resume')).toBeUndefined();
    session.onMessage({ id: sent('hooks/list')!.id, result: HOOKS_LISTED });
    expect(configOf(sent('thread/resume'))).toEqual(PERMISSION_HOOK_OFF);
  });

  it('are listed after the MCP servers are read, and both overrides ride the thread', () => {
    const { session, frames, sent } = conversationIn({
      mcpDisabled: ['linear'],
    });
    session.onMessage({
      id: sent('config/read')!.id,
      result: {
        config: {
          mcp_servers: { linear: { url: 'https://mcp.linear.app/mcp' } },
        },
        origins: {
          'mcp_servers.linear.url': {
            name: { type: 'user', file: '/home/.codex/config.toml' },
            version: 'v1',
          },
        },
      },
    });
    expect(sent('thread/start')).toBeUndefined();
    session.onMessage({ id: sent('hooks/list')!.id, result: HOOKS_LISTED });
    expect(frames().map((frame) => frame.method)).toEqual([
      'initialize',
      'initialized',
      'config/read',
      'hooks/list',
      'thread/start',
    ]);
    expect(configOf(sent('thread/start'))).toEqual({
      'mcp_servers.linear.enabled': false,
      ...PERMISSION_HOOK_OFF,
    });
  });

  it('stay on, said in a notice, and the thread still opens, when codex cannot list them', () => {
    const { session, sent } = conversationIn();
    const events = session.onMessage({
      id: sent('hooks/list')!.id,
      error: { code: -32601, message: 'method not found' },
    });
    expect(events.filter((event) => event.type === 'error')).toEqual([]);
    expect(sent('thread/start')).toBeDefined();
    expect(configOf(sent('thread/start'))).toBeUndefined();
    expect(events).toContainEqual({
      type: 'notice',
      message: expect.stringContaining(
        'could not list its hooks (method not found), so your own PermissionRequest hooks stay on',
      ),
    });
  });

  it('are not listed for an internal probe, which asks nothing', () => {
    const { sent } = conversationIn({ approvalMode: undefined });
    expect(sent('hooks/list')).toBeUndefined();
    expect(configOf(sent('thread/start'))).toBeUndefined();
  });
});

describe('a skill invoked as /name', () => {
  const PROJECT_SKILL = '/tmp/repo/.codex/skills/proj-probe/SKILL.md';
  const USER_SKILL = '/tmp/codex-home/skills/user-probe/SKILL.md';
  const SKILLS_LISTED = {
    data: [
      {
        cwd: '/repo',
        skills: [
          {
            name: 'proj-probe',
            path: PROJECT_SKILL,
            scope: 'repo',
            enabled: true,
          },
          {
            name: 'user-probe',
            path: USER_SKILL,
            scope: 'user',
            enabled: true,
          },
          {
            name: 'off-probe',
            path: '/tmp/repo/.codex/skills/off-probe/SKILL.md',
            scope: 'repo',
            enabled: false,
          },
          { name: 'compact', path: '/tmp/repo/.codex/skills/compact/SKILL.md' },
        ],
      },
    ],
  };

  function opened(prompt: string) {
    const { session, frames, request } = openConversation({
      prompt,
      cwd: '/repo',
    });
    const events = session.onMessage({
      id: request('thread/start')!.id,
      result: { thread: { id: THREAD } },
    });
    const methods = () =>
      frames()
        .map((frame) => frame.method)
        .filter(
          (method) => method !== 'initialize' && method !== 'initialized',
        );
    const turnInput = () =>
      (request('turn/start')?.params as { input?: unknown } | undefined)?.input;
    return { session, events, request, methods, turnInput };
  }

  it.each([
    ['a project', 'proj-probe', PROJECT_SKILL],
    ['a user', 'user-probe', USER_SKILL],
  ])(
    'hands codex %s skill by the name and path skills/list reported, ahead of the untouched text',
    (_scope, name, path) => {
      const prompt = `/${name} summarise README.md`;
      const { session, request, methods, turnInput } = opened(prompt);
      expect(methods()).toEqual(['thread/start', 'skills/list']);
      expect(request('skills/list')!.params).toEqual({ cwds: ['/repo'] });

      session.onMessage({
        id: request('skills/list')!.id,
        result: SKILLS_LISTED,
      });

      expect(methods()).toEqual(['thread/start', 'skills/list', 'turn/start']);
      expect(turnInput()).toEqual([
        { type: 'skill', name, path },
        { type: 'text', text: prompt, text_elements: [] },
      ]);
    },
  );

  it.each([
    ['a name no skill has', '/nope do it'],
    ['a disabled skill', '/off-probe'],
  ])('sends %s as plain text', (_case, prompt) => {
    const { session, request, turnInput } = opened(prompt);
    session.onMessage({
      id: request('skills/list')!.id,
      result: SKILLS_LISTED,
    });
    expect(turnInput()).toEqual([
      { type: 'text', text: prompt, text_elements: [] },
    ]);
  });

  it('sends plain text and fails nothing when codex refuses skills/list', () => {
    const { session, request, turnInput } = opened('/proj-probe');
    const events = session.onMessage({
      id: request('skills/list')!.id,
      error: { code: -32601, message: 'method not found' },
    });
    expect(events.filter((event) => event.type === 'error')).toEqual([]);
    expect(turnInput()).toEqual([
      { type: 'text', text: '/proj-probe', text_elements: [] },
    ]);
  });

  it('sends plain text once skills/list has not answered in time, and a late answer sends nothing more', () => {
    vi.useFakeTimers();
    try {
      const { session, request, methods, turnInput } = opened('/proj-probe');
      vi.advanceTimersByTime(CODEX_SKILL_LOOKUP_TIMEOUT_MS - 1);
      expect(request('turn/start')).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(turnInput()).toEqual([
        { type: 'text', text: '/proj-probe', text_elements: [] },
      ]);

      session.onMessage({
        id: request('skills/list')!.id,
        result: SKILLS_LISTED,
      });

      expect(
        methods().filter((method) => method === 'turn/start'),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['an absolute path', '/etc/hosts — what is this file?'],
    ['a command later in the message', 'please run /proj-probe'],
    ['ordinary words', 'Hello'],
  ])('asks no skills/list for %s and sends one plain turn', (_case, prompt) => {
    const { methods, turnInput } = opened(prompt);
    expect(methods()).toEqual(['thread/start', 'turn/start']);
    expect(turnInput()).toEqual([
      { type: 'text', text: prompt, text_elements: [] },
    ]);
  });

  it.each(['/compact do it thoroughly', '/Compact', '  /COMPACT  now please'])(
    'never looks up a skill for the reserved name in %j, so a skill named compact cannot take it',
    (prompt) => {
      const { methods, turnInput } = opened(prompt);
      expect(methods()).toEqual(['thread/start', 'turn/start']);
      expect(turnInput()).toEqual([
        { type: 'text', text: prompt, text_elements: [] },
      ]);
    },
  );

  it('keeps /compact a compaction, even with a skill named compact', () => {
    const { methods } = opened('/compact');
    expect(methods()).toEqual(['thread/start', 'thread/compact/start']);
  });
});

describe('streamed reasoning summary parts', () => {
  function summaryDelta(
    session: CodexSession,
    itemId: string,
    summaryIndex: number,
    delta: string,
  ) {
    return session.onMessage({
      method: 'item/reasoning/summaryTextDelta',
      params: { threadId: THREAD, turnId: TURN, itemId, summaryIndex, delta },
    });
  }

  function streamed(events: AgentEvent[]) {
    return events
      .flatMap((event) =>
        event.type === 'reasoning_delta' ? [event.text] : [],
      )
      .join('');
  }

  it('separates the parts of one item the way its completed summary does', () => {
    const { session } = conversation();
    const events = [
      ...summaryDelta(session, 'rs-1', 0, '**Checking Sheet'),
      ...summaryDelta(session, 'rs-1', 0, ' close propagation**'),
      ...summaryDelta(session, 'rs-1', 1, '**Evaluating Sheet event guards**'),
      ...summaryDelta(session, 'rs-1', 2, '**Inspecting Radix dependencies**'),
    ];
    expect(streamed(events)).toBe(
      '**Checking Sheet close propagation**\n\n' +
        '**Evaluating Sheet event guards**\n\n' +
        '**Inspecting Radix dependencies**',
    );
  });

  it('adds no break inside a part or at the first part of the next item', () => {
    const { session } = conversation();
    const events = [
      ...summaryDelta(session, 'rs-1', 0, '**A**'),
      ...summaryDelta(session, 'rs-1', 0, ' body'),
      ...summaryDelta(session, 'rs-2', 0, '**B**'),
    ];
    expect(streamed(events)).toBe('**A** body**B**');
  });
});
