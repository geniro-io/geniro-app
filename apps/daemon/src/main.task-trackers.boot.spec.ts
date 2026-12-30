import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  afterAllDaemon,
  beforeAllDaemon,
  bootDaemon,
  type BootedDaemon,
  stopDaemon,
} from './__tests__/boot-daemon';
import {
  type PullRequestAgent,
  writePullRequestAgent,
} from './__tests__/pull-request-agent';
import {
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from './v1/mcp-registry/__tests__/loopback-mcp-server';
import { putServer } from './v1/mcp-registry/__tests__/mcp-registry-fixtures';
import { McpServerStoreService } from './v1/mcp-registry/services/mcp-server-store.service';
import {
  fakeLinear,
  type FakeLinearIssue,
  linearIssue,
} from './v1/task-trackers/__tests__/fake-linear';
import type { TaskWire } from './v1/tasks/tasks.types';

/**
 * Boots the real daemon with a connected tracker and asks it over HTTP, as the
 * window and a paired phone do: who may press what, and that nothing but a
 * press reads an issue.
 */

/** A whole turn of a real daemon and of its agent's process. */
const TURN_LIMIT_MS = 60_000;

const LINEAR = { projectId: null, name: 'linear' };
/** What the gateway stamps on a paired device's request. */
const PHONE = { 'x-geniro-via': 'remote' };

let root: string;
let linear: LoopbackMcpServer;
let issues: FakeLinearIssue[];
let env: Record<string, string>;
let daemon: BootedDaemon;
let projectId: string;
let folder: string;
let agent: PullRequestAgent;

async function call<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T }> {
  const { host, port, token } = daemon.info;
  const res = await fetch(`http://${host}:${port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text === '' ? null : JSON.parse(text)) as T,
  };
}

const cards = async (): Promise<TaskWire[]> =>
  (await call<TaskWire[]>('GET', `/v1/tasks?projectId=${projectId}`)).body;

async function makeProject(): Promise<string> {
  const created = await call<{ id: string }>('POST', '/v1/projects', {
    name: 'Web',
    folder,
    taskKey: 'WEB',
  });
  expect(created.status).toBe(201);
  return created.body.id;
}

const takeAll = (): Promise<{ status: number }> =>
  call('POST', '/v1/task-trackers/take', {
    projectId,
    connection: LINEAR,
    issueIds: issues.map(({ id }) => id),
  });

const linkedCard = async (): Promise<TaskWire> =>
  (await cards()).find(({ tracker }) => tracker !== null)!;

/** Starts a card in its project's folder and waits for the agent's whole turn. */
async function work(
  card: TaskWire,
  startedBy: 'user' | 'autopilot',
): Promise<void> {
  const started = await call<TaskWire>('POST', `/v1/tasks/${card.id}/runs`, {
    from: card.status,
    checkout: true,
    startedBy,
    ...(startedBy === 'user' ? { checkoutConfirmed: true } : {}),
  });
  expect(started.body).toMatchObject({ runId: expect.any(String) });
  await expect
    .poll(
      async () =>
        (
          await call<{ id: string; status: string }[]>('GET', '/v1/chats')
        ).body.find(({ id }) => id === started.body.runId)?.status,
    )
    .toBe('completed');
}

const refresh = (taskId: string): Promise<{ body: { unchanged: string[] } }> =>
  call<{ unchanged: string[] }>('POST', '/v1/task-trackers/refresh', {
    taskIds: [taskId],
  });

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-trackers-spec-')));
  const userData = join(root, 'user-data');
  folder = join(root, 'project');
  const agents = join(root, 'agents');
  for (const dir of [userData, folder, agents]) {
    mkdirSync(dir);
  }
  issues = [linearIssue('ENG-142'), linearIssue('ENG-147')];
  linear = await startLoopbackMcpServer({ answers: fakeLinear(issues) });
  await putServer(
    new McpServerStoreService({ root: join(userData, 'mcp-servers') }),
    null,
    'linear',
    { kind: 'remote', url: linear.url },
  );
  agent = writePullRequestAgent(agents);
  env = {
    GENIRO_STAND: '1',
    GENIRO_STAND_TRACKERS: JSON.stringify({ linear: linear.url }),
    GENIRO_CLI_PATHS: agent.cliPaths,
  };
  daemon = await bootDaemon(userData, env);
  projectId = await makeProject();
});

afterAllDaemon(async () => {
  if (daemon !== undefined) {
    await stopDaemon(daemon.child);
  }
  await linear?.close();
  rmSync(root, { recursive: true, force: true });
});

describe('a tracker behind the real routes', () => {
  it('lets a paired phone list, take, refresh and unlink, and refuses it Connect; without the launch token nobody reads', async () => {
    const list = { projectId, connection: LINEAR };
    const refused = await call('POST', '/v1/task-trackers/issues', list, {
      authorization: 'Bearer somebody',
    });
    expect([refused.status, linear.toolCalls()]).toEqual([403, 0]);
    const connect = '/v1/mcp-registry/trackers/linear/connect';
    expect((await call('POST', connect, undefined, PHONE)).status).toBe(403);
    expect((await call('POST', connect)).status).toBe(200);

    const listed = await call<{ issues: { id: string; key: string }[] }>(
      'POST',
      '/v1/task-trackers/issues',
      list,
      PHONE,
    );
    expect(listed.status).toBe(200);
    expect(listed.body.issues).toHaveLength(2);
    const taken = await call<{ added: { taskId: string }[] }>(
      'POST',
      '/v1/task-trackers/take',
      { ...list, issueIds: listed.body.issues.map(({ id }) => id) },
      PHONE,
    );
    expect(taken.body.added).toHaveLength(2);

    const [first] = await cards();
    issues.find(({ identifier }) => identifier === first!.sourceRef)!.title =
      'Renamed';
    const refreshed = await call<{ updated: string[] }>(
      'POST',
      '/v1/task-trackers/refresh',
      { taskIds: [first!.id] },
      PHONE,
    );
    expect(refreshed.body.updated).toEqual([first!.id]);
    const unlinked = await call<TaskWire>(
      'POST',
      '/v1/task-trackers/unlink',
      { taskId: first!.id },
      PHONE,
    );
    expect(unlinked.body).toMatchObject({ title: 'Renamed', tracker: null });
  });

  describe('once the daemon is started again', () => {
    let linked: TaskWire;
    let before: number;

    beforeAllDaemon(async () => {
      await takeAll();
      linked = await linkedCard();
      before = linear.toolCalls();
      await stopDaemon(daemon.child);
      daemon = await bootDaemon(join(root, 'user-data'), env);
    });

    it('reads no issue at the boot, for an open board or card, a moved project or an armed autopilot’s look at its queue', async () => {
      await call('GET', '/v1/mcp-registry/overview');
      await call('GET', `/v1/task-trackers/connections?projectId=${projectId}`);
      await call('POST', '/v1/tasks/reconcile', { projectId });
      await call('GET', `/v1/tasks/${linked.id}`);
      const armed = await call('PATCH', `/v1/projects/${projectId}`, {
        autopilotEnabled: true,
        autopilotIntakeStatus: 'backlog',
      });
      expect(armed.status).toBe(200);
      const queue = await call('GET', `/v1/projects/${projectId}/queue`);
      expect(queue.status).toBe(200);
      expect(linear.toolCalls()).toBe(before);
    });

    it(
      'reads no issue for a started run, whose own token opens no tracker route, and one at a press',
      async () => {
        await call('PATCH', `/v1/tasks/${linked.id}`, { agentKind: 'claude' });
        await work(linked, 'user');
        expect(linear.toolCalls()).toBe(before);

        const { url, authorization } = agent.endpoint(folder);
        const own = await fetch(url, {
          method: 'POST',
          headers: {
            authorization,
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        expect(own.status).toBe(200);
        for (const [path, body] of [
          ['issues', { projectId, connection: LINEAR }],
          ['take', { projectId, connection: LINEAR, issueIds: ['x'] }],
          ['refresh', { taskIds: [linked.id] }],
          ['unlink', { taskId: linked.id }],
        ] as const) {
          const asAgent = await call(
            'POST',
            `/v1/task-trackers/${path}`,
            body,
            { authorization },
          );
          expect([path, asAgent.status]).toEqual([path, 403]);
        }
        expect(linear.toolCalls()).toBe(before);

        expect((await refresh(linked.id)).body.unchanged).toEqual([linked.id]);
        expect(linear.toolCalls()).toBe(before + 1);
      },
      TURN_LIMIT_MS,
    );
  });
});

/**
 * A stand hands the autopilot nothing, so this daemon is none: it knows Linear
 * by its real address, and every request it makes for that address is led to the
 * loopback server. A request for any other host outside this Mac is refused.
 */
describe('the autopilot at work', () => {
  beforeAllDaemon(async () => {
    await stopDaemon(daemon.child);
    const userData = join(root, 'real-user-data');
    mkdirSync(userData);
    const hook = join(root, 'to-loopback.cjs');
    const loaded = join(root, 'to-loopback.loaded');
    writeFileSync(
      hook,
      `const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.host === 'mcp.linear.app') return real(${JSON.stringify(linear.url)}, init);
  return url.hostname === '127.0.0.1' ? real(input, init) : Promise.reject(new TypeError('fetch failed'));
};
require('node:fs').writeFileSync(${JSON.stringify(loaded)}, '');
`,
    );
    await putServer(
      new McpServerStoreService({ root: join(userData, 'mcp-servers') }),
      null,
      'linear',
      { kind: 'remote', url: 'https://mcp.linear.app/mcp' },
    );
    daemon = await bootDaemon(userData, {
      GENIRO_CLI_PATHS: agent.cliPaths,
      NODE_OPTIONS: `--require "${hook}"`,
    });
    expect(existsSync(loaded)).toBe(true);
    projectId = await makeProject();
  });

  it(
    'reads no issue for a card it starts and works to the end, though a press then does',
    async () => {
      expect((await takeAll()).status).toBe(200);
      const card = await linkedCard();
      await call('PATCH', `/v1/tasks/${card.id}`, { agentKind: 'claude' });
      await call('PATCH', `/v1/projects/${projectId}`, {
        autopilotEnabled: true,
        autopilotIntakeStatus: card.status,
      });
      const before = linear.toolCalls();

      const queue = await call<{ eligible: unknown[] }>(
        'GET',
        `/v1/projects/${projectId}/queue`,
      );
      expect(JSON.stringify(queue.body.eligible)).toContain(card.id);
      await work(card, 'autopilot');
      expect(linear.toolCalls()).toBe(before);

      expect((await refresh(card.id)).body.unchanged).toEqual([card.id]);
      expect(linear.toolCalls()).toBe(before + 1);
    },
    TURN_LIMIT_MS,
  );
});
