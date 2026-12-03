import type { spawn } from 'node:child_process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FakeChild } from '../../__tests__/fake-child';
import { fakeSpawn } from '../../__tests__/fake-child';
import { AgentAdapterRegistry } from '../../services/agent-adapter.registry';
import { fakeGroupChild } from '../__tests__/fake-group-child';
import { freshVocabularyStore } from '../__tests__/fresh-vocabulary-store';
import type { AgentEvent, AgentTurnInput } from '../adapter.types';
import { ClaudeAdapter } from '../claude/claude.adapter';
import { GrokAdapter } from './grok.adapter';
import { GROK_ENTITLEMENT_REFUSAL } from './grok.const';

const BASE: AgentTurnInput = { prompt: 'ship it', cwd: '/repo' };

/** RECORDED (grok 2.0.9, 2026-12-04): the `initialize` result. */
const INITIALIZE_RESULT = {
  protocolVersion: 1,
  agentCapabilities: {
    loadSession: true,
    promptCapabilities: { image: true, audio: false, embeddedContext: true },
    mcpCapabilities: { http: true, sse: true },
    sessionCapabilities: { list: {}, resume: {}, close: {} },
    auth: {},
  },
  authMethods: [
    {
      id: 'cached_token',
      name: 'cached_token',
      description: 'Cached token from ~/.grok/auth.json',
    },
    { id: 'grok.com', name: 'Cursor', description: 'Sign in with Cursor' },
  ],
  _meta: {
    agentVersion: '2.0.9',
    defaultAuthMethodId: 'cached_token',
    availableCommands: [
      {
        name: 'compact',
        description: 'Compress conversation history to save context window',
        input: null,
      },
    ],
  },
};

/** RECORDED (trimmed): the `session/new` result, model option first. */
const SESSION_NEW_RESULT = {
  sessionId: 'e63a96fa-b034-4754-bbd3-73ed4ae3941a',
  modes: {
    currentModeId: 'default',
    availableModes: [
      { id: 'default', name: 'Agent' },
      { id: 'plan', name: 'Plan' },
      { id: 'ask', name: 'Ask' },
    ],
  },
  configOptions: [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: 'grok-4.7',
      options: [
        { value: 'auto-smart', name: 'Auto' },
        { value: 'grok-4.7', name: 'Grok 4.7' },
        { value: 'composer-2.5', name: 'Composer 2.5' },
      ],
    },
    {
      id: 'reasoning_effort',
      name: 'Reasoning effort',
      category: 'thought_level',
      type: 'select',
      currentValue: 'high',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'medium', name: 'Medium' },
        { value: 'high', name: 'High' },
        { value: 'xhigh', name: 'Extra High' },
      ],
    },
    {
      id: 'fast',
      name: 'Speed',
      type: 'select',
      currentValue: 'false',
      options: [
        { value: 'false', name: 'Standard' },
        { value: 'true', name: 'Fast' },
      ],
    },
  ],
};

/** RECORDED: the `session/prompt` error an account without Grok Build access gets. */
const ENTITLEMENT_ERROR_FRAME = {
  jsonrpc: '2.0',
  id: 3,
  error: {
    code: -32602,
    message: 'Invalid params',
    data: "Permission Denied: Grok Build isn't available for this account yet.",
  },
};

function newAdapter(options: ConstructorParameters<typeof GrokAdapter>[0]) {
  return new GrokAdapter(options);
}

function framesOn(child: FakeChild): Record<string, unknown>[] {
  return child.stdin.written
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function line(message: unknown): string {
  return `${JSON.stringify(message)}\n`;
}

function sessionUpdate(update: Record<string, unknown>): string {
  return line({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: SESSION_NEW_RESULT.sessionId, update },
  });
}

function handshake(
  child: FakeChild,
  sessionResult: unknown = SESSION_NEW_RESULT,
) {
  child.stdout.emitData(
    line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
  );
  child.stdout.emitData(line({ jsonrpc: '2.0', id: 2, result: sessionResult }));
}

function methodFrames(child: FakeChild, method: string) {
  return framesOn(child).filter((frame) => frame.method === method);
}

