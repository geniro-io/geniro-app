import type { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { fakeGroupChild } from '../__tests__/fake-group-child';
import type { AgentStepInput } from '../adapter.types';
import {
  LONG_HAIKU_COST_USD,
  longHaikuBill,
  longHaikuPrices,
} from './__tests__/long-haiku-turn';
import { ClaudeAdapter } from './claude.adapter';

type Row = Record<string, unknown>;

const SERVER = {
  name: 'claude.ai Slack',
  status: 'connected',
  config: { type: 'claudeai-proxy', url: 'https://slack.test/mcp' },
  tools: [
    { name: 'read', annotations: { readOnly: true } },
    { name: 'send', annotations: {} },
    { name: 'wipe', annotations: { destructive: true } },
  ],
};
const RESULT = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  session_id: '2b289391-50b6-4152-ba11-71ee42d98d96',
  structured_output: { items: [] },
  usage: { input_tokens: 10, output_tokens: 5 },
  total_cost_usd: 0.001,
  modelUsage: {
    'claude-haiku-5-5': {
      inputTokens: 10,
      outputTokens: 5,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUSD: 0.001,
      contextWindow: 1_000_000,
    },
  },
};
const INIT = {
  type: 'system',
  subtype: 'init',
  tools: ['StructuredOutput', 'mcp__claude_ai_Slack__read'],
};

/** The CLI as it answers a step: `mcp_status` for each request, then `rows` for the question. */
function fakeClaude(
  servers: Row[],
  rows: Row[],
  options: ConstructorParameters<typeof ClaudeAdapter>[0] = {},
) {
  const seen = {
    args: [] as readonly string[],
    config: null as unknown,
    questions: 0,
  };
  const groupSpawnFn = ((_command: string, args: readonly string[]) => {
    seen.args = args;
    seen.config = JSON.parse(
      readFileSync(args[args.indexOf('--mcp-config') + 1]!, 'utf8'),
    );
    const fake = fakeGroupChild();
    const say = (row: Row): void =>
      fake.writeStdout(`${JSON.stringify(row)}\n`);
    fake.child.stdin!.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString().trim().split('\n')) {
        const frame = JSON.parse(line) as Row;
        if (frame.type === 'control_request') {
          say({
            type: 'control_response',
            response: {
              subtype: 'success',
              request_id: frame.request_id,
              response: { mcpServers: servers },
            },
          });
        } else {
          seen.questions += 1;
          rows.forEach(say);
        }
      }
    });
    return fake.child;
  }) as unknown as typeof spawn;
  return { adapter: new ClaudeAdapter({ ...options, groupSpawnFn }), seen };
}

const STEP: AgentStepInput = {
  configDir: '/profiles/work',
  cwd: '/work',
  own: [{ name: 'claude.ai Slack', address: 'https://slack.test/mcp' }],
  gateway: [
    {
      serverName: 'geniro_linear',
      url: 'http://127.0.0.1:1/v1/mcp/x',
      token: 'step-token',
    },
  ],
  model: 'haiku',
  system: 'Read.',
  prompt: 'What waits?',
  schema: { type: 'object' },
  allowed: [{ server: 'claude.ai Slack', tool: 'read' }],
  refused: [{ server: 'claude.ai Slack', tool: 'send' }],
  maxTurns: 40,
  refusal: () => null,
};

