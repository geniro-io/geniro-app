import type { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { clearSecrets, redactSecrets } from '../../../diagnostics/utils/redact';
import { AgentKind } from '../../../runs/runs.types';
import type { FakeChild } from '../../__tests__/fake-child';
import { fakeSpawn } from '../../__tests__/fake-child';
import { MAX_ANSWER_LENGTH } from '../../chat.types';
import type { AgentVersionService } from '../../services/agent-version.service';
import type { ProcessRegistry } from '../../services/process-registry';
import { deliverApprovalAnswer } from '../../utils/approval-answer';
import { fakeGroupChild } from '../__tests__/fake-group-child';
import type {
  AgentEvent,
  AgentSession,
  AgentTurnInput,
  SubagentRecoveryRef,
  TurnDriver,
} from '../adapter.types';
import { titlePrompt } from '../utils/title-prompt.utils';
import { CodexAdapter, type CodexAdapterOptions } from './codex.adapter';
import {
  CODEX_APPS_PROJECT_TOGGLE_REASON,
  CODEX_BUILTIN_SIGN_IN_REASON,
  CODEX_SCRIPT_PERMISSION_RULES_REASON,
  CODEX_SCRIPT_SHELL_REFUSAL,
  CODEX_SESSION_SEARCH_PAGE,
} from './codex.const';
import { codexTurnMcpOverrides } from './utils/codex-mcp.utils';

const THREAD = '01a0e3aa-7dc4-7703-8a60-497958241fd1';

/** The protected turn hooks, reached the way the base reaches them. */
class ProbedCodexAdapter extends CodexAdapter {
  args(input: AgentTurnInput): string[] {
    return this.buildArgs(input);
  }
  env(input: AgentTurnInput): Record<string, string> {
    return this.buildEnv(input);
  }
  driver(input: AgentTurnInput): TurnDriver {
    return this.createTurnDriver(input);
  }
}

const versions = {
  resolve: () => Promise.resolve('0.157.1'),
} as unknown as AgentVersionService;

/** stdout of a one-shot app-server whose request answered `result`. */
function answered(result: unknown): string {
  return `{"id":1,"result":{"userAgent":"codex"}}\n${JSON.stringify({ id: 2, result })}\n`;
}

/**
 * A group spawn that answers each one-shot with `stdout` — given a list, the
 * n-th spawn gets the n-th entry and the last one repeats — recording each.
 */
function oneshotSpawn(stdout: string | readonly string[]): {
  groupSpawnFn: typeof spawn;
  calls: {
    args: readonly string[];
    env: NodeJS.ProcessEnv;
    stdin: string[];
    stdinEnded: () => boolean;
  }[];
} {
  const calls: {
    args: readonly string[];
    env: NodeJS.ProcessEnv;
    stdin: string[];
    stdinEnded: () => boolean;
  }[] = [];
  const replies = typeof stdout === 'string' ? [stdout] : stdout;
  const groupSpawnFn = ((
    _command: string,
    args: readonly string[],
    options: { env?: NodeJS.ProcessEnv },
  ) => {
    const fake = fakeGroupChild(4242);
    const reply = replies[Math.min(calls.length, replies.length - 1)]!;
    calls.push({
      args,
      env: options.env ?? {},
      stdin: fake.stdinChunks,
      stdinEnded: () => fake.child.stdin?.writableEnded === true,
    });
    queueMicrotask(() => {
      fake.writeStdout(reply);
      fake.close(0);
    });
    return fake.child;
  }) as unknown as typeof spawn;
  return { groupSpawnFn, calls };
}

function adapterWith(
  options: Partial<CodexAdapterOptions> = {},
): ProbedCodexAdapter {
  return new ProbedCodexAdapter({
    versions,
    clientVersion: '1.0.0',
    platform: 'darwin',
    ...options,
  });
}

function sentMethods(stdin: string[]): string[] {
  return stdin
    .join('')
    .split('\n')
    .filter(Boolean)
    .map((line) => (JSON.parse(line) as { method: string }).method);
}

/** The params of the one frame a one-shot sent for `method`. */
function paramsSentFor(stdin: string[], method: string): unknown {
  const frame = stdin
    .join('')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { method?: string; params?: unknown })
    .find((candidate) => candidate.method === method);
  expect(frame).toBeDefined();
  return frame?.params;
}

const USER_ORIGIN = {
  name: { type: 'user', file: '/Users/x/.codex/config.toml', profile: null },
  version: 'v1',
};

/** A `config/read` result whose USER config defines `linear`. */
const LINEAR_IN_USER_CONFIG = {
  config: { mcp_servers: { linear: { url: 'https://mcp.linear.app/mcp' } } },
  origins: { 'mcp_servers.linear.url': USER_ORIGIN },
};

/**
 * A group spawn that behaves like an app-server: it answers each request
 * frame written to its stdin, by method, as it arrives — so a dialogue whose
 * next frame depends on a reply is driven end to end through `runCommand`.
 */
function appServerSpawn(
  answer: (
    method: string,
    params: unknown,
  ) => { result: unknown } | { error: string },
): {
  groupSpawnFn: typeof spawn;
  calls: { args: readonly string[]; env: NodeJS.ProcessEnv; stdin: string[] }[];
} {
  const calls: {
    args: readonly string[];
    env: NodeJS.ProcessEnv;
    stdin: string[];
  }[] = [];
  const groupSpawnFn = ((
    _command: string,
    args: readonly string[],
    options: { env?: NodeJS.ProcessEnv },
  ) => {
    const fake = fakeGroupChild(9_200_000 + calls.length);
    calls.push({ args, env: options.env ?? {}, stdin: fake.stdinChunks });
    let pending = '';
    fake.child.stdin?.on('data', (chunk: Buffer) => {
      pending += chunk.toString();
      let at: number;
      while ((at = pending.indexOf('\n')) >= 0) {
        const frame = JSON.parse(pending.slice(0, at)) as {
          id?: number;
          method: string;
          params?: unknown;
        };
        pending = pending.slice(at + 1);
        if (frame.id === undefined) {
          continue;
        }
        const reply =
          frame.method === 'initialize'
            ? { result: {} }
            : answer(frame.method, frame.params);
        const line =
          'error' in reply
            ? { id: frame.id, error: { code: -32600, message: reply.error } }
            : { id: frame.id, result: reply.result };
        queueMicrotask(() => fake.writeStdout(`${JSON.stringify(line)}\n`));
      }
    });
    return fake.child;
  }) as unknown as typeof spawn;
  return { groupSpawnFn, calls };
}

describe('CodexAdapter config', () => {
  const config = adapterWith().getConfig();

  it('withholds codex’s credentials and account home from every other agent', () => {
    expect(config.auth.isolatedEnvKeys).toEqual(
      expect.arrayContaining(['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_HOME']),
    );
    // Only a credential the user exported comes back — never the home, which
    // is the run's own config directory's to decide.
    expect(config.auth.inheritedEnvKeys).toContain('OPENAI_API_KEY');
    expect(config.auth.inheritedEnvKeys).not.toContain('CODEX_HOME');
  });

  it('keeps a withheld command out of the / list beside its own loose rule', () => {
    const adapter = adapterWith();
    expect(adapter.reservesCommandName('Compact')).toBe(true);
    expect(adapter.reservesCommandName('always-approve')).toBe(false);
    const config = adapter.getConfig();
    vi.spyOn(adapter, 'getConfig').mockReturnValue({
      ...config,
      withheldCommands: [{ name: 'always-approve', reason: 'Geniro decides.' }],
    });
    expect(adapter.reservesCommandName('Always-Approve')).toBe(true);
  });

  it('tells a call its code mode made by the call id alone', () => {
    const adapter = adapterWith();
    expect(
      adapter.isCodeModeCall('exec-f95df645-5374-455b-96de-0d60c39550bb'),
    ).toBe(true);
    expect(adapter.isCodeModeCall('call_Xy12')).toBe(false);
  });

  it('never sizes a turn from the catalog, whose window codex does not enforce', async () => {
    // models.dev states gpt-6.1-sol at 1,050,000; codex enforces 475,000 by
    // default and 828,400 at `872k` (measured 2026-10-16).
    const adapter = adapterWith({
      prices: {
        priceOf: () => ({
          input: 1,
          output: 5,
          cacheRead: null,
          cacheWrite: null,
          tiers: [],
          contextTokens: 1_050_000,
        }),
      },
    });
    expect(adapter.catalogWindow('gpt-6.1-sol')).toBeNull();
    // codex's model names are its ids: nothing to resolve.
    expect(await adapter.resolveModel('gpt-6.1-sol', null)).toBe('gpt-6.1-sol');
  });

  it('recognises codex’s own usage-limit wording and when it resets', () => {
    const adapter = adapterWith();
    expect(
      adapter.failureFrom(
        "You've hit your usage limit. Upgrade to Pro or try again at 6:10 PM.",
      ),
    ).toEqual({ class: 'rate_limited', resetsAt: '6:10 PM' });
    expect(
      adapter.errorRecovery(
        'Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.',
      ),
    ).toBe('cli-login');
  });
});