function permission(id: number): string {
  return line({
    jsonrpc: '2.0',
    id,
    method: 'session/request_permission',
    params: {
      sessionId: SESSION_NEW_RESULT.sessionId,
      toolCall: {
        toolCallId: 't-1',
        title: 'Run `ls`',
        kind: 'execute',
        status: 'pending',
      },
      options: [
        { optionId: 'o-allow', name: 'Allow', kind: 'allow_once' },
        { optionId: 'o-reject', name: 'Reject', kind: 'reject_once' },
      ],
    },
  });
}

function startTurn(input: Partial<AgentTurnInput> = {}) {
  const { spawn, child, captured } = fakeSpawn();
  const events: AgentEvent[] = [];
  const handle = newAdapter({
    vocabularyStore: freshVocabularyStore(),
    spawn,
  }).start({ ...BASE, ...input }, (event) => events.push(event));
  return { child, captured, events, handle };
}

function fakeListing(stdout: string | null) {
  const calls: { args: readonly string[]; env?: NodeJS.ProcessEnv }[] = [];
  const groupSpawnFn = ((
    _command: string,
    args: readonly string[],
    opts: { env?: NodeJS.ProcessEnv },
  ) => {
    calls.push({ args, env: opts.env });
    const fake = fakeGroupChild(4242);
    queueMicrotask(() => {
      if (stdout === null) {
        fake.close(1);
        return;
      }
      fake.writeStdout(stdout);
      fake.close(0);
    });
    return fake.child;
  }) as unknown as typeof spawn;
  return { groupSpawnFn, calls };
}

const STUBBED_ENV = [
  'GROK_HOME',
  'XAI_API_KEY',
  'GROK_CODE_XAI_API_KEY',
  'GROK_BUILD_API_KEY',
  'GROK_BUILD_AUTH_TOKEN',
  'GENIRO_CLI_PATHS',
  'ANTHROPIC_FOUNDRY_API_KEY',
] as const;

