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
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../__tests__/loopback-mcp-server';
import { putServer, tempListsStore } from '../__tests__/mcp-registry-fixtures';
import { McpClientPool } from './mcp-client-pool.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import { McpServerStoreService } from './mcp-server-store.service';
import { McpTrackerReadsService } from './mcp-tracker-reads.service';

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
  const off = new Map<string, string[]>();

  beforeEach(async () => {
    off.clear();
    answers = { ListIssues: echo(), CreateIssue: echo() };
    server = await startLoopbackMcpServer({ answers });
    stand.trackers = JSON.stringify({ linear: server.url });
    store = new McpServerStoreService({ root: tempDir('tracker-reads-') });
    const projects = {
      mcpRegistryDisabled: (id: string) => Promise.resolve(off.get(id) ?? []),
    } as unknown as ProjectsService;
    const events = new McpRegistryEventBus();
    const secrets = new McpSecretsService(fakeKeychain().run);
    const pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    const runtime = new McpServerRuntime(
      store,
      secrets,
      pool,
      projects,
      events,
      new McpOAuthService(store, secrets, events, {
        port: 47615,
      } as RuntimeInfo),
      tempListsStore(),
    );
    close = () => pool.onApplicationShutdown();
    reads = new McpTrackerReadsService(store, runtime, projects);
    await putServer(store, null, 'linear', { kind: 'remote', url: server.url });
  });

  afterEach(async () => {
    close();
    stand.trackers = null;
    await server.close();
  });

  const read = (
    tool: string,
    args: Record<string, unknown> = { view: 'All' },
    needs: readonly string[] = [],
    name = 'linear',
  ) =>
    reads.reader(
      { projectId: null, name },
      new AbortController().signal,
    )({ tool, args, needs });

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

  it('sends nothing to a reading tool the server marks as writing', async () => {
    answers.ListIssues = echo({ writes: true });

    await expect(read('ListIssues')).rejects.toMatchObject({
      code: 'TRACKER_TOOLS_CHANGED',
    });
    expect(server.toolCalls()).toBe(0);
  });

  it('reaches no connection that is not a tracker', async () => {
    const other = await startLoopbackMcpServer({ answers });
    await putServer(store, null, 'other', { kind: 'remote', url: other.url });

    await expect(
      read('ListIssues', undefined, [], 'other'),
    ).rejects.toMatchObject({ code: 'TRACKER_NOT_READY' });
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

    expect(await reads.connectionsOf('web')).toEqual([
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

    expect(await reads.connectionsOf('web')).toEqual([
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