describe('the turn', () => {
  it.each([
    ['a new thread', undefined, 'thread/start'],
    ['a resumed one', THREAD, 'thread/resume'],
  ])(
    'keeps the Apps out of %s even when codex cannot read its own config',
    (_which, resumeSessionId, method) => {
      const frames: {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
      }[] = [];
      const driver = adapterWith().driver({
        prompt: 'x',
        cwd: '/repo',
        mcpDisabled: ['codex_apps'],
        ...(resumeSessionId === undefined ? {} : { resumeSessionId }),
      });
      driver.onStdinReady?.({
        write: (payload) => {
          frames.push(JSON.parse(payload) as (typeof frames)[number]);
          return true;
        },
        emit: () => undefined,
      });
      const read = frames.find((frame) => frame.method === 'config/read')!;

      const events = driver.onMessage({
        id: read.id,
        error: { code: -32603, message: 'boom' },
      });

      expect(
        frames.find((frame) => frame.method === method)?.params?.config,
      ).toMatchObject({ 'features.apps': false });
      expect(events).toEqual([]);
    },
  );

  it('spawns the app-server, with the compaction threshold as the one flag', () => {
    const adapter = adapterWith();
    expect(adapter.args({ prompt: 'x', cwd: '/repo' })).toEqual(['app-server']);
    expect(
      adapter.args({
        prompt: 'x',
        cwd: '/repo',
        autoCompact: { percent: 80, windowTokens: 258_400 },
      }),
    ).toEqual(['app-server', '-c', 'model_auto_compact_token_limit=206720']);
  });

  it('raises the context window with a spawn override when the turn picks one', () => {
    const adapter = adapterWith();
    expect(
      adapter.args({ prompt: 'x', cwd: '/repo', contextWindow: '872k' }),
    ).toEqual(['app-server', '-c', 'model_context_window=872000']);
    // A value no reader can place sends nothing rather than a guess.
    expect(
      adapter.args({ prompt: 'x', cwd: '/repo', contextWindow: 'huge' }),
    ).toEqual(['app-server']);
  });

  it('lists a model’s default and maximum windows from the profile’s own catalog', async () => {
    const home = mkdtempSync(join(tmpdir(), 'codex-home-'));
    onTestFinished(() => rmSync(home, { recursive: true, force: true }));
    const profile = join(home, 'profile');
    mkdirSync(profile);
    writeFileSync(
      join(profile, 'models_cache.json'),
      JSON.stringify({
        models: [
          {
            slug: 'gpt-6.1-sol',
            context_window: 272000,
            max_context_window: 872000,
          },
          {
            slug: 'gpt-5.5',
            context_window: 272000,
            max_context_window: 272000,
          },
        ],
      }),
    );
    const adapter = adapterWith({ homeDir: home });
    const listing = await adapter.listModelContextWindows('gpt-6.1-sol', {
      configDir: profile,
    });
    expect(listing.windows).toEqual([
      { id: '272k', label: '272k' },
      { id: '872k', label: '872k' },
    ]);
    expect(
      (await adapter.listModelContextWindows('gpt-5.5', { configDir: profile }))
        .unavailableKind,
    ).toBe('fixed-window');
    // No profile catalog and no default-home catalog: unreadable, not empty.
    expect(
      (await adapter.listModelContextWindows('gpt-6.1-sol')).unavailableKind,
    ).toBe('unreadable');
  });

  it('points codex at the run’s config directory', () => {
    const adapter = adapterWith();
    expect(
      adapter.env({
        prompt: 'x',
        cwd: '/repo',
        configDir: '/Users/x/.codex-work',
      }),
    ).toMatchObject({ CODEX_HOME: '/Users/x/.codex-work' });
  });

  it('adds geniro’s MCP endpoint beside the user’s servers, token in a header', () => {
    const adapter = adapterWith();
    const driver = adapter.driver({
      prompt: 'x',
      cwd: '/repo',
      mcpEndpoint: {
        url: 'http://127.0.0.1:47615/v1/mcp/run/node',
        token: 'call-token',
        serverName: 'geniro-0123abcd',
      },
    });
    const written: string[] = [];
    driver.onStdinReady?.({
      write: (payload) => {
        written.push(payload);
        return true;
      },
      emit: () => undefined,
    });
    const start = written
      .map(
        (line) =>
          JSON.parse(line) as {
            method?: string;
            params?: Record<string, unknown>;
          },
      )
      .find((frame) => frame.method === 'thread/start');
    expect(start?.params?.config).toEqual({
      'mcp_servers.geniro-0123abcd': {
        url: 'http://127.0.0.1:47615/v1/mcp/run/node',
        http_headers: { Authorization: 'Bearer call-token' },
        tool_timeout_sec: 86_400,
      },
      'tools.experimental_request_user_input.enabled': false,
    });
  });

  it('switches the CLI’s own memories off in the thread config only for a run that switches native memory off, endpoint or not', () => {
    const threadConfig = (input: AgentTurnInput): unknown => {
      const written: string[] = [];
      adapterWith()
        .driver(input)
        .onStdinReady?.({
          write: (payload) => {
            written.push(payload);
            return true;
          },
          emit: () => undefined,
        });
      return written
        .map(
          (line) =>
            JSON.parse(line) as {
              method?: string;
              params?: Record<string, unknown>;
            },
        )
        .find((frame) => frame.method === 'thread/start')?.params?.config;
    };
    const endpoint = {
      url: 'http://127.0.0.1:47615/v1/mcp/run/node',
      token: 'call-token',
      serverName: 'geniro-0123abcd',
    };

    expect(threadConfig({ prompt: 'x', cwd: '/repo' })).not.toHaveProperty(
      'features.memories',
    );
    expect(
      threadConfig({ prompt: 'x', cwd: '/repo', nativeMemoryOff: true }),
    ).toMatchObject({ 'features.memories': false });
    expect(
      threadConfig({
        prompt: 'x',
        cwd: '/repo',
        nativeMemoryOff: true,
        mcpEndpoint: endpoint,
      }),
    ).toMatchObject({
      'features.memories': false,
      'mcp_servers.geniro-0123abcd': { url: endpoint.url },
    });
  });

  it('switches codex’s own question tools off in every thread it opens or resumes, so a question goes through geniro’s card', () => {
    const threadFrames = (input: AgentTurnInput): Record<string, unknown>[] => {
      const written: string[] = [];
      adapterWith()
        .driver(input)
        .onStdinReady?.({
          write: (payload) => {
            written.push(payload);
            return true;
          },
          emit: () => undefined,
        });
      return written
        .map(
          (line) =>
            JSON.parse(line) as {
              method?: string;
              params?: Record<string, unknown>;
            },
        )
        .filter(
          (frame) =>
            frame.method === 'thread/start' || frame.method === 'thread/resume',
        )
        .map((frame) => frame.params ?? {});
    };
    const endpoint = {
      url: 'http://127.0.0.1:47615/v1/mcp/run/node',
      token: 'call-token',
      serverName: 'geniro-0123abcd',
    };

    for (const input of [
      { prompt: 'x', cwd: '/repo' },
      { prompt: 'x', cwd: '/repo', mcpEndpoint: endpoint },
      { prompt: 'x', cwd: '/repo', readOnly: true },
      { prompt: 'x', cwd: '/repo', resumeSessionId: 'thread-1' },
    ]) {
      const frames = threadFrames(input);
      expect(frames).toHaveLength(1);
      expect(frames[0]?.config).toMatchObject({
        'tools.experimental_request_user_input.enabled': false,
      });
    }
  });

  it('takes the shell away and runs read-only, outside plan mode, for a read-only turn', () => {
    const startFrame = (
      input: AgentTurnInput,
    ): Record<string, unknown> | undefined => {
      const written: string[] = [];
      adapterWith()
        .driver(input)
        .onStdinReady?.({
          write: (payload) => {
            written.push(payload);
            return true;
          },
          emit: () => undefined,
        });
      return written
        .map(
          (line) =>
            JSON.parse(line) as {
              method?: string;
              params?: Record<string, unknown>;
            },
        )
        .find((frame) => frame.method === 'thread/start')?.params;
    };

    const reading = startFrame({ prompt: 'x', cwd: '/repo', readOnly: true });
    expect(reading?.config).toMatchObject({ 'features.shell_tool': false });
    expect(reading).toMatchObject({
      approvalPolicy: 'untrusted',
      sandbox: 'read-only',
    });

    const open = startFrame({ prompt: 'x', cwd: '/repo' });
    expect(open?.config).not.toHaveProperty('features.shell_tool');
    expect(open).toMatchObject({ approvalPolicy: 'never' });
  });

  it('tells the agent about the call tools only when they are registered', () => {
    const instructionsFor = (input: AgentTurnInput): string => {
      const written: string[] = [];
      adapterWith()
        .driver(input)
        .onStdinReady?.({
          write: (payload) => {
            written.push(payload);
            return true;
          },
          emit: () => undefined,
        });
      const start = written
        .map(
          (line) =>
            JSON.parse(line) as {
              method?: string;
              params?: { developerInstructions?: string };
            },
        )
        .find((frame) => frame.method === 'thread/start');
      return start?.params?.developerInstructions ?? '';
    };
    const input: AgentTurnInput = {
      prompt: 'x',
      cwd: '/repo',
      systemPrompt: 'ROLE: review the parser',
      callSurfacePrompt: 'MAY CALL: researcher',
    };
    const granted = instructionsFor({
      ...input,
      mcpEndpoint: {
        url: 'http://127.0.0.1:47615/v1/mcp/run/node',
        token: 'call-token',
        serverName: 'geniro-0123abcd',
      },
    });
    expect(granted).toContain('ROLE: review the parser');
    expect(granted).toContain('MAY CALL: researcher');
    const withheld = instructionsFor(input);
    expect(withheld).toContain('ROLE: review the parser');
    expect(withheld).not.toContain('MAY CALL: researcher');
    // The thread's own instructions are where codex hears that its turn is
    // not held for sub-agents — the one CLI told to wait rather than end.
    expect(withheld).toContain(
      adapterWith().getConfig().backgroundWork.agentNote!,
    );
  });

  it('hands a conversation to the terminal as `codex -m <model> resume <id>`', () => {
    const adapter = adapterWith();
    expect(
      adapter.handoffTarget({
        sessionId: THREAD,
        model: 'gpt-5.5',
        configDir: '/Users/x/.codex-work',
      }),
    ).toEqual({
      ok: true,
      kind: 'command',
      command: 'codex',
      args: ['-m', 'gpt-5.5', 'resume', THREAD],
      env: { CODEX_HOME: '/Users/x/.codex-work' },
    });
    expect(
      adapter.handoffTarget({ sessionId: 'not-a-thread', model: null }),
    ).toEqual({ ok: false, reason: 'no-session' });
  });

  it('hands over a COPY while geniro’s own process still holds the thread', () => {
    // codex lets one process hold a thread: a terminal's `resume` would be
    // refused while the kept app-server has it, and `fork` is not.
    expect(
      adapterWith().handoffTarget({
        sessionId: THREAD,
        model: 'gpt-5.5',
        held: true,
      }),
    ).toMatchObject({ ok: true, args: ['-m', 'gpt-5.5', 'fork', THREAD] });
  });
});

describe('script shell refusal and permission rules', () => {
  it('refuses no script shell command under auto', () => {
    expect(adapterWith().scriptShellRefusal('auto')).toBeNull();
  });

  it.each(['ask', 'acceptEdits', 'plan', 'autoReview'] as const)(
    'refuses a script shell command under %s, where codex runs its own sandbox',
    (mode) => {
      expect(adapterWith().scriptShellRefusal(mode)).toBe(
        CODEX_SCRIPT_SHELL_REFUSAL,
      );
    },
  );

  it('reads no rule list of codex, and says why', async () => {
    await expect(
      adapterWith().readScriptPermissionRules({
        cwd: '/work/app',
        configDir: null,
      }),
    ).resolves.toEqual({
      unavailableReason: CODEX_SCRIPT_PERMISSION_RULES_REASON,
    });
  });
});

describe('the gateway servers of a turn', () => {
  const endpoint = {
    url: 'http://127.0.0.1:47615/v1/mcp/run/node',
    token: 'call-token',
    serverName: 'geniro-0123abcd',
  };
  const linear = {
    serverName: 'geniro_linear',
    url: 'http://127.0.0.1:47615/v1/mcp/run/node/servers/geniro_linear',
    token: 'gw-linear',
  };
  const github = {
    serverName: 'geniro_github',
    url: 'http://127.0.0.1:47615/v1/mcp/run/node/servers/geniro_github',
    token: 'gw-github',
    toolTimeoutMs: 120_000,
  };

  function threadStartConfig(input: AgentTurnInput): Record<string, unknown> {
    const written: string[] = [];
    adapterWith()
      .driver(input)
      .onStdinReady?.({
        write: (payload) => {
          written.push(payload);
          return true;
        },
        emit: () => undefined,
      });
    const start = written
      .map(
        (line) =>
          JSON.parse(line) as {
            method?: string;
            params?: Record<string, unknown>;
          },
      )
      .find((frame) => frame.method === 'thread/start');
    return (start?.params?.config ?? {}) as Record<string, unknown>;
  }

  it('adds each gateway server beside the endpoint, with its own URL, token and tool timeout', () => {
    const config = threadStartConfig({
      prompt: 'x',
      cwd: '/repo',
      mcpEndpoint: endpoint,
      mcpGateway: [linear, github],
    });

    expect(config).toMatchObject({
      'mcp_servers.geniro-0123abcd': {
        url: endpoint.url,
        http_headers: { Authorization: 'Bearer call-token' },
      },
    });
    expect(config['mcp_servers.geniro_linear']).toEqual({
      url: linear.url,
      http_headers: { Authorization: 'Bearer gw-linear' },
      tool_timeout_sec: 86_400,
    });
    expect(config['mcp_servers.geniro_github']).toEqual({
      url: github.url,
      http_headers: { Authorization: 'Bearer gw-github' },
      tool_timeout_sec: 120,
    });
  });

  it('lands a moved copy’s switch-off on that copy’s own key, and leaves the gateway server of the same name on', () => {
    const config = threadStartConfig({
      prompt: 'x',
      cwd: '/repo',
      mcpEndpoint: endpoint,
      mcpGateway: [linear],
    });
    // The switch a moved copy gets is read off codex's own config, the way the
    // turn's config_read answer carries it, and rides the thread's config last.
    const switched = codexTurnMcpOverrides(LINEAR_IN_USER_CONFIG, ['linear']);
    const turn = { ...config, ...switched.config };

    expect(turn).toMatchObject({ 'mcp_servers.linear.enabled': false });
    expect(turn['mcp_servers.geniro_linear']).toEqual({
      url: linear.url,
      http_headers: { Authorization: 'Bearer gw-linear' },
      tool_timeout_sec: 86_400,
    });
  });
});

