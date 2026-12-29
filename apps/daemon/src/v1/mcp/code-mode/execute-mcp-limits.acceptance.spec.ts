import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Client } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { RuntimeInfo } from '../../../auth/runtime';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { ChatGrants } from '../../agents/services/chat-grants';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import type * as ReadRoots from '../../agents/utils/read-roots';
import {
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  type LoopbackMcpTasks,
  startLoopbackMcpServer,
} from '../../mcp-registry/__tests__/loopback-mcp-server';
import {
  McpClientPool,
  type McpServerLaunch,
} from '../../mcp-registry/services/mcp-client-pool.service';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import { McpServerProcesses } from '../../mcp-registry/services/mcp-server-processes.service';
import { RateLimitedError } from '../../mcp-registry/utils/connection-problem';
import { FakeMcpGateway } from '../__tests__/fake-mcp-gateway';
import {
  buildExecuteServer,
  cardOf,
  executeAnswerOf,
  executeCall,
  lendSink,
  MEMBER_ID,
  RUN_ID,
  type SinkOptions,
  waitFor,
} from './__tests__/execute-harness';
import { McpCapability } from './mcp/mcp.capability';
import { ScriptSandbox } from './script-sandbox';

/** While set, the folders a script may read are not known yet. */
const folders = vi.hoisted(() => ({ held: undefined as unknown }));
vi.mock('../../agents/utils/read-roots', async (original) => {
  const real = await original<typeof ReadRoots>();
  return {
    ...real,
    scriptReadRoots: async (
      ...args: Parameters<typeof real.scriptReadRoots>
    ) => {
      await folders.held;
      return real.scriptReadRoots(...args);
    },
  };
});

const sandbox = new ScriptSandbox();
const folder = mkdtempSync(join(tmpdir(), 'execute-mcp-limits-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
  return sandbox.onModuleDestroy();
});

/** A tracker whose calls are counted, answered or refused as each test says. */
interface Tracker {
  /** Tool calls the server received, by tool. */
  readonly received: string[];
  running: number;
  atOnce: number;
  /** While set, an answer waits for it. */
  held: Promise<void> | null;
  /** This many calls are refused first, with this text. */
  refusals: number;
  refusal: string;
  /** Whether `search_spans` is listed as read-only; read at every listing. */
  readOnly: boolean;
  onCall?: () => void;
  /** While set, the prompt `slow` waits for it. */
  heldPrompt?: Promise<void>;
}

function tracker(): Tracker {
  return {
    received: [],
    running: 0,
    atOnce: 0,
    held: null,
    refusals: 0,
    refusal: 'Burst rate limit exceeded. Please slow down.',
    readOnly: true,
  };
}

function trackerServer(state: Tracker): McpServer {
  const server = new McpServer({ name: 'linear', version: '1.0.0' });
  const answer = async (name: string) => {
    state.received.push(name);
    state.onCall?.();
    if (state.refusals > 0) {
      state.refusals -= 1;
      return {
        content: [{ type: 'text' as const, text: state.refusal }],
        isError: true,
      };
    }
    state.running += 1;
    state.atOnce = Math.max(state.atOnce, state.running);
    await state.held;
    state.running -= 1;
    return { content: [{ type: 'text' as const, text: name }] };
  };
  server.registerTool(
    'search_spans',
    {
      description: 'Reads.',
      inputSchema: { n: z.number().optional() },
      annotations: { readOnlyHint: state.readOnly },
    },
    () => answer('search_spans'),
  );
  server.registerTool(
    'create_issue',
    { description: 'Writes.', inputSchema: {} },
    () => answer('create_issue'),
  );
  server.registerPrompt('slow', {}, async () => {
    state.received.push('slow');
    await state.heldPrompt;
    return { messages: [] };
  });
  return server;
}

