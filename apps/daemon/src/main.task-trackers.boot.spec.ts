import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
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
import { writePullRequestAgent } from './__tests__/pull-request-agent';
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

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-trackers-spec-')));
  const userData = join(root, 'user-data');
  const folder = join(root, 'project');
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
  env = {
    GENIRO_STAND: '1',
    GENIRO_STAND_TRACKERS: JSON.stringify({ linear: linear.url }),
    GENIRO_CLI_PATHS: writePullRequestAgent(agents).cliPaths,
  };
  daemon = await bootDaemon(userData, env);
  const created = await call<{ id: string }>('POST', '/v1/projects', {
    name: 'Web',
    folder,
    taskKey: 'WEB',
  });
  expect(created.status).toBe(201);
  projectId = created.body.id;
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
      await call('POST', '/v1/task-trackers/take', {
        projectId,
        connection: LINEAR,
        issueIds: issues.map(({ id }) => id),
      });
      linked = (await cards()).find(({ tracker }) => tracker !== null)!;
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
      'reads no issue for a started run, and one at a press',
      async () => {
        await call('PATCH', `/v1/tasks/${linked.id}`, { agentKind: 'claude' });
        const started = await call<TaskWire>(
          'POST',
          `/v1/tasks/${linked.id}/runs`,
          { from: linked.status, checkout: true, checkoutConfirmed: true },
        );
        expect(started.body).toMatchObject({ runId: expect.any(String) });
        await expect
          .poll(
            async () =>
              (
                await call<{ id: string; status: string }[]>('GET', '/v1/chats')
              ).body.find(({ id }) => id === started.body.runId)?.status,
          )
          .toBe('completed');
        expect(linear.toolCalls()).toBe(before);

        const press = await call<{ unchanged: string[] }>(
          'POST',
          '/v1/task-trackers/refresh',
          { taskIds: [linked.id] },
        );
        expect(press.body.unchanged).toEqual([linked.id]);
        expect(linear.toolCalls()).toBe(before + 1);
      },
      TURN_LIMIT_MS,
    );
  });
});