describe('listings', () => {
  const MODELS = {
    data: [
      {
        id: 'gpt-5.5',
        displayName: 'GPT-5.5',
        supportedReasoningEfforts: [
          { reasoningEffort: 'low' },
          { reasoningEffort: 'high' },
        ],
      },
    ],
  };

  it('lists models from a one-shot model/list under the run’s profile', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered(MODELS));
    const adapter = adapterWith({ groupSpawnFn });
    await expect(
      adapter.listModels({ configDir: '/Users/x/.codex-work' }),
    ).resolves.toEqual([{ id: 'gpt-5.5', label: 'GPT-5.5', source: 'cli' }]);
    expect(calls[0]?.args).toEqual(['app-server']);
    expect(calls[0]?.env.CODEX_HOME).toBe('/Users/x/.codex-work');
    expect(sentMethods(calls[0]!.stdin)).toEqual([
      'initialize',
      'initialized',
      'model/list',
    ]);
  });

  it('narrows the efforts to what one model accepts, and asks codex once', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered(MODELS));
    const adapter = adapterWith({ groupSpawnFn });
    await expect(adapter.listModelEfforts('gpt-5.5')).resolves.toEqual({
      efforts: [
        { id: 'low', label: 'low' },
        { id: 'high', label: 'high' },
      ],
      unavailableReason: null,
      exact: true,
    });
    const superset = await adapter.listModelEfforts('unknown-model');
    expect(superset.exact).toBe(false);
    expect(superset.efforts.map((effort) => effort.id)).toContain('ultra');
    expect(calls).toHaveLength(1);
  });

  it('asks codex for the model list even when an effort question holds one', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered(MODELS),
      answered({ data: [{ id: 'gpt-next', displayName: 'GPT Next' }] }),
    ]);
    const adapter = adapterWith({ groupSpawnFn });
    await adapter.listModelEfforts('gpt-5.5');

    await expect(adapter.listModels({ configDir: null })).resolves.toEqual([
      { id: 'gpt-next', label: 'GPT Next', source: 'cli' },
    ]);
    expect(calls).toHaveLength(2);
  });

  it('offers the speed tiers one model states, under the profile asked about', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({
        data: [
          {
            id: 'gpt-6.1-sol',
            displayName: 'GPT-6.1-Sol',
            isDefault: true,
            serviceTiers: [
              {
                id: 'priority',
                name: 'Fast',
                description: '2x speed, increased usage',
              },
            ],
          },
          { id: 'gpt-5.5', displayName: 'GPT-5.5', serviceTiers: [] },
        ],
      }),
    );
    const adapter = adapterWith({ groupSpawnFn });
    const options = { configDir: '/Users/x/.codex-work' };

    const fast = await adapter.listModelParameters('gpt-6.1-sol', options);
    expect(fast.parameters[0]).toMatchObject({
      id: 'service_tier',
      label: 'Fast mode',
    });
    expect(calls[0]?.env.CODEX_HOME).toBe('/Users/x/.codex-work');
    await expect(
      adapter.listModelParameters('gpt-5.5', options),
    ).resolves.toMatchObject({ parameters: [], exact: true });
    await expect(
      adapter.listModelParameters(null, options),
    ).resolves.toMatchObject({ parameters: [{ id: 'service_tier' }] });
  });

  it('asks codex for no settings of a local model', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered(MODELS));
    await expect(
      adapterWith({ groupSpawnFn }).listModelParameters('ollama/llama4'),
    ).resolves.toMatchObject({ parameters: [] });
    expect(calls).toHaveLength(0);
  });

  it('does not cache an empty model list, so a listing after the wait asks codex again', async () => {
    // An empty answer is a failure to ask, not "this account has no models".
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered({ data: [] }),
      answered(MODELS),
    ]);
    const adapter = adapterWith({ groupSpawnFn });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await expect(adapter.listModels({ configDir: null })).resolves.toEqual(
        [],
      );
      vi.setSystemTime(Date.now() + 30_000);
      await expect(adapter.listModels({ configDir: null })).resolves.toEqual([
        { id: 'gpt-5.5', label: 'GPT-5.5', source: 'cli' },
      ]);
    } finally {
      vi.useRealTimers();
    }
    expect(calls).toHaveLength(2);
  });

  it('does not file a model listing that was still running when the account changed', async () => {
    // A sign-in or sign-out geniro ran (`CacheResetService.forgetAgent`) makes
    // an ask already in flight one taken under the OLD credentials: the caller
    // that is waiting still gets its answer, but the next listing must ask
    // again instead of serving the previous account's models from the cache.
    const children: ReturnType<typeof fakeGroupChild>[] = [];
    const groupSpawnFn = (() => {
      // Pids past the kernel's range, so the group reap on settle signals
      // nothing real on the machine running the suite.
      const fake = fakeGroupChild(9_100_000 + children.length);
      children.push(fake);
      return fake.child;
    }) as unknown as typeof spawn;
    const spawned = async (count: number): Promise<void> => {
      while (children.length < count) {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    };
    const adapter = adapterWith({ groupSpawnFn });

    const before = adapter.listModels({ configDir: null });
    await spawned(1);
    adapter.forgetAccountCaches();
    children[0]!.writeStdout(answered(MODELS));
    children[0]!.close(0);
    await expect(before).resolves.toEqual([
      { id: 'gpt-5.5', label: 'GPT-5.5', source: 'cli' },
    ]);

    const after = adapter.listModels({ configDir: null });
    await spawned(2);
    children[1]!.writeStdout(answered(MODELS));
    children[1]!.close(0);
    await after;
    expect(children).toHaveLength(2);
  });

  it('lists the skills codex reports, leaving out one that is switched off', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({
        data: [
          {
            cwd: '/somewhere',
            skills: [
              { name: 'review', description: 'Review a diff', enabled: true },
              { name: 'deploy', description: 'Ship it', enabled: false },
              { name: 'lint' },
              { description: 'has no name' },
            ],
          },
        ],
      }),
    );
    await expect(
      adapterWith({ groupSpawnFn }).listReportedCommands(),
    ).resolves.toEqual([
      { name: 'review', description: 'Review a diff' },
      { name: 'lint', description: null },
    ]);
    expect(sentMethods(calls[0]!.stdin)).toContain('skills/list');
  });

  it('reads a wider page when searching, matches locally, and says when more exist than were read', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({
        data: [
          { id: 'a', name: 'Fix the parser', cwd: '/repo', updatedAt: 10 },
          { id: 'b', name: 'Write docs', cwd: '/repo', updatedAt: 9 },
        ],
        nextCursor: 'more',
      }),
    );
    const listing = await adapterWith({ groupSpawnFn }).listSessions({
      cwd: '/repo',
      configDir: null,
      limit: 20,
      query: 'parser',
    });
    expect(listing.sessions.map((session) => session.id)).toEqual(['a']);
    // The query is matched here rather than by codex, so the page it is matched
    // over is wider than the rows returned.
    expect(paramsSentFor(calls[0]!.stdin, 'thread/list')).toEqual({
      limit: CODEX_SESSION_SEARCH_PAGE,
      cwd: '/repo',
    });
    expect(listing.partialReason).toBe(
      `only the ${CODEX_SESSION_SEARCH_PAGE} most recent conversations were read`,
    );
  });

  it('reads only the rows asked for when it is not searching', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({
        data: [
          { id: 'a', name: 'Fix the parser', cwd: '/repo', updatedAt: 10 },
        ],
        nextCursor: 'more',
      }),
    );
    const listing = await adapterWith({ groupSpawnFn }).listSessions({
      cwd: '/repo',
      configDir: null,
      limit: 20,
      query: null,
    });
    expect(paramsSentFor(calls[0]!.stdin, 'thread/list')).toEqual({
      limit: 20,
      cwd: '/repo',
    });
    expect(listing.partialReason).toBe(
      'only the 20 most recent conversations were read',
    );
  });

  it('lists every MCP server codex loads, by asking an ephemeral thread', async () => {
    const { groupSpawnFn, calls } = appServerSpawn((method) => {
      switch (method) {
        case 'config/read':
          return {
            result: {
              config: { mcp_servers: { fs: { command: 'npx' } } },
              origins: { 'mcp_servers.fs.command': USER_ORIGIN },
            },
          };
        case 'thread/start':
          return { result: { thread: { id: 'T-list' } } };
        case 'mcpServerStatus/list':
          return {
            result: {
              data: [
                {
                  name: 'fs',
                  runtimeStatus: 'connected',
                  pluginId: null,
                  httpOrigin: null,
                  tools: { read: {}, write: {} },
                  toolsError: null,
                  authStatus: 'unsupported',
                },
                {
                  name: 'codex_apps',
                  runtimeStatus: 'connected',
                  pluginId: null,
                  httpOrigin: 'https://chatgpt.com',
                  tools: { a: {} },
                  toolsError: null,
                  authStatus: 'bearerToken',
                },
              ],
              nextCursor: null,
            },
          };
        default:
          return { result: {} };
      }
    });
    const listing = await adapterWith({ groupSpawnFn }).listMcpServers({
      cwd: '/repo',
      configDir: '/Users/x/.codex-work',
    });
    expect(calls[0]?.args).toEqual(['app-server']);
    expect(calls[0]?.env.CODEX_HOME).toBe('/Users/x/.codex-work');
    // The status question names the thread the reply to `thread/start` opened
    // — it can only have been written in answer to that reply.
    expect(
      paramsSentFor(calls[0]!.stdin, 'mcpServerStatus/list'),
    ).toMatchObject({ threadId: 'T-list' });
    expect(listing).toMatchObject({
      ok: true,
      servers: [
        {
          name: 'fs',
          status: 'connected',
          toolCount: 2,
          toggleUnavailableReason: null,
        },
        {
          name: 'codex_apps',
          status: 'connected',
          toolCount: 1,
          toggleUnavailableReason: null,
          signInUnavailableReason: CODEX_BUILTIN_SIGN_IN_REASON,
        },
      ],
    });
  });

  it('keeps the Apps off for every agent out of the listing, which starts what it lists', async () => {
    const { groupSpawnFn, calls } = appServerSpawn((method) =>
      method === 'thread/start'
        ? { result: { thread: { id: 'T-list' } } }
        : method === 'mcpServerStatus/list'
          ? { result: { data: [], nextCursor: null } }
          : { result: {} },
    );
    await adapterWith({ groupSpawnFn }).listMcpServers({
      cwd: '/repo',
      accountsOff: { all: false, names: ['codex_apps'] },
    });
    expect(paramsSentFor(calls[0]!.stdin, 'thread/start')).toMatchObject({
      config: { 'features.apps': false },
    });
  });

  it('says why when codex will not open the thread it lists from', async () => {
    const { groupSpawnFn } = appServerSpawn((method) =>
      method === 'thread/start'
        ? { error: 'workspace not trusted' }
        : { result: {} },
    );
    await expect(
      adapterWith({ groupSpawnFn }).listMcpServers({ cwd: '/repo' }),
    ).resolves.toEqual({
      ok: false,
      reason:
        'Codex could not open a thread to list from: workspace not trusted',
    });
  });

  it('reads one server’s health by the same ask, narrowed to its name', async () => {
    const { groupSpawnFn, calls } = appServerSpawn((method) => {
      if (method === 'thread/start') {
        return { result: { thread: { id: 'T-one' } } };
      }
      if (method === 'mcpServerStatus/list') {
        return {
          result: {
            data: [
              {
                name: 'linear',
                runtimeStatus: 'authenticationRequired',
                tools: {},
                authStatus: 'notLoggedIn',
              },
            ],
            nextCursor: null,
          },
        };
      }
      return { result: {} };
    });
    await expect(
      adapterWith({ groupSpawnFn }).readMcpServerHealth({
        cwd: '/repo',
        server: 'linear',
      }),
    ).resolves.toEqual({ status: 'needs_auth', detail: null });
    expect(
      paramsSentFor(calls[0]!.stdin, 'mcpServerStatus/list'),
    ).toMatchObject({ serverName: 'linear' });
  });
});