function build(service: McpGatewayService, sink: SinkOptions = {}) {
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const capability = new McpCapability(service);
  const waits: number[] = [];
  capability.wait = (ms) => {
    waits.push(ms);
    return Promise.resolve();
  };
  const built = buildExecuteServer(sandbox, modes, [], {
    service,
    grants: new ChatGrants(),
    capability,
  });
  const lent = lendSink(built.codeMode, {
    folder,
    decide: () => true,
    ...sink,
  });
  const execute = (code: string) =>
    executeCall(built.server, code).then(executeAnswerOf);
  return {
    capability,
    waits,
    execute,
    approvals: built.approvals,
    sink: built.codeMode.sinkFor(RUN_ID, MEMBER_ID)!,
    ...lent,
  };
}

function inProcess(state: Tracker, sink?: SinkOptions) {
  return build(
    new FakeMcpGateway(
      new Map([['linear', () => trackerServer(state)]]),
    ) as unknown as McpGatewayService,
    sink,
  );
}

/** The in-process tracker, its `tools/list` answered 429 whenever `refused` says so. */
class ListingRefused extends FakeMcpGateway {
  constructor(
    state: Tracker,
    private readonly refused: () => boolean,
  ) {
    super(new Map([['linear', () => trackerServer(state)]]));
  }

  override use<T>(
    runId: string,
    memberId: string,
    name: string,
    work: (client: Client) => Promise<T>,
  ): Promise<{ value: T } | null> {
    return super.use(runId, memberId, name, (client) => {
      const listTools = client.listTools.bind(client);
      client.listTools = (...args) =>
        this.refused()
          ? Promise.reject(new RateLimitedError('Too many requests (HTTP 429)'))
          : listTools(...args);
      return work(client);
    });
  }
}

