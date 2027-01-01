import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { RuntimeInfo } from '../../../auth/runtime';
import type * as environments from '../../../environments';
import { fakeKeychain } from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import type { ProjectsService } from '../../projects/services/projects.service';
import {
  type LoopbackMcpAnswer,
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../__tests__/loopback-mcp-server';
import {
  putServer,
  rewriteServer,
  tempListsStore,
} from '../__tests__/mcp-registry-fixtures';
import { McpClientPool } from './mcp-client-pool.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import { McpServerStoreService } from './mcp-server-store.service';
import {
  McpTrackerReadsService,
  type TrackerRead,
} from './mcp-tracker-reads.service';

const stand = vi.hoisted(() => ({ trackers: null as string | null }));
vi.mock('../../../environments', async (importOriginal) => {
  const actual = await importOriginal<typeof environments>();
  return {
    ...actual,
    environment: {
      ...actual.environment,
      standMode: true,
      get standTrackers() {
        return stand.trackers;
      },
    },
  };
});

const echo = (over: Partial<LoopbackMcpAnswer> = {}): LoopbackMcpAnswer => ({
  input: z.strictObject({ view: z.string(), limit: z.number().optional() }),
  answer: (args) => ({ args }),
  ...over,
});

describe('McpTrackerReadsService', () => {
  let store: McpServerStoreService;
  let reads: McpTrackerReadsService;
  let answers: Record<string, LoopbackMcpAnswer>;
  let server: LoopbackMcpServer;
  let close: () => void;
  let pool: McpClientPool;
  let offers: LoopbackMcpOffers;
  let held: Promise<string[]> | null;
  const off = new Map<string, string[]>();

  beforeEach(async () => {
    off.clear();
    held = null;
    answers = { ListIssues: echo(), CreateIssue: echo() };
    offers = { answers };
    server = await startLoopbackMcpServer(offers);
    stand.trackers = JSON.stringify({ linear: server.url });
    store = new McpServerStoreService({ root: tempDir('tracker-reads-') });
    const projects = {
      mcpRegistryDisabled: (id: string) =>
        held ?? Promise.resolve(off.get(id) ?? []),
    } as unknown as ProjectsService;
    const events = new McpRegistryEventBus();
    const secrets = new McpSecretsService(fakeKeychain().run);
    pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    const oauth = new McpOAuthService(store, secrets, events, {
      port: 47615,
    } as RuntimeInfo);
    const runtime = new McpServerRuntime(
      store,
      secrets,
      pool,
      projects,
      events,
      oauth,
      tempListsStore(),
    );
    close = () => pool.onApplicationShutdown();
    reads = new McpTrackerReadsService(store, runtime, projects, oauth);
    await putServer(store, null, 'linear', { kind: 'remote', url: server.url });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    close();
    stand.trackers = null;
    await server.close();
  });

  const read = (
    tool: string,
    args: Record<string, unknown> = { view: 'All' },
    needs: readonly string[] = [],
  ) => linearReader().then((reader) => reader({ tool, args, needs }));

  const linearReader = async (
    signal = new AbortController().signal,
  ): Promise<TrackerRead> => {
    const [connection] = await reads.connectionsOf('web');
    return reads.reader(connection!, ['web'], signal);
  };
  const LIST = { tool: 'ListIssues', args: { view: 'All' }, needs: [] };

  it('calls a reading tool, leaving out an argument it no longer takes', async () => {
    expect(await read('ListIssues', { view: 'All', select: ['x'] })).toEqual({
      args: { view: 'All' },
    });
  });

  it.each([
    ['a tool the list does not name', 'CreateIssue', undefined, []],
    ['a tool the server lost', 'RetrieveEntities', undefined, []],
    ['a needed argument the tool lost', 'ListIssues', undefined, ['filter']],
    ['an argument the tool wants and nobody knows', 'ListIssues', {}, []],
  ])('sends nothing for %s', async (_, tool, args, needs) => {
    await expect(read(tool, args, needs)).rejects.toMatchObject({
      code: 'TRACKER_TOOLS_CHANGED',
    });
    expect(server.toolCalls()).toBe(0);
  });

  it.each([true, 'destructive'] as const)(
    'sends nothing to a reading tool the server marks as writing (%s)',
    async (writes) => {
      answers.ListIssues = echo({ writes });

      await expect(read('ListIssues')).rejects.toMatchObject({
        code: 'TRACKER_TOOLS_CHANGED',
      });
      expect(server.toolCalls()).toBe(0);
    },
  );

  it('reads the marks again on a connection opened anew under the same press', async () => {
    const one = await linearReader();
    await one(LIST);
    answers.ListIssues = echo({ writes: true });
    close();

    await expect(one(LIST)).rejects.toMatchObject({
      code: 'TRACKER_TOOLS_CHANGED',
    });
    expect(server.toolCalls()).toBe(1);
  });

  it.each([
    ['switched off for the project', () => off.set('web', ['linear'])],
    [
      'given another address',
      () =>
        rewriteServer(store, null, 'linear', {
          kind: 'remote',
          url: `${server.url}/elsewhere`,
        }),
    ],
  ])(
    'sends nothing once the connection was %s while the server still listed its tools',
    async (_, change) => {
      const listed = Promise.withResolvers<void>();
      const one = await linearReader();
      offers.holdsMethod = { method: 'tools/list', until: listed.promise };
      const reading = one(LIST);
      await vi.waitFor(() => expect(server.toolLists()).toBe(1));
      await change();
      listed.resolve();

      await expect(reading).rejects.toMatchObject({
        code: 'TRACKER_NOT_READY',
      });
      expect(server.toolCalls()).toBe(0);
      expect(pool.lastOutcome('global/linear')?.ok).toBe(true);
    },
  );

  it('sends nothing to the address the connection was given after the press began', async () => {
    const other = await startLoopbackMcpServer({ answers });
    stand.trackers = JSON.stringify({ linear: server.url, jira: other.url });
    const unopened = await linearReader();
    const opened = await linearReader();
    await opened(LIST);

    await rewriteServer(store, null, 'linear', {
      kind: 'remote',
      url: other.url,
    });

    for (const one of [unopened, opened]) {
      await expect(one(LIST)).rejects.toMatchObject({
        code: 'TRACKER_NOT_READY',
      });
    }
    expect([server.toolCalls(), other.connects()]).toEqual([1, 0]);
    await other.close();
  });

  it('sends nothing once the project switched the connection off, in the middle of a press too', async () => {
    const one = await linearReader();
    await one(LIST);
    off.set('web', ['linear']);

    await expect(one(LIST)).rejects.toMatchObject({
      code: 'TRACKER_NOT_READY',
    });
    expect(server.toolCalls()).toBe(1);
  });

  it('opens nothing for a press that ran out of time', async () => {
    const press = new AbortController();
    const one = await linearReader(press.signal);
    const disabled = Promise.withResolvers<string[]>();
    held = disabled.promise;
    const reading = one(LIST);
    press.abort();
    await expect(reading).rejects.toMatchObject({ code: 'TRACKER_NO_ANSWER' });

    disabled.resolve([]);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    await expect(one(LIST)).rejects.toMatchObject({
      code: 'TRACKER_NO_ANSWER',
    });
    expect([server.connects(), server.toolLists()]).toEqual([0, 0]);
  });

  it('keeps the words of a failed answer out of the log and the connection’s state', async () => {
    const written: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
      written.push(String(line));
    });
    offers.refusesCalls = {
      status: 500,
      body: 'Secret plan could not be read',
    };

    await expect(read('ListIssues')).rejects.toMatchObject({
      code: 'TRACKER_NO_ANSWER',
    });

    expect(written.join('\n')).toContain('HTTP 500');
    expect(written.join('\n')).not.toMatch(/secret/i);
    expect(pool.lastOutcome('global/linear')?.error).toBe(
      'The server answered HTTP 500',
    );
  });

  it('tells no word of an answer that names no status, not even one shaped like a place', async () => {
    const written: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((line: unknown) => {
      written.push(String(line));
    });
    offers.refusesCalls = {
      status: 200,
      contentType: 'text/ECONNREFUSED secret-plan',
      body: 'ECONNREFUSED secret-plan',
    };

    await expect(read('ListIssues')).rejects.toMatchObject({
      code: 'TRACKER_NO_ANSWER',
    });

    expect(written).toHaveLength(1);
    expect(written.join('\n')).not.toMatch(/secret/i);
    expect(pool.lastOutcome('global/linear')?.error).toBe('Connection failed');
  });

  it('reaches no connection that is not a tracker', async () => {
    const other = await startLoopbackMcpServer({ answers });
    await putServer(store, null, 'other', { kind: 'remote', url: other.url });

    expect(
      (await reads.connectionsOf('web')).map(({ ref }) => ref.name),
    ).toEqual(['linear']);
    expect(other.connects()).toBe(0);
    await other.close();
  });

  it('knows a tracker by its real host outside a stand, never by a lookalike', async () => {
    stand.trackers = null;
    for (const [name, url] of [
      ['atlassian', 'https://mcp.atlassian.com/v1/sse'],
      ['lookalike', 'https://mcp.linear.app.evil.example/mcp'],
      ['plain', 'http://mcp.linear.app/mcp'],
    ] as const) {
      await putServer(store, 'web', name, { kind: 'remote', url });
    }

    expect(await reads.connectionsOf('web')).toMatchObject([
      {
        ref: { projectId: 'web', name: 'atlassian' },
        kind: 'jira',
        status: 'ready',
      },
    ]);
  });

  it('offers a project its own connection before the global ones, and one it switched off as off', async () => {
    await putServer(store, 'web', 'own', { kind: 'remote', url: server.url });
    off.set('web', ['linear']);

    expect(await reads.connectionsOf('web')).toMatchObject([
      {
        ref: { projectId: 'web', name: 'own' },
        kind: 'linear',
        status: 'ready',
      },
      {
        ref: { projectId: null, name: 'linear' },
        kind: 'linear',
        status: 'off',
      },
    ]);
  });
});