describe('switching an MCP server', () => {
  it('asks codex to write its own config', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered(LINEAR_IN_USER_CONFIG),
      answered({
        status: 'ok',
        version: 'v2',
        filePath: '/Users/x/.codex/config.toml',
      }),
    ]);
    await adapterWith({ groupSpawnFn }).setMcpServerEnabled(
      '/repo',
      'linear',
      false,
      { configDir: '/Users/x/.codex-work' },
    );
    // The switch is per PROFILE: written anywhere but the profile the panel
    // listed, it would edit another account's config and change nothing here.
    expect(calls[1]?.env.CODEX_HOME).toBe('/Users/x/.codex-work');
    // Where the server is defined is asked first, in the folder.
    expect(paramsSentFor(calls[0]!.stdin, 'config/read')).toEqual({
      cwd: '/repo',
    });
    const request = calls[1]!.stdin
      .join('')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { method: string; params: unknown })
      .find((frame) => frame.method === 'config/value/write');
    expect(request?.params).toEqual({
      keyPath: 'mcp_servers.linear.enabled',
      value: false,
      mergeStrategy: 'upsert',
    });
  });

  it('surfaces codex’s refusal instead of reporting success', async () => {
    const { groupSpawnFn } = oneshotSpawn([
      answered(LINEAR_IN_USER_CONFIG),
      '{"id":1,"result":{}}\n{"id":2,"error":{"code":-32600,"message":"config is read-only"}}\n',
    ]);
    await expect(
      adapterWith({ groupSpawnFn }).setMcpServerEnabled(
        '/repo',
        'linear',
        true,
      ),
    ).rejects.toThrow('config is read-only');
  });

  it('names Codex when it does not say where a server is defined, and toggles nothing', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      '{"id":1,"result":{}}\n{"id":2,"error":{"code":-32600,"message":"config unreadable"}}\n',
    );
    await expect(
      adapterWith({ groupSpawnFn }).setMcpServerEnabled(
        '/repo',
        'linear',
        true,
      ),
    ).rejects.toThrow(
      'Codex did not say where "linear" is defined, so it was left as it is: config unreadable',
    );
    expect(sentMethods(calls[0]!.stdin)).not.toContain('config/value/write');
  });

  it('refuses a name its config key could not address, before spawning', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered({}));
    await expect(
      adapterWith({ groupSpawnFn }).setMcpServerEnabled('/repo', 'a.b', true),
    ).rejects.toThrow('ambiguous');
    expect(calls).toHaveLength(0);
  });

  it('refuses a server codex’s user config does not define, and writes nothing', async () => {
    // A plugin's, a project's or a built-in server would only gain a stray
    // `[mcp_servers.<name>]` table — and go on loading.
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({ config: { mcp_servers: {} }, origins: {} }),
    );
    await expect(
      adapterWith({ groupSpawnFn }).setMcpServerEnabled(
        '/repo',
        'other_builtin',
        false,
      ),
    ).rejects.toThrow('is not defined in Codex');
    expect(calls).toHaveLength(1);
    expect(sentMethods(calls[0]!.stdin)).not.toContain('config/value/write');
  });

  it.each([false, true])(
    'switches the built-in Apps server through codex’s features.apps flag (%s)',
    async (enabled) => {
      const { groupSpawnFn, calls } = oneshotSpawn([
        answered({ config: { mcp_servers: {} }, origins: {} }),
        answered({ status: 'ok' }),
      ]);
      await adapterWith({ groupSpawnFn }).setMcpServerEnabled(
        '/repo',
        'codex_apps',
        enabled,
      );
      expect(paramsSentFor(calls[1]!.stdin, 'config/value/write')).toEqual({
        keyPath: 'features.apps',
        value: enabled,
        mergeStrategy: 'upsert',
      });
    },
  );

  it('refuses the Apps switch where a project sets features.apps, and writes nothing', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({
        config: { mcp_servers: {}, features: { apps: true } },
        origins: {
          'features.apps': {
            name: { type: 'project', dotCodexFolder: '/repo/.codex' },
            version: 'v',
          },
        },
      }),
    );
    await expect(
      adapterWith({ groupSpawnFn }).setMcpServerEnabled(
        '/repo',
        'codex_apps',
        false,
      ),
    ).rejects.toThrow(CODEX_APPS_PROJECT_TOGGLE_REASON);
    expect(calls).toHaveLength(1);
    expect(sentMethods(calls[0]!.stdin)).not.toContain('config/value/write');
  });

  it('registers its app-server for shutdown, like every other one-shot', async () => {
    // Handed no `onSpawn`, the switch's own child must still be reapable.
    const { groupSpawnFn } = oneshotSpawn([
      answered(LINEAR_IN_USER_CONFIG),
      answered({ status: 'ok' }),
    ]);
    const registered: string[] = [];
    const processes = {
      register: (key: string) => void registered.push(key),
    } as unknown as ProcessRegistry;
    await adapterWith({ groupSpawnFn, processes }).setMcpServerEnabled(
      '/repo',
      'linear',
      true,
    );
    expect(registered).toEqual([
      expect.stringMatching(/^codex-app-server:/),
      expect.stringMatching(/^codex-app-server:/),
    ]);
  });
});

/** A `config/read {includeLayers}` result whose USER layer holds `servers`. */
function userLayer(
  servers: Record<string, unknown>,
  version = 'sha256:v1',
): unknown {
  return {
    // The EFFECTIVE config carries defaults and a plugin's server the user
    // never wrote — none of which the editor may show or write back.
    config: {
      mcp_servers: {
        ...Object.fromEntries(
          Object.entries(servers).map(([name, entry]) => [
            name,
            { ...(entry as object), environment_id: 'local', enabled: true },
          ]),
        ),
        plugin_server: { command: 'from-a-plugin' },
      },
    },
    origins: {},
    layers: [
      {
        name: {
          type: 'user',
          file: '/Users/x/.codex-work/config.toml',
          profile: null,
        },
        version,
        config: { model: 'gpt-5.5', mcp_servers: servers },
        disabledReason: null,
      },
      {
        name: { type: 'system', file: '/etc/codex/config.toml' },
        version: 'sha256:system',
        config: {},
        disabledReason: null,
      },
    ],
  };
}

/** An `execFile` double for `codex mcp add`, recording what it was run with. */
function fakeExecFile(output: string): {
  execFileFn: NonNullable<CodexAdapterOptions['execFileFn']>;
  calls: { args: readonly string[]; env: NodeJS.ProcessEnv }[];
} {
  const calls: { args: readonly string[]; env: NodeJS.ProcessEnv }[] = [];
  const execFileFn = ((
    _command: string,
    args: readonly string[],
    options: { env?: NodeJS.ProcessEnv },
    callback: (err: Error | null, stdout: string, stderr: string) => void,
  ) => {
    calls.push({ args, env: options.env ?? {} });
    queueMicrotask(() => callback(null, output, ''));
    return { pid: 4343, on: () => undefined, once: () => undefined };
  }) as unknown as NonNullable<CodexAdapterOptions['execFileFn']>;
  return { execFileFn, calls };
}

describe('codex’s sandbox on this machine', () => {
  const REFUSED =
    'bwrap: No permissions to create a new namespace, likely because the kernel does not allow non-privileged user namespaces.';

  it('is asked on Linux without a model, and a refusal marks every mode that needs it, with the way out', async () => {
    const { execFileFn, calls } = fakeExecFile(REFUSED);
    const adapter = adapterWith({ execFileFn, platform: 'linux' });

    expect(adapter.approvalProbe()?.modes[0]).toMatchObject({
      status: 'unknown',
      requiresPass: false,
    });
    await vi.waitFor(() =>
      expect(adapter.approvalProbe()).toMatchObject({
        modes: ['ask', 'acceptEdits', 'plan'].map((mode) => ({
          mode,
          status: 'fail',
          requiresPass: true,
        })),
        reason: expect.stringContaining('AppArmor'),
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args.slice(0, 2)).toEqual(['sandbox', '--']);
    expect(
      adapter.resolveApprovalMode('ask', adapter.currentApprovalSupport()),
    ).toEqual({ mode: 'ask', degradeReason: null });
  });

  it('keeps every mode where the sandbox starts, where codex cannot say, and on a Mac', async () => {
    const statusOf = async (output: string) => {
      const adapter = adapterWith({
        execFileFn: fakeExecFile(output).execFileFn,
        platform: 'linux',
      });
      adapter.approvalProbe();
      await vi.waitFor(() =>
        expect(adapter.approvalProbe()?.probedAt).not.toBeNull(),
      );
      return adapter.approvalProbe()?.modes[0];
    };

    expect(await statusOf('geniro-sandbox-works\n')).toEqual({
      mode: 'ask',
      status: 'pass',
      requiresPass: false,
    });
    expect(await statusOf('error: unrecognized subcommand')).toEqual({
      mode: 'ask',
      status: 'unknown',
      requiresPass: false,
    });
    expect(adapterWith({ platform: 'darwin' }).approvalProbe()).toBeNull();
  });
});

const PROFILE = '/Users/x/.codex-work';
const STDIO_SPEC = {
  name: 'geniro-probe',
  transport: 'stdio' as const,
  command: 'npx',
  args: ['-y', '@acme/mcp'],
  env: { ACME_TOKEN: 'secret-value-123' },
  url: null,
  headers: {},
};

describe('editing the MCP servers', () => {
  it('reads the USER layer’s table under the profile — never the effective config', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered(userLayer({ linear: { url: 'https://mcp.linear.app/mcp' } })),
    );
    await expect(
      adapterWith({ groupSpawnFn }).readMcpConfigDocument({
        configDir: PROFILE,
      }),
    ).resolves.toEqual({
      servers: { linear: { url: 'https://mcp.linear.app/mcp' } },
      path: '/Users/x/.codex-work/config.toml',
      version: 'sha256:v1',
      unavailableReason: null,
    });
    expect(paramsSentFor(calls[0]!.stdin, 'config/read')).toEqual({
      includeLayers: true,
    });
    expect(calls[0]?.env.CODEX_HOME).toBe(PROFILE);
  });

  it('says why when codex refuses the read, rather than answering no servers', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      '{"id":1,"result":{}}\n{"id":2,"error":{"code":-32600,"message":"bad toml"}}\n',
    );
    await expect(
      adapterWith({ groupSpawnFn }).readMcpConfigDocument({ configDir: null }),
    ).resolves.toEqual({
      servers: null,
      path: null,
      version: null,
      unavailableReason: 'Codex refused to read its config: bad toml',
    });
  });

  it('lists the profile’s config.toml as unreadable when codex refuses to read it', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      '{"id":1,"result":{}}\n{"id":2,"error":{"code":-32600,"message":"bad toml"}}\n',
    );
    await expect(
      adapterWith({ groupSpawnFn }).readMcpServerSources({
        configDir: PROFILE,
        folders: [],
      }),
    ).resolves.toEqual({
      sources: [],
      unavailableReason: null,
      unreadable: [
        {
          file: '/Users/x/.codex-work/config.toml',
          reason: 'Codex refused to read it (bad toml)',
        },
      ],
    });
  });

  it('replaces the whole table through codex’s own writer, at the version it read', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered(userLayer({ linear: { url: 'https://mcp.linear.app/mcp' } })),
      answered({ status: 'ok', version: 'sha256:v2' }),
    ]);
    await expect(
      adapterWith({ groupSpawnFn }).writeMcpConfigDocument({
        configDir: PROFILE,
        servers: { other: { command: 'true' } },
        expectedVersion: 'sha256:v1',
      }),
    ).resolves.toEqual({ ok: true, changed: true });
    expect(paramsSentFor(calls[1]!.stdin, 'config/batchWrite')).toEqual({
      edits: [
        {
          keyPath: 'mcp_servers',
          value: { other: { command: 'true' } },
          mergeStrategy: 'replace',
        },
      ],
      expectedVersion: 'sha256:v1',
    });
    expect(calls[1]?.env.CODEX_HOME).toBe(PROFILE);
  });

  it('refuses a document that moved since the editor read it, and writes nothing', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered(userLayer({}, 'sha256:v9')),
    );
    await expect(
      adapterWith({ groupSpawnFn }).writeMcpConfigDocument({
        configDir: null,
        servers: {},
        expectedVersion: 'sha256:v1',
      }),
    ).resolves.toMatchObject({
      ok: false,
      reason: expect.stringMatching(/changed since/),
    });
    expect(calls).toHaveLength(1);
  });

  it('writes nothing when the document is already as asked', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered(userLayer({ a: { command: 'true' } })),
    );
    await expect(
      adapterWith({ groupSpawnFn }).writeMcpConfigDocument({
        configDir: null,
        servers: { a: { command: 'true' } },
        expectedVersion: 'sha256:v1',
      }),
    ).resolves.toEqual({ ok: true, changed: false });
    expect(calls).toHaveLength(1);
  });

  it('names Codex when it never answers the request to write its config', async () => {
    const { groupSpawnFn } = oneshotSpawn([
      answered(userLayer({})),
      '{"id":1,"result":{}}\n',
    ]);
    await expect(
      adapterWith({ groupSpawnFn }).writeMcpConfigDocument({
        configDir: null,
        servers: { bad: { command: 'x' } },
        expectedVersion: 'sha256:v1',
      }),
    ).rejects.toThrow('Codex did not answer the request to write its config');
  });

  it('surfaces codex’s own validation refusal of a write', async () => {
    const { groupSpawnFn } = oneshotSpawn([
      answered(userLayer({})),
      '{"id":1,"result":{}}\n{"id":2,"error":{"code":-32600,"message":"invalid transport"}}\n',
    ]);
    await expect(
      adapterWith({ groupSpawnFn }).writeMcpConfigDocument({
        configDir: null,
        servers: { bad: { command: 'x' } },
        expectedVersion: 'sha256:v1',
      }),
    ).resolves.toEqual({
      ok: false,
      reason: 'Codex refused the change: invalid transport',
    });
  });

  it('adds a stdio server with `codex mcp add`, under the profile, and checks it landed', async () => {
    const { groupSpawnFn } = oneshotSpawn([
      answered(userLayer({})),
      answered(userLayer({ 'geniro-probe': { command: 'npx' } }, 'sha256:v2')),
    ]);
    const exec = fakeExecFile("Added global MCP server 'geniro-probe'.\n");
    await expect(
      adapterWith({
        groupSpawnFn,
        execFileFn: exec.execFileFn,
      }).addMcpServer({ configDir: PROFILE, server: STDIO_SPEC }),
    ).resolves.toEqual({ ok: true, changed: true });
    expect(exec.calls[0]?.args).toEqual([
      'mcp',
      'add',
      'geniro-probe',
      '--env',
      'ACME_TOKEN=secret-value-123',
      '--',
      'npx',
      '-y',
      '@acme/mcp',
    ]);
    expect(exec.calls[0]?.env.CODEX_HOME).toBe(PROFILE);
  });

  it('reports the CLI’s own words when the server did not land', async () => {
    const { groupSpawnFn } = oneshotSpawn(answered(userLayer({})));
    const exec = fakeExecFile('Error: something codex said\n');
    await expect(
      adapterWith({
        groupSpawnFn,
        execFileFn: exec.execFileFn,
      }).addMcpServer({ configDir: null, server: STDIO_SPEC }),
    ).resolves.toEqual({
      ok: false,
      reason: 'Codex did not add the server: Error: something codex said',
    });
  });

  it('refuses a name the profile already defines — `codex mcp add` would overwrite it — without running it', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      answered(userLayer({ 'geniro-probe': { command: 'mine' } })),
    );
    const exec = fakeExecFile('');
    await expect(
      adapterWith({
        groupSpawnFn,
        execFileFn: exec.execFileFn,
      }).addMcpServer({ configDir: null, server: STDIO_SPEC }),
    ).resolves.toMatchObject({
      ok: false,
      reason: expect.stringMatching(/already exists/),
    });
    expect(exec.calls).toHaveLength(0);
  });

  it('writes an http server through the config writer — never `mcp add --url`, which starts an OAuth flow', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered(userLayer({})),
      answered({ status: 'ok', version: 'sha256:v2' }),
    ]);
    const exec = fakeExecFile('');
    await expect(
      adapterWith({
        groupSpawnFn,
        execFileFn: exec.execFileFn,
      }).addMcpServer({
        configDir: null,
        server: {
          name: 'acme',
          transport: 'http',
          command: null,
          args: [],
          env: {},
          url: 'https://acme.example/mcp',
          headers: { 'X-Api-Key': 'k' },
        },
      }),
    ).resolves.toEqual({ ok: true, changed: true });
    expect(exec.calls).toHaveLength(0);
    expect(paramsSentFor(calls[1]!.stdin, 'config/batchWrite')).toEqual({
      edits: [
        {
          keyPath: 'mcp_servers.acme',
          value: {
            url: 'https://acme.example/mcp',
            http_headers: { 'X-Api-Key': 'k' },
          },
          mergeStrategy: 'upsert',
        },
      ],
      expectedVersion: 'sha256:v1',
    });
  });

  it('refuses a name its dotted config key could not address, before spawning', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered(userLayer({})));
    await expect(
      adapterWith({ groupSpawnFn }).addMcpServer({
        configDir: null,
        server: { ...STDIO_SPEC, name: 'a.b' },
      }),
    ).resolves.toMatchObject({
      ok: false,
      reason: expect.stringMatching(/ambiguous/),
    });
    expect(calls).toHaveLength(0);
  });
});