describe('ClaudeAdapter.runStep', () => {
  it('records the CLI’s figure for a step past the context price tier', async () => {
    const { adapter } = fakeClaude(
      [SERVER],
      [INIT, { ...RESULT, ...longHaikuBill() }],
      { prices: longHaikuPrices },
    );

    const { usage } = await adapter.runStep({ ...STEP, gateway: [] });

    expect(usage?.costUsd).toBeCloseTo(LONG_HAIKU_COST_USD, 8);
    expect(usage?.estimatedCostUsd).toBeUndefined();
  });

  it('holds the CLI to the allowed tools past any rule of the user’s own', async () => {
    const { adapter, seen } = fakeClaude([SERVER], [INIT, RESULT]);

    const answer = await adapter.runStep({ ...STEP, gateway: [] });

    expect(answer).toMatchObject({
      failure: null,
      data: { items: [] },
      usage: { costUsd: 0.001 },
    });
    const valueOf = (flag: string) => seen.args[seen.args.indexOf(flag) + 1];
    expect(valueOf('--permission-mode')).toBe('dontAsk');
    expect(valueOf('--setting-sources')).toBe('');
    expect(valueOf('--tools')).toBe('');
    expect(valueOf('--allowedTools')).toBe('mcp__claude_ai_Slack__read');
    expect(valueOf('--disallowedTools')).toBe('mcp__claude_ai_Slack__send');
    expect(seen.args).toContain('--no-session-persistence');
    expect(JSON.parse(valueOf('--settings')!)).toMatchObject({
      disableAllHooks: true,
      allowedMcpServers: [{ serverUrl: 'https://slack.test/mcp' }],
    });
  });

  it('keeps the gateway’s key out of the command line', async () => {
    const { adapter, seen } = fakeClaude(
      [SERVER, { ...SERVER, name: 'geniro_linear' }],
      [INIT, RESULT],
    );

    await adapter.runStep(STEP);

    expect(seen.args.join(' ')).not.toContain('step-token');
    expect(JSON.stringify(seen.config)).toContain('step-token');
  });

  it('sends no question while something speaks against the servers', async () => {
    const { adapter, seen } = fakeClaude([SERVER], [INIT, RESULT]);

    const answer = await adapter.runStep({
      ...STEP,
      gateway: [],
      refusal: ([slack]) => `${slack!.tools.map(({ mark }) => mark).join()}`,
    });

    expect(answer).toMatchObject({
      asked: false,
      failure: 'servers',
      detail: 'reads,unmarked,changes',
    });
    expect(seen.questions).toBe(0);
  });

  it('cuts off a CLI that offers the model a tool the step does not name', async () => {
    const { adapter } = fakeClaude(
      [SERVER],
      [
        { ...INIT, tools: [...INIT.tools, 'mcp__claude_ai_Slack__send'] },
        RESULT,
      ],
    );

    expect(await adapter.runStep({ ...STEP, gateway: [] })).toMatchObject({
      failure: 'other_tools',
    });
  });

  it('takes no answer of a CLI that never said which tools it offered', async () => {
    const { adapter } = fakeClaude([SERVER], [RESULT]);

    expect(await adapter.runStep({ ...STEP, gateway: [] })).toMatchObject({
      failure: 'other_tools',
    });
  });

  it('lets the CLI meet no connector while the address of the one it needs is unknown', async () => {
    const { adapter, seen } = fakeClaude([SERVER], [INIT, RESULT]);

    await adapter.readStepServers({
      ...STEP,
      own: [{ name: 'claude.ai Slack', address: null }],
      gateway: [],
    });

    const settings = JSON.parse(
      seen.args[seen.args.indexOf('--settings') + 1]!,
    ) as { allowedMcpServers?: unknown[] };
    expect(settings.allowedMcpServers).toBeDefined();
    expect(JSON.stringify(settings.allowedMcpServers)).not.toContain('http');
  });

  it.each([
    [
      'limited',
      {
        is_error: true,
        result: "You've hit your session limit · resets 3pm (Europe/Kyiv)",
      },
    ],
    [
      'signed_out',
      { is_error: true, result: 'Not logged in · Please run /login' },
    ],
    ['too_many_turns', { is_error: true, subtype: 'error_max_turns' }],
    ['no_answer', { is_error: false, result: 'Words only.' }],
  ])('tells why there is no answer: %s', async (failure, row) => {
    const { structured_output: _none, ...bare } = RESULT;
    const { adapter } = fakeClaude([SERVER], [INIT, { ...bare, ...row }]);

    expect(await adapter.runStep({ ...STEP, gateway: [] })).toMatchObject({
      failure,
      usage: { costUsd: 0.001 },
    });
  });

  it('reads the servers’ tools without asking anything', async () => {
    const { adapter, seen } = fakeClaude(
      [{ name: 'claude.ai Gmail', status: 'needs-auth' }],
      [],
    );

    expect(
      await adapter.readStepServers({
        ...STEP,
        own: [{ name: 'claude.ai Gmail', address: null }],
        gateway: [],
      }),
    ).toMatchObject([{ status: 'needs_sign_in', tools: [] }]);
    expect(seen.questions).toBe(0);
  });
});