describe('execute — calls of one server', () => {
  it('are sent six at once, and the script log says how many waited', async () => {
    const state = tracker();
    let release = (): void => undefined;
    state.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { execute } = inProcess(state);

    const answered = execute(
      'await Promise.all(Array.from({ length: 10 }, (_, n) => mcp.linear.search_spans({ n }))); return 1;',
    );
    await waitFor(
      () => (state.received.length === 6 ? true : undefined),
      'six calls at the server',
    );
    release();
    const answer = await answered;

    expect(state.received).toHaveLength(10);
    expect(state.atOnce).toBe(6);
    expect(answer.logs).toEqual([
      'mcp: 4 calls to linear waited for a free place, 6 at a time',
    ]);
  });

  it('are not sent once the script they waited in is over', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal = 'no such team';
    // Never settles: the calls at the server stay out until the script ends.
    state.held = new Promise<void>(() => {});
    const { execute } = inProcess(state);

    const answer = await execute(
      'await Promise.all(Array.from({ length: 10 }, () => mcp.linear.create_issue({})));',
    );

    expect(answer.error?.message).toBe('no such team');
    await waitFor(
      () => (state.received.length === 7 ? true : undefined),
      'the call that took the freed place',
    );
    expect(state.received).toHaveLength(7);
    // The one refused, six at the server with no word yet, three never sent.
    expect(answer.started?.calls).toMatchObject([
      { state: 'failed', answer: 'no such team' },
      { state: 'unknown', times: 6 },
      { state: 'failed', times: 3 },
    ]);
  });

  it('are not sent after the script was handed back, and the agent is told which', async () => {
    const state = tracker();
    let release = (): void => undefined;
    state.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { execute, deliverLater } = inProcess(state, {
      toolCallDeadlineMs: 1000,
    });

    const answer = await execute(
      'await Promise.all([...Array.from({ length: 6 }, (_, n) => mcp.linear.search_spans({ n })), mcp.linear.create_issue({})]);',
    );
    release();
    await waitFor(
      () => (deliverLater.mock.calls.length >= 6 ? true : undefined),
      'the results of the six calls at the server',
    );

    expect(answer.error?.kind).toBe('waiting');
    expect(answer.error?.message).toContain(
      'make them again if they are still needed:\n- mcp.call("linear","create_issue",{})',
    );
    expect(state.received).toEqual(
      Array.from({ length: 6 }, () => 'search_spans'),
    );
    const told = deliverLater.mock.calls.map(([, text]) => text);
    expect(told).toHaveLength(6);
    expect(told.join('\n')).not.toContain('create_issue');
  });

  it('are told as never sent when only reads kept them waiting', async () => {
    const state = tracker();
    state.heldPrompt = new Promise<void>(() => {});
    const { execute } = inProcess(state, { toolCallDeadlineMs: 1000 });

    const answer = await execute(
      "await Promise.all([...Array.from({ length: 6 }, () => mcp.linear.prompts.get('slow')), mcp.linear.create_issue({})]);",
    );

    expect(answer.error?.kind).toBe('timeout');
    expect(answer.error?.message).toContain('create_issue');
    expect(answer.waiting).toBeUndefined();
    expect(state.received).toEqual(Array.from({ length: 6 }, () => 'slow'));
  });

  it.each([
    ['its connection opens', 'connection'],
    ['the tools are read', 'listing'],
  ] as const)(
    'are not sent after the hand-back when one that has its place still waits until %s',
    async (_label, held) => {
      const state = tracker();
      let release = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const asked = vi.fn();
      class HeldGateway extends FakeMcpGateway {
        override async use<T>(
          runId: string,
          memberId: string,
          name: string,
          work: (client: Client) => Promise<T>,
        ): Promise<{ value: T } | null> {
          if (held === 'connection') {
            asked();
            await gate;
          }
          return super
            .use(runId, memberId, name, (client) => {
              const listTools = client.listTools.bind(client);
              client.listTools = async (...args) => {
                if (held === 'listing') {
                  asked();
                  await gate;
                }
                return listTools(...args);
              };
              return work(client);
            })
            .finally(ended);
        }
      }
      const ended = vi.fn();
      const { execute, deliverLater } = build(
        new HeldGateway(
          new Map([['linear', () => trackerServer(state)]]),
        ) as unknown as McpGatewayService,
        { toolCallDeadlineMs: 1000 },
      );

      const answer = await execute(
        held === 'connection'
          ? "return await Promise.all([mcp.linear.create_issue({}), mcp.linear.prompts.get('slow')]);"
          : 'return await mcp.linear.create_issue({});',
      );
      const opened = asked.mock.calls.length;
      release();
      await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(opened));

      expect(state.received).toEqual([]);
      expect(answer.error?.kind).toBe('timeout');
      expect(answer.error?.message).toContain(
        'make them again if they are still needed:\n- mcp.call("linear","create_issue",{})',
      );
      expect(deliverLater).not.toHaveBeenCalled();
    },
  );

  it.each(['its row is written', 'the folders are read'])(
    'are not sent after the hand-back when one still waits until %s',
    async (until) => {
      const state = tracker();
      let release = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { execute, sink } = inProcess(state, {
        toolCallDeadlineMs: 1000,
        // The card of the other call is what the script is handed back on.
        decide: (name) => (name.endsWith('update_task') ? null : true),
      });
      if (until === 'the folders are read') {
        folders.held = gate;
      } else {
        const persist = sink.persist;
        sink.persist = async (...row) => {
          if (String(row[3].name).endsWith('create_issue')) {
            await gate;
          }
          return persist(...row);
        };
      }

      const answer = await execute(
        "await Promise.all([geniro.update_task({ id: 't1' }), mcp.linear.create_issue({})]);",
      );
      release();
      folders.held = undefined;
      await new Promise((resolve) => {
        setTimeout(resolve, 150);
      });

      expect(answer.error?.kind).toBe('waiting');
      expect(answer.waiting?.tool).toBe('update_task');
      expect(answer.error?.message).toContain(
        'make them again if they are still needed:\n- mcp.call("linear","create_issue",{})',
      );
      expect(state.received).toEqual([]);
    },
  );

  it('are not sent after the hand-back when one the user allowed before it still waits for its place', async () => {
    const state = tracker();
    let release = (): void => undefined;
    state.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { execute, rows, approvals, deliverLater } = inProcess(state, {
      toolCallDeadlineMs: 1000,
      decide: (name) => (name.endsWith('create_issue') ? null : true),
    });

    const answering = execute(
      'await Promise.all([...Array.from({ length: 6 }, (_, n) => mcp.linear.search_spans({ n })), mcp.linear.create_issue({})]);',
    );
    const card = await cardOf(rows);
    approvals.resolve(RUN_ID, String(card.payload.id), true);
    const answer = await answering;
    release();
    await waitFor(
      () => (deliverLater.mock.calls.length >= 6 ? true : undefined),
      'the results of the six calls at the server',
    );

    expect(answer.error?.message).toContain(
      'make them again if they are still needed:\n- mcp.call("linear","create_issue",{})',
    );
    expect(state.received).not.toContain('create_issue');
  });

  it('are not told as never sent when the user had denied them', async () => {
    const state = tracker();
    state.held = new Promise<void>(() => {});
    const { execute } = inProcess(state, {
      toolCallDeadlineMs: 1000,
      decide: (name) => !name.endsWith('create_issue'),
    });

    const answer = await execute(
      'await mcp.linear.create_issue({}).catch(() => 0); return await mcp.linear.search_spans({});',
    );

    expect(answer.error?.kind).toBe('waiting');
    expect(answer.error?.message).not.toContain('create_issue');
  });

  it('are still sent when the user allows one after the script was handed back', async () => {
    const state = tracker();
    const { execute, rows, approvals } = inProcess(state, {
      toolCallDeadlineMs: 1000,
      decide: () => null,
    });

    const answer = await execute('return await mcp.linear.create_issue({});');
    const card = await cardOf(rows);
    expect(answer.error?.kind).toBe('waiting');
    expect(state.received).toEqual([]);
    approvals.resolve(RUN_ID, String(card.payload.id), true);

    await waitFor(
      () => (state.received.length > 0 ? true : undefined),
      'the allowed call',
    );
    expect(state.received).toEqual(['create_issue']);
  });

  it('say nothing in the log when none waited', async () => {
    const { execute } = inProcess(tracker());

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.logs).toEqual([]);
  });
});

