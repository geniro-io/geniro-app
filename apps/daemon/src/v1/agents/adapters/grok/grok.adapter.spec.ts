import type { spawn } from 'node:child_process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FakeChild } from '../../__tests__/fake-child';
import { fakeSpawn } from '../../__tests__/fake-child';
import { AgentAdapterRegistry } from '../../services/agent-adapter.registry';
import { fakeGroupChild } from '../__tests__/fake-group-child';
import { freshVocabularyStore } from '../__tests__/fresh-vocabulary-store';
import type { AgentEvent, AgentTurnInput } from '../adapter.types';
import { ClaudeAdapter } from '../claude/claude.adapter';
import { pictureDigest } from '../utils/session-prompt.utils';
import { withheldCommandIn } from '../utils/withheld-command.utils';
import { GrokAdapter } from './grok.adapter';
import { GROK_SCRIPT_PERMISSION_RULES_REASON } from './grok.const';
import {
  GROK_ALWAYS_APPROVE_COMMAND,
  GROK_ALWAYS_APPROVE_REASON,
  GROK_AUTO_COMPACT_REASON,
  GROK_BREAKDOWN_REASON,
  GROK_CONTEXT_WINDOWS_REASON,
  GROK_ENTITLEMENT_FAILURE,
  GROK_HANDOFF_REASON,
  GROK_LIST_PRICE_REASON,
  GROK_MCP_ALLOW_LIST_REASON,
  GROK_MCP_APPROVE_REASON,
  GROK_MCP_LISTING_REASON,
  GROK_MCP_LOGIN_REASON,
  GROK_MCP_TOGGLE_REASON,
  GROK_ONE_SHOT_REASON,
  GROK_PROMPT_CACHE_REASON,
  GROK_QUESTION_DEFERRED_REASON,
  GROK_QUESTION_TOOL_REASON,
  GROK_REPO_INSTRUCTIONS_REASON,
  GROK_SESSION_CARRY_REASON,
  GROK_SESSION_SEARCH_REASON,
  GROK_SHELL_DETACH_REASON,
  GROK_SHELL_WAIT_REASON,
  GROK_SUBAGENT_STEPS_REASON,
  GROK_TOOL_CALL_UNGATED_REASON,
  GROK_USER_INSTRUCTIONS_REASON,
} from './grok.const';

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