beforeEach(() => {
  for (const name of STUBBED_ENV) {
    vi.stubEnv(name, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GrokAdapter launch', () => {
  it('runs grok agent --no-leader stdio with every turn parameter out of argv (documented shape)', () => {
    const { captured } = startTurn({
      model: 'grok-4.7',
      resumeSessionId: 'prior',
      mcpEndpoint: {
        url: 'http://127.0.0.1:9/mcp',
        token: 'secret-token',
        serverName: 'geniro-run-1',
      },
    });
    expect(captured.command).toBe('grok');
    expect(captured.args).toEqual(['agent', '--no-leader', 'stdio']);
    expect(JSON.stringify(captured.args)).not.toContain('secret-token');
  });

  it('honours the Settings cliPaths override (documented shape)', () => {
    vi.stubEnv('GENIRO_CLI_PATHS', JSON.stringify({ grok: '/opt/grok' }));
    expect(startTurn().captured.command).toBe('/opt/grok');
  });

  it('turns the auto-updater and the question card off, and points GROK_HOME at the named configuration (documented shape)', () => {
    const { captured } = startTurn({ configDir: '/profiles/second' });
    expect(captured.env?.GROK_DISABLE_AUTOUPDATER).toBe('1');
    expect(captured.env?.GROK_ASK_USER_QUESTION).toBe('0');
    expect(captured.env?.GROK_HOME).toBe('/profiles/second');
  });

  it('sets no GROK_HOME for the default account (documented shape)', () => {
    expect(startTurn().captured.env?.GROK_HOME).toBeUndefined();
  });

  it("re-injects the user's own credential for its own child only (documented shape)", () => {
    new AgentAdapterRegistry([new ClaudeAdapter()]);
    vi.stubEnv('XAI_API_KEY', 'xai-user-own');
    vi.stubEnv('ANTHROPIC_FOUNDRY_API_KEY', 'foundry-key');
    const { captured } = startTurn();
    expect(captured.env?.XAI_API_KEY).toBe('xai-user-own');
    expect(captured.env?.ANTHROPIC_FOUNDRY_API_KEY).toBeUndefined();
  });

  it('holds stdin open and opens the handshake with initialize (documented shape)', () => {
    const { child } = startTurn();
    expect(framesOn(child)[0]).toMatchObject({
      method: 'initialize',
      params: { protocolVersion: 1, clientInfo: { name: 'geniro' } },
    });
    expect(child.stdin.ended).toBe(false);
  });
});

describe('GrokAdapter turn', () => {
  it('streams agent_message_chunk and completes (recorded initialize and session/new, documented chunk and stop reason)', async () => {
    const { child, events, handle } = startTurn();
    handshake(child);
    child.stdout.emitData(
      sessionUpdate({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'done' },
      }),
    );
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 3, result: { stopReason: 'end_turn' } }),
    );
    child.emit('close', 0, null);
    await handle.done;

    expect(events.map((event) => event.type)).toEqual([
      'session',
      'turn_model',
      'text_delta',
      'text',
      'turn_complete',
    ]);
    expect(events[0]).toEqual({
      type: 'session',
      sessionId: SESSION_NEW_RESULT.sessionId,
    });
    expect(events.find((event) => event.type === 'text')).toEqual({
      type: 'text',
      text: 'done',
    });
    const prompt = methodFrames(child, 'session/prompt')[0]!.params as {
      prompt: { text: string }[];
    };
    expect(prompt.prompt[0]!.text.startsWith('ship it')).toBe(true);
  });

  it('carries the standard ACP plan update through the shared driver (documented shape)', () => {
    const { child, events } = startTurn();
    handshake(child);
    child.stdout.emitData(
      sessionUpdate({
        sessionUpdate: 'plan',
        entries: [
          { content: 'Read the file', priority: 'high', status: 'pending' },
        ],
      }),
    );
    expect(
      events.some((event) => JSON.stringify(event).includes('Read the file')),
    ).toBe(true);
  });

  it("selects the agent's plan mode for a plan turn (recorded modes)", () => {
    const { child } = startTurn({ approvalMode: 'plan' });
    handshake(child);
    expect(methodFrames(child, 'session/set_mode')[0]?.params).toMatchObject({
      modeId: 'plan',
    });
  });

  it('surfaces the data text of the entitlement refusal, not "Invalid params" (recorded frame)', async () => {
    const { child, events, handle } = startTurn();
    handshake(child);
    child.stdout.emitData(line(ENTITLEMENT_ERROR_FRAME));
    child.emit('close', 0, null);
    await handle.done;

    const error = events.find((event) => event.type === 'error');
    expect(error).toEqual({ type: 'error', message: GROK_ENTITLEMENT_REFUSAL });
    expect(JSON.stringify(events)).not.toContain('Invalid params');
  });

  it('classifies the entitlement refusal as the vendor service refusing (recorded frame)', () => {
    const adapter = newAdapter({ vocabularyStore: freshVocabularyStore() });
    expect(adapter.failureFrom(GROK_ENTITLEMENT_REFUSAL)).toEqual({
      class: 'crashed',
      resetsAt: null,
      refusedByService: true,
    });
  });

  it('offers sign-in on a signed-out session/new (recorded -32000 frame)', async () => {
    const { child, events, handle } = startTurn();
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
    );
    child.stdout.emitData(
      line({
        jsonrpc: '2.0',
        id: 2,
        error: { code: -32000, message: 'Authentication required' },
      }),
    );
    child.emit('close', 0, null);
    await handle.done;

    const message = events.find((event) => event.type === 'error')?.message;
    expect(message).toBe('acp session failed: Authentication required');
    expect(
      newAdapter({ vocabularyStore: freshVocabularyStore() }).errorRecovery(
        message ?? '',
      ),
    ).toBe('cli-login');
  });
});