describe('context readout', () => {
  it('serves what the thread reported, beside the servers its live process names', async () => {
    const adapter = adapterWith();
    // A turn on this adapter's own driver — the session hands the thread's
    // facts back to the adapter as they arrive.
    const driver = adapter.driver({
      prompt: 'hi',
      cwd: '/repo',
      autoCompact: { percent: 80, windowTokens: 250_000 },
    });
    const written: string[] = [];
    driver.onStdinReady?.({
      write: (payload) => {
        written.push(payload);
        return true;
      },
      emit: () => undefined,
    });
    const start = written
      .map((line) => JSON.parse(line) as { id?: number; method?: string })
      .find((frame) => frame.method === 'thread/start')!;
    driver.onMessage?.({
      id: start.id,
      result: {
        thread: { id: THREAD },
        model: 'gpt-5.5',
        instructionSources: ['/repo/AGENTS.md'],
      },
    });
    const breakdown = {
      totalTokens: 30_000,
      inputTokens: 29_000,
      cachedInputTokens: 20_000,
      cacheWriteInputTokens: 0,
      outputTokens: 1_000,
      reasoningOutputTokens: 200,
    };
    driver.onMessage?.({
      method: 'thread/tokenUsage/updated',
      params: {
        threadId: THREAD,
        turnId: 't',
        tokenUsage: {
          total: breakdown,
          last: breakdown,
          modelContextWindow: 258_400,
        },
      },
    });

    let asked: string | null = null;
    const live = {
      ask: (request: { line: string; read: (obj: unknown) => unknown }) => {
        asked = request.line;
        const { id } = JSON.parse(request.line) as { id: string };
        return Promise.resolve(
          request.read({
            id,
            result: {
              data: [
                {
                  name: 'fs',
                  runtimeStatus: 'connected',
                  tools: { a: {}, b: {} },
                },
              ],
            },
          }),
        );
      },
    } as unknown as AgentSession;
    const usage = await adapter.readContextUsage({
      live,
      sessionId: THREAD,
      configDir: null,
    });
    expect(JSON.parse(asked!)).toMatchObject({
      method: 'mcpServerStatus/list',
      params: { threadId: THREAD },
    });
    expect(usage).toMatchObject({
      totalTokens: 30_000,
      maxTokens: 258_400,
      model: 'gpt-5.5',
      // 80% of a 250k window — the threshold the process was spawned with.
      autoCompactAtTokens: 200_000,
      memoryFiles: [{ path: '/repo/AGENTS.md', tokens: null }],
      servers: [{ name: 'fs', toolCount: 2, tokens: null }],
      lastRequest: { inputTokens: 9_000, cachedInputTokens: 20_000 },
    });
  });

  describe('the servers a thread lists', () => {
    /** A live process whose listings answer only when the test says so. */
    function heldListings(): {
      live: AgentSession;
      asks: () => number;
      answer: (servers: string[] | null) => void;
    } {
      const pending: ((servers: string[] | null) => void)[] = [];
      const live = {
        ask: (request: { line: string; read: (obj: unknown) => unknown }) =>
          new Promise((resolve) => {
            const { id } = JSON.parse(request.line) as { id: string };
            pending.push((servers) =>
              resolve(
                servers === null
                  ? null
                  : request.read({
                      id,
                      result: {
                        data: servers.map((name) => ({
                          name,
                          runtimeStatus: 'connected',
                          tools: { a: {} },
                        })),
                      },
                    }),
              ),
            );
          }),
      } as unknown as AgentSession;
      return {
        live,
        asks: () => pending.length,
        answer: (servers) => pending.shift()?.(servers),
      };
    }

    function read(adapter: CodexAdapter, live: AgentSession) {
      return adapter.readContextUsage({
        live,
        sessionId: THREAD,
        configDir: null,
      });
    }

    /** The read's answer, or `waiting` when it has not settled by the next macrotask. */
    function settledOrWaiting(reading: Promise<unknown>): Promise<unknown> {
      return Promise.race([
        reading,
        new Promise((resolve) => {
          setImmediate(() => resolve('waiting'));
        }),
      ]);
    }

    async function primed(servers: string[]) {
      const adapter = adapterWith();
      const listings = heldListings();
      const first = read(adapter, listings.live);
      listings.answer(servers);
      await first;
      return adapter;
    }

    it('answers a later read at once from the servers the thread last listed while a slow listing is still out', async () => {
      const adapter = await primed(['linear', 'figma']);
      const slow = heldListings();

      const answer = await settledOrWaiting(read(adapter, slow.live));

      expect(answer).toMatchObject({
        servers: [
          { name: 'linear', toolCount: 1 },
          { name: 'figma', toolCount: 1 },
        ],
      });
      expect(slow.asks()).toBe(1);
    });

    it('makes the first read wait for the listing, and puts one listing to codex for reads that overlap it', async () => {
      const adapter = adapterWith();
      const listings = heldListings();

      const first = read(adapter, listings.live);
      const second = read(adapter, listings.live);
      expect(await settledOrWaiting(first)).toBe('waiting');
      expect(listings.asks()).toBe(1);

      listings.answer(['linear']);
      for (const reading of [first, second]) {
        await expect(reading).resolves.toMatchObject({
          servers: [{ name: 'linear', toolCount: 1 }],
        });
      }
    });

    it('serves the refreshed list on the next read once the background listing lands', async () => {
      const adapter = await primed(['linear']);
      const listings = heldListings();
      await read(adapter, listings.live);

      listings.answer(['github']);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      await expect(
        settledOrWaiting(read(adapter, heldListings().live)),
      ).resolves.toMatchObject({ servers: [{ name: 'github', toolCount: 1 }] });
    });

    it('keeps the held list when a background listing comes back empty', async () => {
      const adapter = await primed(['linear']);
      const listings = heldListings();
      await read(adapter, listings.live);

      listings.answer(null);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      await expect(
        settledOrWaiting(read(adapter, heldListings().live)),
      ).resolves.toMatchObject({ servers: [{ name: 'linear', toolCount: 1 }] });
    });
  });

  it('has nothing to ask without a live process', async () => {
    await expect(
      adapterWith().readContextUsage({
        live: null,
        sessionId: THREAD,
        configDir: null,
      }),
    ).resolves.toBeNull();
  });
});

describe('plan limits', () => {
  it('are asked of the running process, whose answer is the run’s own account', async () => {
    const adapter = adapterWith();
    await expect(
      adapter.readPlanLimits({
        live: null,
        sessionId: THREAD,
        configDir: null,
      }),
    ).resolves.toBeNull();
    let asked: { line: string; read: (obj: unknown) => unknown } | null = null;
    const live = {
      ask: (request: { line: string; read: (obj: unknown) => unknown }) => {
        asked = request;
        const { id } = JSON.parse(request.line) as { id: string };
        return Promise.resolve(
          request.read({
            id,
            result: {
              rateLimits: {
                primary: {
                  usedPercent: 12,
                  windowDurationMins: 300,
                  resetsAt: null,
                },
                planType: 'plus',
              },
            },
          }),
        );
      },
    } as unknown as AgentSession;
    const limits = await adapter.readPlanLimits({
      live,
      sessionId: THREAD,
      configDir: null,
    });
    expect(asked).not.toBeNull();
    expect(limits).toEqual({
      plan: 'plus',
      estimated: false,
      windows: [
        { key: 'primary', label: '5-hour limit', percent: 12, resetsAt: null },
      ],
    });
  });

  it('are asked of a one-shot app-server under the profile when the caller permits it and nothing runs', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(
      answered({
        rateLimits: {
          primary: { usedPercent: 37, windowDurationMins: 300, resetsAt: null },
          planType: 'pro',
        },
      }),
    );

    const limits = await adapterWith({ groupSpawnFn }).readPlanLimits({
      live: null,
      sessionId: null,
      configDir: '/profiles/codex',
      mayProbe: true,
    });

    expect(limits).toEqual({
      plan: 'pro',
      estimated: false,
      windows: [
        { key: 'primary', label: '5-hour limit', percent: 37, resetsAt: null },
      ],
    });
    expect(calls).toHaveLength(1);
    expect(paramsSentFor(calls[0]!.stdin, 'account/rateLimits/read')).toEqual({
      excludeResetCreditDetails: true,
    });
    expect(calls[0]!.env.CODEX_HOME).toBe('/profiles/codex');
  });

  it('answer null when the one-shot app-server refuses, as an expired login does', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      `{"id":1,"result":{"userAgent":"codex"}}\n${JSON.stringify({ id: 2, error: { code: -32603, message: 'failed to fetch codex rate limits: 401 Unauthorized' } })}\n`,
    );

    await expect(
      adapterWith({ groupSpawnFn }).readPlanLimits({
        live: null,
        sessionId: null,
        configDir: null,
        mayProbe: true,
      }),
    ).resolves.toBeNull();
  });

  it('spawn nothing without a live process when the caller does not permit it', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered({}));

    await expect(
      adapterWith({ groupSpawnFn }).readPlanLimits({
        live: null,
        sessionId: null,
        configDir: null,
      }),
    ).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('naming a chat', () => {
  const TITLE_REPLY =
    '{"type":"item.completed","item":{"type":"agent_message","text":"Refactor the parser"}}\n{"type":"turn.completed","usage":{"input_tokens":900,"output_tokens":6}}\n';
  const input = {
    opening: 'Please refactor parser.ts',
    reply: null,
    latest: null,
    configDir: '/Users/x/.codex-work',
  };

  it("asks a throwaway `codex exec` turn on the profile's own default model, and registers it for shutdown", async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered({
        data: [
          { id: 'gpt-a', supportedReasoningEfforts: [] },
          { id: 'gpt-b', isDefault: true, supportedReasoningEfforts: [] },
        ],
      }),
      TITLE_REPLY,
    ]);
    const registered: string[] = [];
    const processes = {
      register: (key: string) => void registered.push(key),
    } as unknown as ProcessRegistry;
    await expect(
      adapterWith({ groupSpawnFn, processes }).generateTitle(input),
    ).resolves.toMatchObject({
      title: 'Refactor the parser',
      model: 'gpt-b',
      usage: { inputTokens: 900, outputTokens: 6 },
    });
    const { args, env, stdinEnded } = calls[1]!;
    expect(args).toEqual(
      expect.arrayContaining(['exec', '--ephemeral', '--ignore-user-config']),
    );
    expect(args.slice(-3)).toEqual(['-m', 'gpt-b', titlePrompt(input)]);
    expect(env.CODEX_HOME).toBe('/Users/x/.codex-work');
    expect(stdinEnded()).toBe(true);
    expect(registered.at(-1)).toMatch(/^codex-exec:/);
  });

  it('falls back to the light model when codex lists none', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(['', TITLE_REPLY]);
    await adapterWith({ groupSpawnFn }).generateTitle(input);
    expect(calls[1]!.args.slice(-3, -1)).toEqual(['-m', 'gpt-6-luna']);
  });
});