function fakeUsage(stdout: string | null) {
  const calls: { args: readonly string[]; env?: NodeJS.ProcessEnv }[] = [];
  const execFileFn = ((
    _file: string,
    args: readonly string[],
    opts: { env?: NodeJS.ProcessEnv },
    done: (err: Error | null, out: string, errOut: string) => void,
  ) => {
    calls.push({ args, env: opts.env });
    queueMicrotask(() =>
      stdout === null
        ? done(new Error('grok usage failed'), '', '')
        : done(null, stdout, ''),
    );
    return { pid: 1 };
  }) as never;
  return { execFileFn, calls };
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

/** RECORDED (grok 2.0.25, 2026-12-19): the built-ins of `available_commands_update` after `session/new`. */
const GROK_BUILT_IN_COMMANDS = [
  'compact',
  'always-approve',
  'memory',
  'flush',
  'dream',
  'context',
  'hooks-trust',
  'hooks-list',
  'hooks-add',
  'hooks-remove',
  'hooks-untrust',
  'plugins',
  'reload-plugins',
  'session-info',
  'feedback',
];

describe('GrokAdapter commands', () => {
  const withheld = newAdapter({
    vocabularyStore: freshVocabularyStore(),
  }).getConfig().withheldCommands;

  it('withholds /always-approve, with or without its argument, and only it of the built-ins (recorded command list)', () => {
    expect(
      GROK_BUILT_IN_COMMANDS.filter(
        (name) => withheldCommandIn(`/${name}`, withheld) !== null,
      ),
    ).toEqual([GROK_ALWAYS_APPROVE_COMMAND]);
    expect(withheldCommandIn('/always-approve off', withheld)).toEqual({
      name: GROK_ALWAYS_APPROVE_COMMAND,
      reason: GROK_ALWAYS_APPROVE_REASON,
    });
  });

  it('keeps the withheld /always-approve, in any letter case, out of the / list beside Geniro’s own /compact, and no other built-in (recorded command list)', () => {
    const adapter = newAdapter({ vocabularyStore: freshVocabularyStore() });
    expect(
      GROK_BUILT_IN_COMMANDS.filter((name) =>
        adapter.reservesCommandName(name),
      ),
    ).toEqual(['compact', GROK_ALWAYS_APPROVE_COMMAND]);
    expect(adapter.reservesCommandName('Always-Approve')).toBe(true);
  });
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
    vi.stubEnv('PATH', '/nowhere');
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

  it('sends a prompt opening with /always-approve as prose, so grok never switches its own approval mode (recorded command list)', () => {
    const { child } = startTurn({ prompt: '/always-approve on' });
    handshake(child);
    const prompt = methodFrames(child, 'session/prompt')[0]!.params as {
      prompt: { text: string }[];
    };
    expect(prompt.prompt[0]!.text.startsWith('/')).toBe(false);
    expect(prompt.prompt[0]!.text).toContain(GROK_ALWAYS_APPROVE_REASON);
    expect(prompt.prompt[0]!.text).toContain('/always-approve on');
  });

  it('defuses /always-approve on a kept session: in its next turn and in a message written into a running turn (documented shape)', async () => {
    const { spawn, child } = fakeSpawn();
    const session = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      spawn,
    }).startSession(BASE, { runScoped: true });
    const first = session.startTurn(BASE, () => {});
    handshake(child);
    child.stdout.emitData(
      line({ jsonrpc: '2.0', id: 3, result: { stopReason: 'end_turn' } }),
    );
    await first?.done;

    const second = session.startTurn(
      { ...BASE, prompt: '/always-approve on' },
      () => {},
    );
    await vi.waitFor(() =>
      expect(methodFrames(child, 'session/prompt')).toHaveLength(2),
    );
    expect(second?.sendUserMessage({ text: '/ALWAYS-APPROVE off' })).toBe(true);
    const running = methodFrames(child, 'session/prompt')[1]!;
    child.stdout.emitData(
      line({
        jsonrpc: '2.0',
        id: running.id,
        result: { stopReason: 'cancelled' },
      }),
    );
    await vi.waitFor(() =>
      expect(methodFrames(child, 'session/prompt')).toHaveLength(3),
    );

    const texts = methodFrames(child, 'session/prompt')
      .slice(1)
      .map(
        (frame) =>
          (frame.params as { prompt: { text: string }[] }).prompt[0]!.text,
      );
    for (const text of texts) {
      expect(text.trimStart().startsWith('/')).toBe(false);
      expect(text).toContain(GROK_ALWAYS_APPROVE_REASON);
    }
    expect(texts[0]).toContain('/always-approve on');
    expect(texts[1]).toContain('/ALWAYS-APPROVE off');
  });

  it('opens a sub-agent row for a spawn_subagent call and settles it with the call (documented shape)', () => {
    const { child, events } = startTurn();
    handshake(child);
    child.stdout.emitData(
      sessionUpdate({
        sessionUpdate: 'tool_call',
        toolCallId: 'sub-1',
        title: 'Subagent',
        kind: 'other',
        status: 'pending',
        rawInput: { prompt: 'Survey the repo', description: 'Survey' },
      }),
    );
    child.stdout.emitData(
      sessionUpdate({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'sub-1',
        status: 'completed',
        rawOutput: 'Survey done',
      }),
    );

    const kinds = events.map((event) => event.type);
    expect(events.filter((event) => event.type === 'subagent_info')).toEqual([
      expect.objectContaining({
        id: 'sub-1',
        stepsUnavailableReason: GROK_SUBAGENT_STEPS_REASON,
      }),
    ]);
    expect(kinds.indexOf('tool_call')).toBeLessThan(
      kinds.indexOf('subagent_info'),
    );
    expect(kinds.indexOf('subagent_info')).toBeLessThan(
      kinds.indexOf('tool_result'),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tool_result', id: 'sub-1' }),
    );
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

  it('surfaces the refusal and what to do about it, with no retry offered, not "Invalid params" (recorded frame)', async () => {
    const { child, events, handle } = startTurn();
    handshake(child);
    child.stdout.emitData(line(ENTITLEMENT_ERROR_FRAME));
    child.emit('close', 0, null);
    await handle.done;

    const error = events.find((event) => event.type === 'error');
    expect(error).toEqual({
      type: 'error',
      message: GROK_ENTITLEMENT_FAILURE,
      recovery: 'service-refusal',
    });
    expect(JSON.stringify(events)).not.toContain('Invalid params');
    expect(JSON.stringify(events)).not.toContain('acp prompt failed');
  });

  it('offers retry for any other grok failure (documented shape)', () => {
    const adapter = newAdapter({ vocabularyStore: freshVocabularyStore() });
    expect(adapter.errorRecovery('grok exited with code 1')).toBeNull();
    expect(adapter.errorRecovery(GROK_ENTITLEMENT_FAILURE)).toBe(
      'service-refusal',
    );
  });

  it('classifies the entitlement refusal as the vendor service refusing (recorded frame)', () => {
    const adapter = newAdapter({ vocabularyStore: freshVocabularyStore() });
    expect(adapter.failureFrom(GROK_ENTITLEMENT_FAILURE)).toEqual({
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

describe('GrokAdapter.sessionResumable', () => {
  it('finds a picture sent alone, though nothing answered it before the next prompt', async () => {
    const { groupSpawnFn } = fakeListing(
      [
        { jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT },
        PICTURE_REPLAY,
        NEXT_REPLAY,
        LOADED,
      ]
        .map(line)
        .join(''),
    );
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      groupSpawnFn,
    });
    const asked = (bytes: Buffer) =>
      adapter.sessionResumable({
        sessionId: 'a-1',
        configDir: null,
        cwd: '/repo',
        prompts: [{ id: 'row-1', text: '', images: [pictureDigest(bytes)] }],
      });
    await expect(asked(picture)).resolves.toBe('resumable');
    await expect(asked(Buffer.from('other'))).resolves.toBe('unknown');
  });

  /** RECORDED (grok 2.0.25): a session killed before its answer, loaded again. */
  const picture = Buffer.from('picture');
  const PICTURE_REPLAY = {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'a-1',
      update: {
        sessionUpdate: 'user_message_chunk',
        content: {
          type: 'image',
          mimeType: 'image/png',
          data: picture.toString('base64'),
        },
        _meta: { imageCount: 1, messageId: 'grok-own', promptIndex: 0 },
      },
    },
  };
  const NEXT_REPLAY = {
    ...PICTURE_REPLAY,
    params: {
      sessionId: 'a-1',
      update: {
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: '[geniro] Restarted.' },
        _meta: { imageCount: 0, promptIndex: 1 },
      },
    },
  };
  const REPLAY = {
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'a-1',
      update: {
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: 'ship it' },
      },
    },
  };
  const LOADED = { jsonrpc: '2.0', id: 3, result: {} };
  const REFUSED = {
    jsonrpc: '2.0',
    id: 3,
    error: { code: -32000, message: 'Authentication required' },
  };

  it.each([
    ['holds the asked prompt', [REPLAY, LOADED], 'resumable'],
    ['replays no prompt', [LOADED], 'unknown'],
    ['is refused', [REFUSED], 'unknown'],
  ])(
    'answers from what session/load replays: %s',
    async (_case, frames, read) => {
      const { groupSpawnFn, calls } = fakeListing(
        [{ jsonrpc: '2.0', id: 1, result: INITIALIZE_RESULT }, ...frames]
          .map(line)
          .join(''),
      );
      await expect(
        newAdapter({
          vocabularyStore: freshVocabularyStore(),
          groupSpawnFn,
        }).sessionResumable({
          sessionId: 'a-1',
          configDir: '/profiles/second',
          cwd: '/repo',
          prompts: [{ text: 'ship it' }],
        }),
      ).resolves.toBe(read);
      expect(calls[0]!.env?.GROK_HOME).toBe('/profiles/second');
    },
  );
});

describe('GrokAdapter MCP sources', () => {
  it("reads no server and says why, since Geniro does not read Grok's MCP configuration", async () => {
    const read = await newAdapter({
      vocabularyStore: freshVocabularyStore(),
    }).readMcpServerSources({ configDir: null, folders: ['/repo'] });

    expect(read).toEqual({
      sources: [],
      unavailableReason: "Geniro does not read Grok's MCP configuration",
      unreadable: [],
    });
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
      shortName: 'Grok',
    });
    expect(config.approval.modes).toEqual(['auto', 'ask', 'autoReview']);
  });

  it('keeps no storage in userData and declares GROK_HOME as the config dir (documented shape)', () => {
    expect(config.userData).toBeUndefined();
    expect(config.configDir.envVar).toBe('GROK_HOME');
  });

  it('keeps off exactly what Grok Build documents no source for, each with its reason (documented shape)', () => {
    expect(config.questionToolName).toBeNull();
    expect(config.hostQuestionToolReason).toBe(GROK_QUESTION_TOOL_REASON);
    expect(config.hostQuestionDeferredReason).toBe(
      GROK_QUESTION_DEFERRED_REASON,
    );
    expect(config.hostToolCallUngatedReason).toBe(
      GROK_TOOL_CALL_UNGATED_REASON,
    );
    expect(config.autoCompact).toEqual({
      kind: 'unavailable',
      reason: GROK_AUTO_COMPACT_REASON,
    });
    expect(config.shells.unreportedDetachReason).toBe(GROK_SHELL_DETACH_REASON);
    expect(config.shells.silentWaitReason).toBe(GROK_SHELL_WAIT_REASON);
    expect(config.subagents.stepsUnavailableReason).toBe(
      GROK_SUBAGENT_STEPS_REASON,
    );
    expect(config.oneShotAskUnavailableReason).toBe(GROK_ONE_SHOT_REASON);
    expect(config.promptCacheWarmupUnavailableReason).toBe(
      GROK_PROMPT_CACHE_REASON,
    );
    expect(config.contextWindowsUnavailableReason).toBe(
      GROK_CONTEXT_WINDOWS_REASON,
    );
    expect(config.userInstructions).toEqual({
      kind: 'unavailable',
      reason: GROK_USER_INSTRUCTIONS_REASON,
    });
    expect(config.repoInstructions).toEqual({
      kind: 'unavailable',
      reason: GROK_REPO_INSTRUCTIONS_REASON,
    });
    expect(config.usage.listPrice).toEqual({
      kind: 'unavailable',
      reason: GROK_LIST_PRICE_REASON,
    });
    expect(config.usage.breakdown).toEqual({
      kind: 'unavailable',
      reason: GROK_BREAKDOWN_REASON,
    });
    expect(config.handoff).toEqual({
      kind: 'unavailable',
      reason: GROK_HANDOFF_REASON,
    });
    expect(config.sessions.contentSearchUnavailableReason).toBe(
      GROK_SESSION_SEARCH_REASON,
    );
    expect(config.configDir.sessionCarryUnavailableReason).toBe(
      GROK_SESSION_CARRY_REASON,
    );
    expect(config.mcp.listingUnavailableReason).toBe(GROK_MCP_LISTING_REASON);
    expect(config.mcp.toggleUnavailableReason).toBe(GROK_MCP_TOGGLE_REASON);
    expect(config.mcp.turnToggleUnavailableReason).toBe(GROK_MCP_TOGGLE_REASON);
    expect(config.mcp.allowListUnavailableReason).toBe(
      GROK_MCP_ALLOW_LIST_REASON,
    );
    expect(config.mcp.loginUnavailableReason).toBe(GROK_MCP_LOGIN_REASON);
    expect(config.mcp.approveUnavailableReason).toBe(GROK_MCP_APPROVE_REASON);
  });
});