describe('execute — a call refused for coming too often', () => {
  it('of a read-only tool is sent again after 1 and 2 seconds', async () => {
    const state = tracker();
    state.refusals = 2;
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([1000, 2000]);
    expect(state.received).toHaveLength(3);
    expect(answer.logs).toEqual([
      'mcp: 1 call to linear sent again after a rate limit',
    ]);
  });

  it('is given up after three more attempts, with what the server said', async () => {
    const state = tracker();
    state.refusals = 10;
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toBe(state.refusal);
    expect(waits).toEqual([1000, 2000, 4000]);
    expect(state.received).toHaveLength(4);
  });

  it('is not given up while the server lets the script’s other calls through', async () => {
    let refusals = 5;
    let arrived = 0;
    let open = false;
    const held: (() => void)[] = [];
    const server = (): McpServer => {
      const built = new McpServer({ name: 'linear', version: '1.0.0' });
      built.registerTool(
        'search_spans',
        {
          description: 'Reads.',
          inputSchema: { n: z.number() },
          annotations: { readOnlyHint: true },
        },
        async ({ n }) => {
          if (n === 0) {
            if (refusals > 0) {
              refusals -= 1;
              return {
                content: [{ type: 'text', text: 'Burst rate limit exceeded.' }],
                isError: true,
              };
            }
            open = true;
            held.splice(0).forEach((release) => release());
          } else {
            arrived += 1;
            if (!open) {
              await new Promise<void>((resolve) => {
                held.push(resolve);
              });
            }
          }
          return { content: [{ type: 'text', text: 'read' }] };
        },
      );
      return built;
    };
    const { capability, execute } = build(
      new FakeMcpGateway(
        new Map([['linear', server]]),
      ) as unknown as McpGatewayService,
    );
    // Each wait lets one other call through, and ends once the next one has its place.
    capability.wait = async () => {
      const before = arrived;
      held.shift()?.();
      await waitFor(
        () => (arrived > before ? true : undefined),
        'the next call',
      );
    };

    const answer = await execute(
      'const all = await Promise.all(Array.from({ length: 20 }, (_, n) => mcp.linear.search_spans({ n }))); return all.length;',
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toBe(20);
  });

  it('is not given up while the server answers the script’s prompts', async () => {
    const state = tracker();
    state.refusals = 4;
    let release = (): void => undefined;
    state.heldPrompt = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { capability, execute, waits } = inProcess(state);
    capability.wait = async (ms) => {
      waits.push(ms);
      await waitFor(
        () => (state.received.includes('slow') ? true : undefined),
        'the prompt at the server',
      );
      release();
    };

    const answer = await execute(
      "const [read] = await Promise.all([mcp.linear.search_spans({}), mcp.linear.prompts.get('slow')]); return read;",
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([1000, 1000, 2000, 4000]);
  });

  it('waits what the server asks for instead', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal = 'rate limit reached, retry after 12 s';
    const { execute, waits } = inProcess(state);

    await execute('return await mcp.linear.search_spans({});');

    expect(waits).toEqual([12_000]);
  });

  it('is not waited for when the server asks for more than a minute', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal = 'rate limit reached, retry after 3600 s';
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toContain('retry after 3600 s');
    expect(waits).toEqual([]);
    expect(state.received).toHaveLength(1);
  });

  it('is sent again when listing the tools to check it was refused the same way', async () => {
    const state = tracker();
    state.refusals = 1;
    let refusals = 1;
    const { execute, waits } = build(
      new ListingRefused(
        state,
        () => refusals-- > 0,
      ) as unknown as McpGatewayService,
    );

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([1000, 1000]);
  });

  it('holds a call back no longer than its own waits while the tools cannot be listed, whatever else gets through', async () => {
    const state = tracker();
    state.readOnly = false;
    let listed = 0;
    const { capability, execute, waits } = build(
      new ListingRefused(
        state,
        () => listed++ > 0,
      ) as unknown as McpGatewayService,
    );
    let release = (): void => undefined;
    const holdNext = (): void => {
      state.held = new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    state.onCall = () => {
      if (state.received.length === 2) {
        holdNext();
      }
      if (state.received.at(-1) === 'search_spans') {
        state.held = null;
        release();
      }
    };
    // Each wait lets one more create_issue be answered.
    capability.wait = async (ms) => {
      waits.push(ms);
      await waitFor(
        () => (state.running > 0 ? true : undefined),
        'a call at the server',
      );
      const before = state.received.length;
      const answerIt = release;
      holdNext();
      answerIt();
      await waitFor(
        () => (state.received.length > before ? true : undefined),
        'the next call',
      );
    };

    const answer = await execute(
      'await mcp.linear.create_issue({}); const others = (async () => { for (let n = 0; n < 6; n += 1) await mcp.linear.create_issue({}); })(); const own = await mcp.linear.search_spans({}); await others; return own;',
    );

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it('of a tool that is not read-only is never sent again', async () => {
    const state = tracker();
    state.refusals = 1;
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.create_issue({});');

    expect(answer.error?.message).toBe(state.refusal);
    expect(state.received).toEqual(['create_issue']);
    expect(waits).toEqual([]);
    expect(answer.started?.calls).toMatchObject([{ state: 'unknown' }]);
  });

  it('is not judged by the hint an earlier call was sent under', async () => {
    const state = tracker();
    state.onCall = () => {
      if (state.received.length === 1) {
        state.readOnly = false;
      } else {
        state.readOnly = true;
        state.refusals = 1;
      }
    };
    const { execute, waits } = inProcess(state);

    const answer = await execute(
      'await mcp.linear.search_spans({ n: 1 }); return await mcp.linear.search_spans({ n: 2 });',
    );

    expect(answer.error?.message).toBe(state.refusal);
    expect(state.received).toHaveLength(2);
    expect(waits).toEqual([]);
  });

  it('is not sent again once its tool was seen without the hint in the script', async () => {
    const state = tracker();
    state.readOnly = false;
    state.onCall = () => {
      state.readOnly = true;
      state.refusals = state.received.length === 1 ? 0 : 1;
    };
    const { execute, waits } = inProcess(state);

    const answer = await execute(
      'await mcp.linear.search_spans({ n: 1 }); return await mcp.linear.search_spans({ n: 2 });',
    );

    expect(answer.error?.message).toBe(state.refusal);
    expect(state.received).toHaveLength(2);
    expect(waits).toEqual([]);
  });

  it('of a tool listed as writing when it was sent is not sent again, though it is read-only by the time it is refused', async () => {
    const state = tracker();
    state.readOnly = false;
    state.refusals = 1;
    state.onCall = () => {
      state.readOnly = true;
    };
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toBe(state.refusal);
    expect(state.received).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it('of a tool that stopped being read-only during the wait is not sent again', async () => {
    const state = tracker();
    state.refusals = 10;
    const { capability, execute } = inProcess(state);
    let waited = 0;
    capability.wait = () => {
      waited += 1;
      state.readOnly = waited < 2;
      return Promise.resolve();
    };

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toBe(state.refusal);
    // The first wait ended with the tool still read-only, the second did not.
    expect(state.received).toHaveLength(2);
    expect(waited).toBe(2);
  });

  it('is not one whose arguments were refused, whatever the argument is called', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal =
      "Invalid arguments: field 'rate_limit' must be an integer, rate_limit exceeded 100";
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(state.received).toHaveLength(1);
    expect(waits).toEqual([]);
    expect(answer.error?.message).toContain(state.refusal);
    expect(answer.error?.message).toContain(
      'Its signature:\nmcp.linear.search_spans(',
    );
  });
});

describe('execute — a server answering 429', () => {
  const servers: LoopbackMcpServer[] = [];
  const pools: McpClientPool[] = [];

  afterEach(async () => {
    pools.splice(0).forEach((pool) => pool.onApplicationShutdown());
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  async function overHttp(offers: LoopbackMcpOffers) {
    const offered: LoopbackMcpOffers = {
      tools: ['search_spans', 'create_issue'],
      readOnlyTools: ['search_spans'],
      ...offers,
    };
    const server = await startLoopbackMcpServer(offered);
    servers.push(server);
    const pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    pools.push(pool);
    const launch: McpServerLaunch = {
      id: 'global/linear',
      revision: 'rev-1',
      definition: 'file-1',
      key: 'rev-1',
      secrets: [],
      remote: { url: server.url, transport: 'streamable-http', headers: {} },
    };
    const built = build({
      offeredNames: () => ['linear'],
      copiesOff: () => new Map(),
      use: async (
        _runId: string,
        _memberId: string,
        _name: string,
        work: Parameters<McpClientPool['use']>[1],
      ) => ({ value: await pool.use(launch, work) }),
    } as unknown as McpGatewayService);
    return { ...built, server, pool, offered };
  }

  it('sends a read again after the Retry-After of its header, and keeps the server it reached', async () => {
    const { execute, waits, server, pool } = await overHttp({
      refusesCalls: { status: 429, retryAfter: '5', times: 1 },
    });

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([5000]);
    expect(server.connects()).toBe(1);
    expect(pool.lastOutcome('global/linear')).toMatchObject({ ok: true });
  });

  it('reads the tools anew before it sends one again, though the server lets the list be kept', async () => {
    const { capability, execute, server, offered } = await overHttp({
      refusesCalls: { status: 429 },
      toolsTtlMs: 3_600_000,
    });
    capability.wait = () => {
      offered.readOnlyTools = [];
      return Promise.resolve();
    };

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toContain('Too many requests (HTTP 429)');
    expect(server.toolCalls()).toBe(1);
  });

  it('makes no second task when following the one it was given is refused', async () => {
    const { execute, waits, server } = await overHttp({
      tasks: {},
      refusesCalls: { status: 429, method: 'tasks/get', times: 1 },
    });

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toContain('Too many requests (HTTP 429)');
    expect(answer.started?.calls).toMatchObject([{ state: 'unknown' }]);
    expect(server.toolCalls()).toBe(1);
    expect(waits).toEqual([]);
  });

  /** `search_spans` is refused `times` times; `list_spans` is taken as a task during its first wait. */
  async function besideATask(times: number) {
    const tasks: LoopbackMcpTasks = { endsAtPoll: Infinity };
    const built = await overHttp({
      tools: ['search_spans', 'list_spans'],
      readOnlyTools: ['search_spans', 'list_spans'],
      tasks,
      refusesCalls: { status: 429, tool: 'search_spans', times },
    });
    let start = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    const use = built.pool.use.bind(built.pool);
    let uses = 0;
    vi.spyOn(built.pool, 'use').mockImplementation(async (launch, work) => {
      uses += 1;
      if (uses === 2) {
        await started;
      }
      return use(launch, work);
    });
    const polls = () => built.server.taskRequests().length;
    const polled = (count: number) =>
      waitFor(
        () => (polls() >= count ? true : undefined),
        'the task being followed',
      );
    return { ...built, tasks, start, polls, polled };
  }

  it('does not give a read up while the server takes another as a task, before that one ends', async () => {
    const { capability, execute, waits, tasks, start, polled } =
      await besideATask(4);
    capability.wait = async (ms) => {
      waits.push(ms);
      start();
      await polled(1);
      if (waits.length === 4) {
        tasks.endsAtPoll = 1;
      }
    };

    const answer = await execute(
      'return await Promise.all([mcp.linear.search_spans({}), mcp.linear.list_spans({})]);',
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual([
      'search_spans via task',
      'list_spans via task',
    ]);
    expect(waits).toEqual([1000, 1000, 2000, 4000]);
  });

  it('gives a read up when the server only finishes a task it took before', async () => {
    const { capability, execute, waits, tasks, start, polls, polled } =
      await besideATask(Infinity);
    capability.wait = async (ms) => {
      waits.push(ms);
      start();
      await polled(1);
      if (waits.length === 3) {
        tasks.endsAtPoll = 1;
        await polled(polls() + 1);
      }
    };

    const answer = await execute(
      'return await Promise.all([mcp.linear.search_spans({}), mcp.linear.list_spans({})]);',
    );

    expect(answer.error?.message).toContain('Too many requests (HTTP 429)');
    expect(waits).toEqual([1000, 1000, 2000, 4000]);
  });

  it('tells a refused write as one that may have run, sent once', async () => {
    const { execute, server } = await overHttp({
      refusesCalls: { status: 429 },
    });

    const answer = await execute('return await mcp.linear.create_issue({});');

    expect(answer.error?.message).toContain('Too many requests (HTTP 429)');
    expect(answer.started?.calls).toMatchObject([{ state: 'unknown' }]);
    expect(server.toolCalls()).toBe(1);
  });

  it('lets sixty reads through a server that takes six at a time', async () => {
    const { capability, execute, server } = await overHttp({
      callLimit: { calls: 6, windowMs: 100 },
    });
    capability.wait = (ms, signal) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('stopped'));
        });
      });
    capability.rateLimitWaitsMs = [150, 300, 600];

    const answer = await execute(
      'const all = await Promise.all(Array.from({ length: 60 }, () => mcp.linear.search_spans({}))); return all.length;',
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toBe(60);
    expect(server.toolCalls()).toBeGreaterThan(60);
  });
});