describe('a plain question', () => {
  const stdout = [
    '{"type":"thread.started","thread_id":"01a2b319"}',
    '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"write tests for CSV export | 35"}}',
    '{"type":"turn.completed","usage":{"input_tokens":5251,"cached_input_tokens":251,"cache_write_input_tokens":0,"output_tokens":12,"reasoning_output_tokens":2}}',
    '',
  ].join('\n');
  const ask = {
    system: 'Guess the "next" message',
    prompt: '<conversation>',
    model: 'gpt-6-luna',
    configDir: '/Users/x/.codex-work',
  };

  it('replaces the system prompt and leaves no tool that runs a command or reads a file', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(stdout);
    let system = '';
    const spawnReading = ((command, args, options) => {
      const setting = (args as readonly string[]).find((arg) =>
        arg.startsWith('model_instructions_file='),
      )!;
      system = readFileSync(
        JSON.parse(setting.slice(setting.indexOf('=') + 1)) as string,
        'utf8',
      );
      return groupSpawnFn(command, args as readonly string[], options!);
    }) as typeof spawn;
    await adapterWith({ groupSpawnFn: spawnReading }).askPlain(ask);
    expect(system).toBe(ask.system);
    const { args, env } = calls[0]!;
    expect(args).toEqual(
      expect.arrayContaining([
        '--ephemeral',
        '--ignore-user-config',
        'features.shell_tool=false',
        'features.unified_exec=false',
        'features.view_image=false',
        'features.apps=false',
        'features.hooks=false',
        'web_search="disabled"',
      ]),
    );
    expect(args.slice(-3)).toEqual(['-m', 'gpt-6-luna', ask.prompt]);
    expect(env.CODEX_HOME).toBe('/Users/x/.codex-work');
  });

  it('leaves no tool that starts another agent, sets a goal, sleeps or asks the user, for a title too', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(stdout);
    const adapter = adapterWith({ groupSpawnFn });
    await adapter.askPlain(ask);
    await adapter.generateTitle({
      opening: 'The CSV export drops the last row',
      reply: null,
      latest: null,
      model: 'gpt-6-luna',
      configDir: null,
    });
    const asked = calls.filter(({ args }) => args.includes('exec'));
    expect(asked).toHaveLength(2);
    for (const { args } of asked) {
      for (const setting of [
        'agents.enabled=false',
        'features.goals=false',
        'features.sleep_tool=false',
        'tools.experimental_request_user_input.enabled=false',
      ]) {
        expect(args[args.indexOf(setting) - 1]).toBe('-c');
      }
    }
  });

  it("keeps the profile's own AGENTS.md from the CLI, and the login where it is", async () => {
    const spawned: [string, readonly string[]][] = [];
    const { groupSpawnFn } = oneshotSpawn(stdout);
    await adapterWith({
      groupSpawnFn: ((command, args, options) => {
        spawned.push([command, args as readonly string[]]);
        return groupSpawnFn(command, args as readonly string[], options!);
      }) as typeof spawn,
    }).askPlain(ask);
    const [command, [flag, profile, cli]] = spawned[0]!;
    expect([command, flag]).toEqual(['/usr/bin/sandbox-exec', '-p']);
    expect(profile).toContain('"/Users/x/.codex-work/AGENTS.md"');
    expect(profile).toContain('"/Users/x/.codex-work/AGENTS.override.md"');
    expect(profile).not.toContain('auth');
    expect(cli).toMatch(/codex/);
  });

  it('asks at the chosen effort, context window and speed tier, low effort when none is chosen', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(stdout);
    const adapter = adapterWith({ groupSpawnFn });
    await adapter.askPlain({
      ...ask,
      effort: 'high',
      contextWindow: '272k',
      modelParameters: { service_tier: 'priority' },
    });
    await adapter.askPlain(ask);
    const [chosen, unchosen] = calls.map(({ args }) => args);
    expect(chosen).toEqual(
      expect.arrayContaining([
        'model_reasoning_effort="high"',
        'model_context_window=272000',
        'service_tier="priority"',
      ]),
    );
    expect(chosen).not.toContain('model_reasoning_effort="low"');
    expect(unchosen).toContain('model_reasoning_effort="low"');
    expect(unchosen!.join(' ')).not.toMatch(
      /model_context_window|service_tier/,
    );
  });

  it.each(['', '  '])('starts no CLI on a blank model (%j)', async (model) => {
    const { groupSpawnFn, calls } = oneshotSpawn(stdout);
    await expect(
      adapterWith({ groupSpawnFn }).askPlain({ ...ask, model }),
    ).resolves.toEqual({ text: null, usage: null, failure: 'refused' });
    expect(calls).toEqual([]);
  });

  it("answers the message and the turn's tokens, priced from the catalog", async () => {
    const { groupSpawnFn } = oneshotSpawn(stdout);
    const answer = await adapterWith({
      groupSpawnFn,
      prices: {
        priceOf: () => ({
          input: 2,
          output: 10,
          cacheRead: 1,
          cacheWrite: null,
          tiers: [],
          contextTokens: null,
        }),
      },
    }).askPlain(ask);
    expect(answer.text).toBe('write tests for CSV export | 35');
    expect(answer.usage).toMatchObject({
      inputTokens: 5000,
      cacheReadTokens: 251,
      outputTokens: 12,
    });
    expect(answer.usage!.costUsd).toBe(answer.usage!.estimatedCostUsd);
    expect(answer.usage!.costUsd).toBeGreaterThan(0);
  });

  it('estimates an answer at the price of the speed tier it was asked at', async () => {
    const prices = {
      priceOf: () => ({
        input: 2,
        output: 10,
        cacheRead: 1,
        cacheWrite: null,
        tiers: [],
        contextTokens: null,
      }),
    };
    const costOf = async (modelParameters?: Record<string, string>) => {
      const { groupSpawnFn } = oneshotSpawn(stdout);
      const { usage } = await adapterWith({ groupSpawnFn, prices }).askPlain({
        ...ask,
        modelParameters,
      });
      return usage!.estimatedCostUsd!;
    };

    const standard = await costOf();
    expect(await costOf({ service_tier: 'priority' })).toBeGreaterThan(
      standard,
    );
  });

  it('leaves an unpriced model without a cost, and a failed turn without an answer', async () => {
    const unpriced = oneshotSpawn(stdout);
    const answer = await adapterWith({
      groupSpawnFn: unpriced.groupSpawnFn,
    }).askPlain(ask);
    expect(answer.usage).toMatchObject({ costUsd: null, outputTokens: 12 });
    const failed = oneshotSpawn(
      '{"type":"turn.failed","error":{"message":"at capacity"}}\n',
    );
    await expect(
      adapterWith({ groupSpawnFn: failed.groupSpawnFn }).askPlain(ask),
    ).resolves.toEqual({ text: null, usage: null, failure: 'refused' });
  });

  it.each([
    ['limited', "You've hit your usage limit. Try again in 2 hours."],
    ['unreachable', 'Reconnecting... 2/5'],
    ['unreachable', 'Reconnecting... waiting for network'],
    ['refused', 'The model is not supported when using Codex'],
  ])(
    'tells a cause that passes from one it does not, a limit in its own words: %s, %s',
    async (failure, message) => {
      const { groupSpawnFn } = oneshotSpawn(
        `${JSON.stringify({ type: 'error', message })}\n`,
      );
      await expect(
        adapterWith({ groupSpawnFn }).askPlain(ask),
      ).resolves.toEqual({
        text: null,
        usage: null,
        failure,
        ...(failure === 'limited' ? { said: message } : {}),
      });
    },
  );
});

describe('questions', () => {
  it('carries the card’s answer into the reply', () => {
    const adapter = adapterWith();
    const params = {
      questions: [
        { id: 'q1', question: 'Which DB?', options: [{ label: 'SQLite' }] },
      ],
    };
    expect(adapter.questionFrom(params)).toEqual({
      text: 'Which DB?',
      options: ['SQLite'],
    });
    const driver = adapter.driver({
      prompt: 'x',
      cwd: '/repo',
      approvalMode: 'plan',
    });
    const events: AgentEvent[] = [];
    driver.onStdinReady?.({
      write: () => true,
      emit: (event) => events.push(event),
    });
    events.push(
      ...driver.onMessage({
        id: 9,
        method: 'item/tool/requestUserInput',
        params,
      }),
    );
    const reply = driver.buildApprovalResponse?.(
      'n:9',
      true,
      adapter.withAnswer(params, 'SQLite'),
    );
    expect(JSON.parse(reply!)).toMatchObject({
      id: 9,
      result: { answers: { q1: { answers: ['SQLite'] } } },
    });
  });

  /**
   * Answer a two-question codex card whose second question is secret, and
   * return the reply frame as the debug log records it at the moment of the
   * write.
   */
  function answerSecretCard(answer: string): {
    frame: string;
    record: { answer?: string };
  } {
    const adapter = adapterWith();
    const params = {
      questions: [
        { id: 'region', question: 'Which region?', options: [] },
        { id: 'token', question: 'Your token?', isSecret: true, options: [] },
      ],
    };
    const driver = adapter.driver({
      prompt: 'x',
      cwd: '/repo',
      approvalMode: 'plan',
    });
    const events: AgentEvent[] = [];
    driver.onStdinReady?.({
      write: () => true,
      emit: (event) => events.push(event),
    });
    events.push(
      ...driver.onMessage({
        id: 9,
        method: 'item/tool/requestUserInput',
        params,
      }),
    );
    const request = events.find(
      (event): event is Extract<AgentEvent, { type: 'approval_request' }> =>
        event.type === 'approval_request',
    );
    if (request === undefined) {
      throw new Error('codex raised no question card');
    }
    let frame = '';
    const { record } = deliverApprovalAnswer(
      adapter,
      request,
      true,
      answer,
      (input) => {
        frame = redactSecrets(
          driver.buildApprovalResponse?.(request.id, true, input) ?? '',
        );
        return true;
      },
    );
    return { frame, record };
  }

  it('keeps a secret out of the debug log in the frame that answers codex', () => {
    // The stdio channel records the reply FRAME, where each question carries
    // its own value JSON-escaped — the secret may survive there in no spelling.
    onTestFinished(clearSecrets);

    const { frame, record } = answerSecretCard(
      'Which region?: eu-west\nYour token?: tok"en-0123456789',
    );

    expect(record).toEqual({});
    expect(frame).toContain('secret answer redacted');
    expect(frame).not.toContain('0123456789');
    // …and the token alone, when the agent repeats it in a later line.
    expect(
      redactSecrets(JSON.stringify({ command: 'echo tok"en-0123456789' })),
    ).not.toContain('0123456789');
  });

  it('masks a short secret in the slot codex receives it in, and nowhere after', () => {
    onTestFinished(clearSecrets);

    const { frame } = answerSecretCard(
      'Which region?: eu-west\nYour token?: 4821',
    );

    expect(frame).toContain('"token":{"answers":["‹secret answer redacted›"]}');
    expect(redactSecrets('item seq=4821')).toBe('item seq=4821');
  });

  it('offers a calling agent exactly what the question card shows', () => {
    // One reading of the payload: the header the card shows reaches the
    // caller, and a label the card drops — longer than the answer channel
    // carries — is not offered to it either.
    expect(
      adapterWith().questionFrom({
        questions: [
          {
            id: 'q1',
            header: 'Database',
            question: 'Which database should the service use?',
            options: [
              { label: 'SQLite' },
              { label: 'x'.repeat(MAX_ANSWER_LENGTH + 1) },
            ],
          },
        ],
      }),
    ).toEqual({
      text: '[Database] Which database should the service use?',
      options: ['SQLite'],
    });
  });
});