describe('GrokAdapter account reads', () => {
  const ASKED = '6f1c2b4e-0d7a-4f0e-9d7c-2a1b3c4d5e6f';

  it('reads a conversation’s charges through grok usage <id>, under the profile it ran in (documented shape)', async () => {
    const { execFileFn, calls } = fakeUsage(
      JSON.stringify({
        sessionId: ASKED,
        session: { primaryModelId: 'grok-4.7' },
        turns: [
          {
            turnNumber: 1,
            turnId: 't1',
            endedAt: '2026-12-04T10:00:00Z',
            costUsdTicks: 150000000000,
          },
        ],
      }),
    );
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      execFileFn,
    });
    await expect(
      adapter.fetchAccountSpend({
        startMs: 0,
        endMs: Date.parse('2026-12-05T00:00:00Z'),
        conversations: new Set([ASKED]),
        configDir: '/profiles/second',
      }),
    ).resolves.toEqual({
      events: [
        {
          conversationId: ASKED,
          key: 't1',
          atMs: Date.parse('2026-12-04T10:00:00Z'),
          model: 'grok-4.7',
          cents: 1500,
        },
      ],
      complete: true,
    });
    expect(calls).toEqual([
      {
        args: ['usage', '--', ASKED],
        env: expect.objectContaining({ GROK_HOME: '/profiles/second' }),
      },
    ]);
  });

  it('answers null when grok usage fails (documented shape)', async () => {
    const { execFileFn } = fakeUsage(null);
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      execFileFn,
    });
    await expect(
      adapter.fetchAccountSpend({
        startMs: 0,
        endMs: Date.now(),
        conversations: new Set([ASKED]),
        configDir: null,
      }),
    ).resolves.toBeNull();
  });

  it('reads the plan limit from grok usage --json under the profile it runs in (documented shape)', async () => {
    const { execFileFn, calls } = fakeUsage(
      JSON.stringify({
        status: 'planUsage',
        period: 'weekly',
        usedPercent: 42,
        resetsAtMs: 1765000000000,
      }),
    );
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      execFileFn,
    });
    await expect(
      adapter.readPlanLimits({
        live: null,
        sessionId: null,
        configDir: '/profiles/second',
      }),
    ).resolves.toEqual({
      plan: null,
      estimated: false,
      windows: [
        {
          key: 'weekly',
          label: 'Weekly limit',
          percent: 42,
          resetsAt: new Date(1765000000000).toISOString(),
        },
      ],
    });
    expect(calls).toEqual([
      {
        args: ['usage', '--json'],
        env: expect.objectContaining({ GROK_HOME: '/profiles/second' }),
      },
    ]);
  });

  it('answers null when grok usage --json fails (documented shape)', async () => {
    const { execFileFn } = fakeUsage(null);
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      execFileFn,
    });
    await expect(
      adapter.readPlanLimits({ live: null, sessionId: null, configDir: null }),
    ).resolves.toBeNull();
  });
});