describe('GrokAdapter approval posture', () => {
  function sessionNewParams(child: FakeChild) {
    return methodFrames(child, 'session/new')[0]!.params as Record<
      string,
      unknown
    >;
  }

  it('sends no _meta under ask (documented shape)', () => {
    const { child } = startTurn({ approvalMode: 'ask' });
    handshake(child);
    expect(sessionNewParams(child)).not.toHaveProperty('_meta');
  });

  it('treats a stored acceptEdits like ask (documented shape)', () => {
    const { child } = startTurn({ approvalMode: 'acceptEdits' });
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
    );
    expect(sessionNewParams(child)).not.toHaveProperty('_meta');
  });

  it('sends yoloMode on session/new under auto (documented shape)', () => {
    const { child } = startTurn({ approvalMode: 'auto' });
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
    );
    expect(sessionNewParams(child)._meta).toEqual({ yoloMode: true });
    expect(sessionNewParams(child)).toMatchObject({
      cwd: '/repo',
      mcpServers: [],
    });
  });

  it('sends autoMode on session/new under autoReview (documented shape)', () => {
    const { child } = startTurn({ approvalMode: 'autoReview' });
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
    );
    expect(sessionNewParams(child)._meta).toEqual({ autoMode: true });
  });

  it('carries the posture on session/load too (recorded loadSession capability)', () => {
    const { child } = startTurn({
      approvalMode: 'autoReview',
      resumeSessionId: 'prior',
    });
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
    );
    expect(methodFrames(child, 'session/load')[0]?.params).toMatchObject({
      sessionId: 'prior',
      _meta: { autoMode: true },
    });
  });

  it('degrades a refused load to a notice and a fresh session/new that keeps the posture (documented shape)', () => {
    const { child, events } = startTurn({
      approvalMode: 'auto',
      resumeSessionId: 'prior',
    });
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }),
    );
    const load = methodFrames(child, 'session/load')[0]!;
    child.stdout.emitData(
      line({
        jsonrpc: '2.0',
        id: load.id,
        error: {
          code: -32602,
          message: 'Invalid params',
          data: { message: 'Session not found' },
        },
      }),
    );
    expect(events.some((event) => event.type === 'notice')).toBe(true);
    expect(sessionNewParams(child)._meta).toEqual({ yoloMode: true });
  });

  it('answers a permission request itself under auto (documented shape)', () => {
    const { child, events } = startTurn({ approvalMode: 'auto' });
    handshake(child);
    child.stdout.emitData(permission(7));
    expect(framesOn(child).find((frame) => frame.id === 7)?.result).toEqual({
      outcome: { outcome: 'selected', optionId: 'o-allow' },
    });
    expect(events.some((event) => event.type === 'approval_request')).toBe(
      false,
    );
  });

  it.each(['ask', 'autoReview'] as const)(
    'parks a permission request on the user under %s (documented shape)',
    (approvalMode) => {
      const { child, events } = startTurn({ approvalMode });
      handshake(child);
      child.stdout.emitData(permission(7));
      expect(framesOn(child).find((frame) => frame.id === 7)).toBeUndefined();
      expect(
        events.filter((event) => event.type === 'approval_request'),
      ).toHaveLength(1);
    },
  );
});

describe('GrokAdapter model selection', () => {
  function answerConfigFrames(child: FakeChild): void {
    const answered = new Set<unknown>();
    for (;;) {
      const next = framesOn(child).find(
        (frame) =>
          frame.method === 'session/set_config_option' &&
          !answered.has(frame.id),
      );
      if (next === undefined) {
        return;
      }
      answered.add(next.id);
      child.stdout.emitData(
        line({ jsonrpc: '2.0', id: next.id, result: SESSION_NEW_RESULT }),
      );
    }
  }

  it('sets an offered model, then the effort, through session/set_config_option (recorded configOptions)', () => {
    const { child } = startTurn({ model: 'composer-2.5', effort: 'xhigh' });
    handshake(child);
    answerConfigFrames(child);
    const sent = methodFrames(child, 'session/set_config_option').map(
      (frame) => frame.params,
    );
    expect(sent).toEqual([
      expect.objectContaining({ configId: 'model', value: 'composer-2.5' }),
      expect.objectContaining({ configId: 'reasoning_effort', value: 'xhigh' }),
    ]);
  });

  it('does not send a stored model the session does not offer — the turn runs on the default (recorded configOptions)', () => {
    const { child, events } = startTurn({ model: 'cursor-only-model' });
    handshake(child);
    answerConfigFrames(child);
    expect(methodFrames(child, 'session/set_config_option')).toEqual([]);
    expect(methodFrames(child, 'session/set_model')).toEqual([]);
    expect(
      events.some(
        (event) =>
          event.type === 'notice' &&
          event.message.includes(
            "does not offer the model 'cursor-only-model'",
          ),
      ),
    ).toBe(true);
  });

  it('never sends the uncategorised speed option (recorded configOptions)', () => {
    const { child } = startTurn({ model: 'composer-2.5' });
    handshake(child);
    answerConfigFrames(child);
    expect(JSON.stringify(framesOn(child))).not.toContain('"fast"');
  });
});