describe('CodexAdapter.carrySessionToConfigDir', () => {
  function homeFixture(): {
    homeDir: string;
    fromHome: string;
    toHome: string;
    sourcePath: string;
    targetPath: string;
  } {
    const homeDir = mkdtempSync(join(tmpdir(), 'codex-carry-adapter-'));
    onTestFinished(() => rmSync(homeDir, { recursive: true, force: true }));
    const fromHome = join(homeDir, '.codex');
    const toHome = join(homeDir, '.codex-work');
    const rollout = `rollout-2026-10-08T21-04-37-${THREAD}.jsonl`;
    mkdirSync(join(fromHome, 'sessions'), { recursive: true });
    mkdirSync(toHome);
    const sourcePath = join(fromHome, 'sessions', rollout);
    writeFileSync(sourcePath, 'the full conversation\n');
    return {
      homeDir,
      fromHome,
      toHome,
      sourcePath,
      targetPath: join(toHome, 'sessions', rollout),
    };
  }

  it('locates the thread in the default home and verifies the copy under the selected home', async () => {
    const fixture = homeFixture();
    const { groupSpawnFn, calls } = oneshotSpawn([
      answered({ thread: { id: THREAD, path: fixture.sourcePath } }),
      answered({ thread: { id: THREAD, path: fixture.targetPath } }),
    ]);
    const adapter = adapterWith({ groupSpawnFn, homeDir: fixture.homeDir });

    expect(
      await adapter.carrySessionToConfigDir({
        sessionId: THREAD,
        from: null,
        to: fixture.toHome,
      }),
    ).toEqual({ carried: true });
    expect(
      adapter.getConfig().configDir.sessionCarryUnavailableReason,
    ).toBeNull();
    expect(readFileSync(fixture.targetPath, 'utf8')).toBe(
      readFileSync(fixture.sourcePath, 'utf8'),
    );
    expect(calls.map((call) => call.env.CODEX_HOME)).toEqual([
      fixture.fromHome,
      fixture.toHome,
    ]);
    for (const call of calls) {
      expect(paramsSentFor(call.stdin, 'thread/read')).toEqual({
        threadId: THREAD,
        includeTurns: false,
      });
    }
  });

  it('does not claim the conversation followed when the source cannot locate it', async () => {
    const fixture = homeFixture();
    const { groupSpawnFn, calls } = oneshotSpawn(answered({}));

    expect(
      await adapterWith({ groupSpawnFn }).carrySessionToConfigDir({
        sessionId: THREAD,
        from: fixture.fromHome,
        to: fixture.toHome,
      }),
    ).toMatchObject({ carried: false });
    expect(calls).toHaveLength(1);
    expect(existsSync(fixture.targetPath)).toBe(false);
  });

  it('does not claim success when the target cannot read the copied thread', async () => {
    const fixture = homeFixture();
    const { groupSpawnFn } = oneshotSpawn([
      answered({ thread: { id: THREAD, path: fixture.sourcePath } }),
      answered({}),
    ]);

    expect(
      await adapterWith({ groupSpawnFn }).carrySessionToConfigDir({
        sessionId: THREAD,
        from: fixture.fromHome,
        to: fixture.toHome,
      }),
    ).toMatchObject({
      carried: false,
      reason: expect.stringContaining('could not reopen'),
    });
    expect(readFileSync(fixture.sourcePath, 'utf8')).toBe(
      'the full conversation\n',
    );
  });
});

describe('CodexAdapter.deleteSessionTranscript', () => {
  const RUN_CREATED = new Date('2026-10-01T12:00:00.000Z');
  /** `thread/read`'s reply for a thread codex says began at `createdAt`. */
  const threadBegan = (createdAt: number): string =>
    answered({ thread: { id: THREAD, createdAt } });
  /** codex's refusal, as a one-shot carries it. */
  const refused = (message: string): string =>
    `{"id":1,"result":{"userAgent":"codex"}}\n${JSON.stringify({ id: 2, error: { code: -32600, message } })}\n`;

  it('asks codex to delete a thread the chat began, under the chat’s profile', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      threadBegan(RUN_CREATED.getTime() / 1000 + 3),
      answered({}),
    ]);

    const result = await adapterWith({ groupSpawnFn }).deleteSessionTranscript({
      sessionId: THREAD,
      configDir: '/profiles/codex',
      runCreatedAt: RUN_CREATED,
    });

    expect(result).toEqual({ deleted: true });
    expect(sentMethods(calls[1]!.stdin)).toContain('thread/delete');
    expect(paramsSentFor(calls[1]!.stdin, 'thread/delete')).toEqual({
      threadId: THREAD,
    });
    expect(calls[1]!.env.CODEX_HOME).toBe('/profiles/codex');
  });

  it('allows the second codex rounds a thread started in the run’s first second down by', async () => {
    // `createdAt` is whole seconds: a run created at :00.400 and a thread
    // started at :00.700 reads as a thread begun at :00.000 — before the run.
    const { groupSpawnFn } = oneshotSpawn([
      threadBegan(RUN_CREATED.getTime() / 1000),
      answered({}),
    ]);

    const result = await adapterWith({ groupSpawnFn }).deleteSessionTranscript({
      sessionId: THREAD,
      configDir: null,
      runCreatedAt: new Date(RUN_CREATED.getTime() + 400),
    });

    expect(result).toEqual({ deleted: true });
  });

  it('keeps a thread that began before the chat — one imported from codex', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn([
      threadBegan(RUN_CREATED.getTime() / 1000 - 3600),
      answered({}),
    ]);

    const result = await adapterWith({ groupSpawnFn }).deleteSessionTranscript({
      sessionId: THREAD,
      configDir: null,
      runCreatedAt: RUN_CREATED,
    });

    expect(result.deleted).toBe(false);
    // Nothing is deleted: the only process spawned was the read.
    expect(calls).toHaveLength(1);
  });

  it('keeps a thread codex cannot date, and deletes nothing', async () => {
    const { groupSpawnFn, calls } = oneshotSpawn(answered({}));

    const result = await adapterWith({ groupSpawnFn }).deleteSessionTranscript({
      sessionId: THREAD,
      configDir: null,
      runCreatedAt: RUN_CREATED,
    });

    expect(result.deleted).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('reports codex’s own refusal of the delete', async () => {
    const { groupSpawnFn } = oneshotSpawn([
      threadBegan(RUN_CREATED.getTime() / 1000 + 3),
      refused(`no rollout found for thread id ${THREAD}`),
    ]);

    const result = await adapterWith({ groupSpawnFn }).deleteSessionTranscript({
      sessionId: THREAD,
      configDir: null,
      runCreatedAt: RUN_CREATED,
    });

    expect(result).toEqual({
      deleted: false,
      reason: `Codex refused: no rollout found for thread id ${THREAD}`,
    });
  });
});

describe('CodexAdapter.sessionResumable', () => {
  const input = {
    sessionId: THREAD,
    configDir: '/profiles/codex',
    cwd: '/repo',
    prompts: [],
  };
  const thread = (turns: unknown[]) =>
    answered({ thread: { id: THREAD, turns } });
  const briefTurn = {
    id: 'u1',
    items: [
      {
        type: 'userMessage',
        id: 'um',
        content: [{ type: 'text', text: 'the brief', text_elements: [] }],
      },
    ],
  };
  const prompted = thread([briefTurn]);

  it('resumes a thread holding its prompt, read in the call’s profile from the home folder', async () => {
    const home = mkdtempSync(join(tmpdir(), 'codex-resumable-home-'));
    onTestFinished(() => rmSync(home, { recursive: true, force: true }));
    const cwds: (string | URL | undefined)[] = [];
    const server = oneshotSpawn(prompted);
    const spawnFn = ((...args: Parameters<typeof spawn>) => {
      cwds.push(args[2]?.cwd);
      return server.groupSpawnFn(...args);
    }) as typeof spawn;

    await expect(
      adapterWith({ groupSpawnFn: spawnFn, homeDir: home }).sessionResumable(
        input,
      ),
    ).resolves.toBe('resumable');
    expect(paramsSentFor(server.calls[0]!.stdin, 'thread/read')).toEqual({
      threadId: THREAD,
      includeTurns: true,
    });
    expect(server.calls[0]!.env.CODEX_HOME).toBe('/profiles/codex');
    expect(cwds).toEqual([home]);
  });

  it('does not resume a thread whose turn kept no prompt', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      thread([{ id: 'u1', status: 'interrupted', items: [] }]),
    );

    await expect(
      adapterWith({ groupSpawnFn }).sessionResumable(input),
    ).resolves.toBe('unsaved');
  });

  it('finds the asked prompt among the thread’s user messages', async () => {
    const { groupSpawnFn } = oneshotSpawn(prompted);

    await expect(
      adapterWith({ groupSpawnFn }).sessionResumable({
        ...input,
        prompts: ['the brief'],
      }),
    ).resolves.toBe('resumable');
  });

  it('reads a thread holding earlier prompts but not the asked one as missing it', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      thread([briefTurn, { id: 'u2', status: 'interrupted', items: [] }]),
    );

    await expect(
      adapterWith({ groupSpawnFn }).sessionResumable({
        ...input,
        prompts: ['the brief', 'the new brief'],
      }),
    ).resolves.toBe('prompt-missing');
  });

  it('does not resume a thread codex refuses to read', async () => {
    const { groupSpawnFn } = oneshotSpawn(
      `{"id":1,"result":{"userAgent":"codex"}}\n${JSON.stringify({ id: 2, error: { code: -32600, message: `thread not loaded: ${THREAD}` } })}\n`,
    );

    await expect(
      adapterWith({ groupSpawnFn }).sessionResumable(input),
    ).resolves.toBe('unsaved');
  });

  it.each(['', '{bad}\n', answered({ thread: null })])(
    'resumes as before when codex gives no reading: %j',
    async (stdout) => {
      const { groupSpawnFn } = oneshotSpawn(stdout);

      await expect(
        adapterWith({ groupSpawnFn }).sessionResumable(input),
      ).resolves.toBe('resumable');
    },
  );

  it('resumes as before when codex cannot be started', async () => {
    const spawnFn = (() => {
      throw new Error('codex unavailable');
    }) as typeof spawn;

    await expect(
      adapterWith({ groupSpawnFn: spawnFn }).sessionResumable(input),
    ).resolves.toBe('resumable');
  });
});

describe('CodexAdapter.sessionHoldsMessage', () => {
  const asked = {
    sessionId: THREAD,
    configDir: '/profiles/codex',
    cwd: '/repo',
    messageId: 'row-2',
  };
  const holding = (clientId: string | null) =>
    answered({
      thread: {
        id: THREAD,
        turns: [
          {
            id: 'u1',
            items: [
              {
                type: 'userMessage',
                id: 'um',
                clientId,
                content: [{ type: 'text', text: 'go', text_elements: [] }],
              },
            ],
          },
        ],
      },
    });

  it.each<[string, string, boolean]>([
    ['its id', holding('row-2'), true],
    ['another id', holding('row-1'), false],
    ['no id', holding(null), false],
    ['no reading', '', false],
  ])('goes by the id its turn was started with: %s', async (_w, out, holds) => {
    const { groupSpawnFn } = oneshotSpawn(out);
    await expect(
      adapterWith({ groupSpawnFn }).sessionHoldsMessage(asked),
    ).resolves.toBe(holds);
  });

  it('proves nothing when codex cannot be started', async () => {
    const spawnFn = (() => {
      throw new Error('codex unavailable');
    }) as typeof spawn;
    await expect(
      adapterWith({ groupSpawnFn: spawnFn }).sessionHoldsMessage(asked),
    ).resolves.toBe(false);
  });
});