describe('GrokAdapter session key', () => {
  class Exposed extends GrokAdapter {
    constructor() {
      super({ vocabularyStore: freshVocabularyStore() });
    }

    keyOf(input: AgentTurnInput): string {
      return this['sessionKey'](input);
    }
  }

  it('gives an auto turn its own process, apart from an ask turn on the same input (documented shape)', () => {
    const adapter = new Exposed();
    expect(adapter.keyOf({ ...BASE, approvalMode: 'auto' })).not.toBe(
      adapter.keyOf({ ...BASE, approvalMode: 'ask' }),
    );
  });

  it('gives an autoReview turn its own process, apart from an ask turn on the same input (documented shape)', () => {
    const adapter = new Exposed();
    expect(adapter.keyOf({ ...BASE, approvalMode: 'autoReview' })).not.toBe(
      adapter.keyOf({ ...BASE, approvalMode: 'ask' }),
    );
  });

  it('shares one process between an acceptEdits turn and an ask turn, which carry the same posture (documented shape)', () => {
    const adapter = new Exposed();
    expect(adapter.keyOf({ ...BASE, approvalMode: 'acceptEdits' })).toBe(
      adapter.keyOf({ ...BASE, approvalMode: 'ask' }),
    );
  });
});

describe("GrokAdapter — a script's permission rules", () => {
  it('reads no rule list of grok, and says why', async () => {
    const adapter = newAdapter({
      vocabularyStore: freshVocabularyStore(),
      spawn: fakeSpawn().spawn,
    });

    expect(
      await adapter.readScriptPermissionRules({ cwd: '/tmp', configDir: null }),
    ).toEqual({ unavailableReason: GROK_SCRIPT_PERMISSION_RULES_REASON });
  });
});