describe('GrokAdapter listings', () => {
  const probeStdout = [
    { jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT },
    { jsonrpc: '2.0', id: 2, result: SESSION_NEW_RESULT },
  ]
    .map(line)
    .join('');

  it('lists models from the session/new configOptions and caches the reply (recorded configOptions)', async () => {
    const { groupSpawnFn, calls } = fakeListing(probeStdout);
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      groupSpawnFn,
      versions: undefined,
      execFileFn: ((
        _f: string,
        _a: string[],
        _o: unknown,
        cb: (e: null, out: string) => void,
      ) => {
        cb(null, 'grok 2.0.9 (a1b2c3d, public 2.0.9) [unified]\n');
        return { pid: 1 };
      }) as never,
    });
    const first = await adapter.listModels({ configDir: null });
    expect(first).toEqual([
      { id: 'auto-smart', label: 'Auto', source: 'cli' },
      { id: 'grok-4.7', label: 'Grok 4.7', source: 'cli' },
      { id: 'composer-2.5', label: 'Composer 2.5', source: 'cli' },
    ]);
    expect(calls[0]!.args).toEqual(['agent', '--no-leader', 'stdio']);
    adapter.clearCaches();
    await adapter.listModels({ configDir: null });
    expect(calls).toHaveLength(1);
  });

  it('settles a signed-out probe as no models instead of throwing (recorded -32000 frame)', async () => {
    const { groupSpawnFn } = fakeListing(
      [
        { jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT },
        {
          jsonrpc: '2.0',
          id: 2,
          error: { code: -32000, message: 'Authentication required' },
        },
      ]
        .map(line)
        .join(''),
    );
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      groupSpawnFn,
    });
    await expect(adapter.listModels({ configDir: null })).resolves.toEqual([]);
  });

  it('lists conversations through session/list (recorded sessionCapabilities.list, documented reply shape)', async () => {
    const { groupSpawnFn, calls } = fakeListing(
      [
        { jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT },
        {
          jsonrpc: '2.0',
          id: 2,
          result: {
            sessions: [
              {
                sessionId: 'a-1',
                cwd: '/repo',
                title: 'Fix the build',
                updatedAt: '2026-12-01T10:00:00Z',
              },
            ],
          },
        },
      ]
        .map(line)
        .join(''),
    );
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      groupSpawnFn,
    });
    const listing = await adapter.listSessions({
      cwd: '/repo',
      query: '',
      limit: 10,
      configDir: '/profiles/second',
    });
    expect(listing.sessions.map((session) => session.id)).toEqual(['a-1']);
    expect(calls[0]!.env?.GROK_HOME).toBe('/profiles/second');
  });
});

describe('GrokAdapter config', () => {
  const config = newAdapter({
    vocabularyStore: freshVocabularyStore(),
  }).getConfig();

  it('names Grok Build and offers auto, ask and autoReview but no acceptEdits (documented shape)', () => {
    expect(config.kind).toBe('grok');
    expect(config.identity).toMatchObject({
      displayName: 'Grok Build',
      shortName: 'grok',
    });
    expect(config.approval.modes).toEqual(['auto', 'ask', 'autoReview']);
  });

  it('keeps no storage in userData and declares GROK_HOME as the config dir (documented shape)', () => {
    expect(config.userData).toBeUndefined();
    expect(config.configDir.envVar).toBe('GROK_HOME');
  });

  it('declares every unmeasured feature unavailable with a reason (documented shape)', () => {
    expect(config.questionToolName).toBeNull();
    expect(config.subagents.reports).toBe(false);
    expect(config.subagents.unavailableReason).toContain('Grok Build access');
    expect(config.usage.breakdown.kind).toBe('unavailable');
    expect(config.usage.planLimits.kind).toBe('unavailable');
    expect(config.usage.polledSpend).toBe(false);
    expect(config.mcp.listingUnavailableReason).not.toBeNull();
    expect(config.mcp.toggleUnavailableReason).not.toBeNull();
    expect(config.handoff.kind).toBe('unavailable');
  });
});