describe('CodexAdapter.recoverSubagent', () => {
  const ref: SubagentRecoveryRef = {
    agentKind: AgentKind.Codex,
    sessionId: THREAD,
    childSessionId: '01a0e3aa-7dc4-7703-8a60-497958241fd2',
    toolCallId: 'spawn-1',
    launchedAtMs: 1_800_000_000_500,
    configDir: '/selected-codex-profile',
    cwd: '/selected-repo',
  };
  const result = {
    thread: {
      id: ref.childSessionId,
      parentThreadId: ref.sessionId,
      status: { type: 'notLoaded' },
      turns: [
        {
          status: 'completed',
          startedAt: 1_800_000_000,
          completedAt: 1_800_000_001,
        },
      ],
    },
  };

  it('only reads the child thread in its saved profile after the task directory was collected', async () => {
    const home = mkdtempSync(join(tmpdir(), 'codex-recovery-home-'));
    onTestFinished(() => rmSync(home, { recursive: true, force: true }));
    const collected = join(home, 'collected-task');
    mkdirSync(collected);
    rmSync(collected, { recursive: true });
    const calls: { cwd?: string | URL; env?: NodeJS.ProcessEnv }[] = [];
    const server = oneshotSpawn(answered(result));
    const spawnFn = ((...args: Parameters<typeof spawn>) => {
      calls.push(args[2] ?? {});
      return server.groupSpawnFn(...args);
    }) as typeof spawn;
    const adapter = adapterWith({ groupSpawnFn: spawnFn, homeDir: home });
    expect(await adapter.recoverSubagent({ ...ref, cwd: collected })).toBe(
      'completed',
    );
    expect(server.calls).toHaveLength(1);
    expect(sentMethods(server.calls[0]!.stdin)).toEqual([
      'initialize',
      'initialized',
      'thread/read',
    ]);
    expect(paramsSentFor(server.calls[0]!.stdin, 'thread/read')).toEqual({
      threadId: ref.childSessionId,
      includeTurns: true,
    });
    expect(calls[0]?.cwd).toBe(home);
    expect(calls[0]?.env?.CODEX_HOME).toBe(ref.configDir);
  });

  it.each([
    '',
    '{bad}\n',
    '{"id":1,"result":{}}\n{"id":2,"error":{"code":-32600,"message":"unavailable"}}\n',
    answered({ thread: null }),
  ])('leaves unavailable or malformed reads unknown: %j', async (stdout) => {
    const server = oneshotSpawn(stdout);
    const adapter = adapterWith({ groupSpawnFn: server.groupSpawnFn });
    expect(await adapter.recoverSubagent(ref)).toBeNull();
    expect(server.calls).toHaveLength(1);
  });

  it('leaves a spawn failure unknown', async () => {
    let spawns = 0;
    const spawnFn = (() => {
      spawns += 1;
      throw new Error('codex unavailable');
    }) as typeof spawn;
    expect(
      await adapterWith({ groupSpawnFn: spawnFn }).recoverSubagent(ref),
    ).toBeNull();
    expect(spawns).toBe(1);
  });

  it.each([
    { childSessionId: null },
    { childSessionId: 'not-a-uuid' },
    { sessionId: '../escape' },
    { launchedAtMs: Number.NaN },
    { launchedAtMs: Number.POSITIVE_INFINITY },
    { launchedAtMs: -1 },
  ])('does not spawn for an invalid reference: %j', async (invalid) => {
    const server = oneshotSpawn(answered(result));
    const adapter = adapterWith({ groupSpawnFn: server.groupSpawnFn });
    expect(await adapter.recoverSubagent({ ...ref, ...invalid })).toBeNull();
    expect(server.calls).toHaveLength(0);
  });
});

describe('CodexAdapter sub-agent recovery references', () => {
  const CHILD = '01a0e3aa-7dc4-7703-8a60-497958241fd2';
  const TURN = '01a0e3aa-959f-7493-8c1f-01cff8862a2a';

  /** A turn past its handshake and thread start, with the child to feed. */
  function openTurn(): { child: FakeChild; events: AgentEvent[] } {
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    adapterWith({ spawn }).start({ prompt: 'go', cwd: '/repo' }, (event) =>
      events.push(event),
    );
    const sent = (method: string): { id: number } =>
      child.stdin.written
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as { id: number; method?: string })
        .find((frame) => frame.method === method)!;
    const reply = (id: number, result: unknown): void =>
      child.stdout.emitData(`${JSON.stringify({ id, result })}\n`);
    reply(sent('initialize').id, {});
    reply(sent('thread/start').id, { thread: { id: THREAD } });
    reply(sent('turn/start').id, { turn: { id: TURN } });
    return { child, events };
  }

  function itemStarted(child: FakeChild, item: Record<string, unknown>): void {
    child.stdout.emitData(
      `${JSON.stringify({
        method: 'item/started',
        params: { threadId: THREAD, turnId: TURN, item },
      })}\n`,
    );
  }

  function infoOf(events: AgentEvent[], id: string): unknown {
    return events.find(
      (event) => event.type === 'subagent_info' && event.id === id,
    );
  }

  it('names the native child thread on the reference of a subAgentActivity launch', () => {
    const { child, events } = openTurn();
    itemStarted(child, {
      type: 'subAgentActivity',
      id: 'call_activity',
      kind: 'started',
      agentThreadId: CHILD,
      agentPath: '/root/worker',
    });

    expect(infoOf(events, 'call_activity')).toMatchObject({
      recovery: {
        agentKind: AgentKind.Codex,
        sessionId: THREAD,
        toolCallId: 'call_activity',
        childSessionId: CHILD,
      },
    });
  });

  it('names the native child thread on the reference of a collab spawn', () => {
    const { child, events } = openTurn();
    child.stdout.emitData(
      `${JSON.stringify({
        method: 'item/completed',
        params: {
          threadId: THREAD,
          turnId: TURN,
          item: {
            type: 'collabAgentToolCall',
            id: 'call_spawn',
            tool: 'spawnAgent',
            status: 'completed',
            receiverThreadIds: [CHILD],
            agentsStates: { [CHILD]: { status: 'running' } },
          },
        },
      })}\n`,
    );

    expect(
      events.filter(
        (event) => event.type === 'subagent_info' && event.id === 'call_spawn',
      ),
    ).toContainEqual(
      expect.objectContaining({
        recovery: expect.objectContaining({
          sessionId: THREAD,
          toolCallId: 'call_spawn',
          childSessionId: CHILD,
        }),
      }),
    );
  });
});

describe('what a stopped codex turn keeps of its spend', () => {
  const TURN = '01a0e3aa-959f-7493-8c1f-01cff8862a2a';
  const SUB = '01a0e3aa-7dc4-7703-8a60-497958241fd3';
  const PRICE = {
    input: 4,
    output: 20,
    cacheRead: 0.4,
    cacheWrite: 5,
    tiers: [],
    contextTokens: null,
  };

  /** A turn on a kept process, past its handshake, as a chat runs one. */
  function runningTurn() {
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const between: AgentEvent[] = [];
    const input = { prompt: 'go', cwd: '/repo' };
    const session = adapterWith({
      spawn,
      prices: { priceOf: () => PRICE },
    }).startSession(input, {
      onBetweenTurnEvent: (event) => between.push(event),
    });
    const handle = session.startTurn(input, (event) => events.push(event))!;
    const say = (frame: Record<string, unknown>): void =>
      child.stdout.emitData(`${JSON.stringify(frame)}\n`);
    const sent = (method: string): { id: number } =>
      child.stdin.written
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as { id: number; method?: string })
        .findLast((frame) => frame.method === method)!;
    say({ id: sent('initialize').id, result: {} });
    say({
      id: sent('thread/start').id,
      result: { thread: { id: THREAD }, model: 'gpt-5.5' },
    });
    say({ id: sent('turn/start').id, result: { turn: { id: TURN } } });
    /** The first request of a thread: what it spent is all the thread has. */
    const counted = (threadId: string, input: number, output: number) => {
      const breakdown = {
        totalTokens: input + output,
        inputTokens: input,
        outputTokens: output,
      };
      say({
        method: 'thread/tokenUsage/updated',
        params: {
          threadId,
          turnId: TURN,
          tokenUsage: { total: breakdown, last: breakdown },
        },
      });
    };
    const ended = (status: string): void =>
      say({
        method: 'turn/completed',
        params: { threadId: THREAD, turn: { id: TURN, status } },
      });
    /** A chat's Stop: the turn is cancelled and its process closed at once. */
    const stop = (): void => {
      handle.cancel();
      session.close('user-stop');
      child.emit('close', null, 'SIGTERM');
    };
    const endings = () =>
      events.filter(
        (event) =>
          event.type === 'turn_complete' ||
          event.type === 'turn_cancelled' ||
          event.type === 'error',
      );
    return {
      child,
      between,
      handle,
      session,
      say,
      sent,
      counted,
      ended,
      stop,
      endings,
    };
  }

  const spent = (inputTokens: number, outputTokens: number) => ({
    inputTokens,
    outputTokens,
    costUsd: expect.closeTo(
      (inputTokens * PRICE.input + outputTokens * PRICE.output) / 1e6,
      10,
    ) as number,
  });

  it('files the request counted before a Stop codex never answered', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    turn.stop();

    expect(turn.endings()).toEqual([
      expect.objectContaining({
        type: 'turn_cancelled',
        usage: expect.objectContaining(spent(19, 4)),
      }),
    ]);
  });

  it('files nothing for a Stop before any request was counted', () => {
    const turn = runningTurn();
    turn.stop();

    expect(turn.endings()).toEqual([{ type: 'turn_cancelled' }]);
  });

  it('files the request once when codex does answer the Stop', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    turn.handle.cancel();
    turn.ended('interrupted');

    expect(turn.endings()).toEqual([
      expect.objectContaining({
        type: 'turn_cancelled',
        usage: expect.objectContaining(spent(19, 4)),
      }),
    ]);
  });

  it('files the count of a stopped ending still waiting on a steer', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    expect(turn.handle.sendUserMessage({ text: 'and this' })).toBe(true);
    turn.handle.cancel();
    turn.ended('interrupted');
    expect(turn.endings()).toEqual([]);

    turn.session.close('user-stop');
    turn.child.emit('close', null, 'SIGTERM');

    expect(turn.endings()).toEqual([
      expect.objectContaining({
        type: 'turn_cancelled',
        usage: expect.objectContaining(spent(19, 4)),
      }),
    ]);
  });

  it('files a held ending and what a sub-agent spent meanwhile, each once', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    turn.handle.sendUserMessage({ text: 'and this' });
    turn.handle.cancel();
    turn.ended('interrupted');
    turn.counted(SUB, 100, 10);
    turn.session.close('user-stop');
    turn.child.emit('close', null, 'SIGTERM');

    expect(turn.endings()).toEqual([
      expect.objectContaining({
        type: 'turn_cancelled',
        usage: expect.objectContaining(spent(119, 14)),
      }),
    ]);
    expect(turn.between.filter((event) => 'usage' in event)).toEqual([]);
  });

  it('files a held ending once when codex answers the steer', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    turn.handle.sendUserMessage({ text: 'and this' });
    turn.handle.cancel();
    turn.ended('interrupted');
    turn.say({ id: turn.sent('turn/steer').id, result: {} });
    turn.session.close('user-stop');
    turn.child.emit('close', null, 'SIGTERM');

    expect(turn.endings()).toEqual([
      expect.objectContaining({
        type: 'turn_cancelled',
        usage: expect.objectContaining(spent(19, 4)),
      }),
    ]);
    expect(turn.between.filter((event) => 'usage' in event)).toEqual([]);
  });

  it('files what a sub-agent spent after its turn, as the process goes', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    turn.ended('completed');
    turn.counted(SUB, 100, 10);
    turn.session.close();
    turn.child.emit('close', null, 'SIGTERM');

    expect(
      turn.between.filter((event) => event.type === 'turn_complete'),
    ).toEqual([
      expect.objectContaining({
        insideTurn: true,
        usage: expect.objectContaining(spent(100, 10)),
      }),
    ]);
  });

  it('files what a turn had counted when its process died under it', () => {
    const turn = runningTurn();
    turn.counted(THREAD, 19, 4);
    turn.child.emit('close', 1, null);

    expect(turn.endings()).toEqual([
      expect.objectContaining({
        type: 'error',
        usage: expect.objectContaining(spent(19, 4)),
      }),
    ]);
  });
});
