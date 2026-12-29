import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, expect, it, vi } from 'vitest';

import { withHeartbeatLimit } from '../../../vitest.test-limit';
import {
  afterAllDaemon,
  beforeAllDaemon,
  BOOT_TIMEOUT_MS,
  bootDaemon,
  type BootedDaemon,
  STOP_TIMEOUT_MS,
  stopDaemon,
} from './__tests__/boot-daemon';
import { REMOTE_VIA_HEADER, REMOTE_VIA_VALUE } from './auth/remote-marker';
import {
  FAKE_CLOUD_KEY,
  FakeCloudAgents,
  OTHER_CLOUD_KEY,
} from './v1/agents/__tests__/fake-cloud-agents';
import { writeFakeCodex } from './v1/agents/__tests__/fake-codex-cloud';
import type { ClosedClouds } from './v1/agents/chat.types';

/** Chats in a vendor's cloud over the real daemon, the vendor played on this machine. */

interface Reply<T = any> {
  status: number;
  body: T;
}

interface Run {
  id: string;
  status: string;
  [field: string]: any;
}

interface Row {
  kind: string;
  role: string | null;
  payload: any;
}

let root: string;
let shelf: string;
let cloudUrl: string;
let daemon: BootedDaemon;
const cloud = new FakeCloudAgents();
const REBOOT_LIMIT_MS = 2 * (BOOT_TIMEOUT_MS + STOP_TIMEOUT_MS);

const SOURCE = {
  repositoryUrl: 'https://github.com/acme/shelf',
  ref: 'main',
  pushed: true,
};

async function call<T = any>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply<T>> {
  const { info } = daemon;
  const response = await fetch(`http://${info.host}:${info.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${info.token}`,
      ...headers,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? null : JSON.parse(text),
  };
}

const boot = async (env: Record<string, string> = {}): Promise<void> => {
  daemon = await bootDaemon(join(root, 'profile'), {
    GENIRO_CLOUD_API_URL: cloudUrl,
    GENIRO_CLI_PATHS: JSON.stringify({
      claude: '/usr/bin/false',
      codex: join(root, 'bin', 'codex'),
      'cursor-agent': '/usr/bin/false',
      grok: '/usr/bin/false',
    }),
    ...env,
  });
  await call('PUT', '/v1/clouds/config', { enabled: true });
};

const restart = async (): Promise<void> => {
  await stopDaemon(daemon.child);
  await boot();
};

const chat = async (over: object = {}): Promise<Reply> =>
  call('POST', '/v1/chats', {
    agentKind: 'cursor-agent',
    cwd: shelf,
    location: 'cloud',
    cloudSource: SOURCE,
    ...over,
  });

const close = async (
  what: 'key' | 'remote-work',
  over: object = {},
): Promise<ClosedClouds> =>
  (await call<ClosedClouds>('POST', '/v1/clouds/close', { what, ...over }))
    .body;

const say = (id: string, text: string): Promise<Reply> =>
  call('POST', `/v1/chats/${id}/messages`, {
    text,
    clientMessageId: randomUUID(),
  });

const runOf = async (id: string): Promise<Run> =>
  (await call<Run[]>('GET', '/v1/chats')).body.find((run) => run.id === id)!;

const settled = (id: string, status: string): Promise<Run> =>
  vi.waitFor(async () => {
    const run = await runOf(id);
    expect(run.status).toBe(status);
    return run;
  });

const rowsOf = async (id: string): Promise<Row[]> =>
  (await call<{ items: Row[] }>('GET', `/v1/chats/${id}/items?limit=200`)).body
    .items;

const wordsOf = async (id: string): Promise<string[]> =>
  (await rowsOf(id))
    .filter((row) => row.kind === 'message')
    .map((row) => `${row.role}: ${row.payload.text}`);

const newestAgent = () => [...cloud.agents.values()].at(-1)!;

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-cloud-')));
  shelf = join(root, 'shelf');
  mkdirSync(shelf);
  mkdirSync(join(root, 'profile', 'agents'), { recursive: true });
  writeFileSync(
    join(root, 'profile', 'agents', 'ada.agent.yaml'),
    'name: Ada\nagent: cursor-agent\ninstructions: Keep the shelf sorted.\nlocation: cloud\n',
  );
  mkdirSync(join(root, 'profile', 'teams'));
  writeFileSync(
    join(root, 'profile', 'teams', 'crew.team.yaml'),
    'name: Crew\nlead: ada\nmembers:\n  - id: ada\n    uses: ada\n',
  );
  writeFakeCodex(join(root, 'bin'));
  cloudUrl = await cloud.listen();
  await boot();
  await call('PUT', '/v1/clouds/key', { key: FAKE_CLOUD_KEY });
});
afterAllDaemon(async () => {
  await stopDaemon(daemon.child);
  await cloud.close();
  rmSync(root, { recursive: true, force: true });
});
afterEach(() => cloud.release());

it('refuses a chat before anything is kept: no key, no pushed branch, no repository, remote work off', async () => {
  const before = (await call('GET', '/v1/chats')).body.length;
  await close('key');
  expect((await chat()).body.code).toBe('CLOUD_KEY_MISSING');
  expect(
    (await call('PUT', '/v1/clouds/key', { key: 'somebody-elses' })).body.code,
  ).toBe('CLOUD_KEY_REFUSED');
  expect((await chat()).body.code).toBe('CLOUD_KEY_MISSING');
  await call('PUT', '/v1/clouds/key', { key: FAKE_CLOUD_KEY });

  const refused = [
    await chat({ cloudSource: { ...SOURCE, pushed: false } }),
    await chat({ cloudSource: { ...SOURCE, repositoryUrl: null } }),
    await chat({ location: 'the-moon' }),
    await chat({ agentKind: 'claude' }),
    await chat({
      agentKind: 'codex',
      cloudSource: { ...SOURCE, repositoryUrl: 'https://gitlab.com/a/b' },
    }),
  ];
  expect(
    refused.map(({ status, body }) => [status, String(body.code)]),
  ).toEqual([
    [409, 'CLOUD_BRANCH_NOT_PUSHED'],
    [409, 'CLOUD_NO_REPOSITORY'],
    [400, 'LOCATION_UNKNOWN'],
    [400, 'LOCATION_UNKNOWN'],
    [409, 'CLOUD_NO_REPOSITORY'],
  ]);

  await call('PUT', '/v1/clouds/config', { enabled: false });
  expect((await chat()).body.code).toBe('REMOTE_WORK_OFF');
  await call('PUT', '/v1/clouds/config', { enabled: true });
  expect((await call('GET', '/v1/chats')).body).toHaveLength(before);
  expect(cloud.agents.size).toBe(0);
});

it('offers a cloud by the key or the sign-in of the very profile, and asks no models of one it cannot use', async () => {
  const bin = join(root, 'bin');
  const paid = join(root, 'codex-paid');
  mkdirSync(paid);
  const reasonOf = async (agent: string, configDir?: string) =>
    (
      await call(
        'GET',
        `/v1/clouds/${agent}${configDir === undefined ? '' : `?configDir=${encodeURIComponent(configDir)}`}`,
      )
    ).body.place.unavailableReason as string | null;
  const modelsOf = async () =>
    (await call('GET', '/v1/clouds/cursor-agent/models')).body.models as {
      id: string;
    }[];

  writeFileSync(join(bin, 'api-key'), '');
  expect(await reasonOf('codex')).toBe('Sign in with ChatGPT');
  expect(await reasonOf('codex', paid)).toBeNull();
  rmSync(join(bin, 'api-key'));
  writeFileSync(join(paid, 'api-key'), '');
  expect(await reasonOf('codex')).toBeNull();
  expect(await reasonOf('codex', paid)).toBe('Sign in with ChatGPT');

  expect(await reasonOf('cursor-agent')).toBeNull();
  expect(await modelsOf()).not.toEqual([]);
  const asked = (): number =>
    cloud.requests.filter((line) => line === 'GET /v1/models').length;
  const before = asked();
  await call('PUT', '/v1/clouds/config', { enabled: false });
  expect(await modelsOf()).toEqual([]);
  await call('PUT', '/v1/clouds/config', { enabled: true });
  await close('key');
  expect(await reasonOf('cursor-agent')).not.toBeNull();
  expect(await modelsOf()).toEqual([]);
  expect(asked()).toBe(before);
  await call('PUT', '/v1/clouds/key', { key: FAKE_CLOUD_KEY });
});

it('lets only this Mac give a key or switch remote work', async () => {
  const phone = { [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE };
  const answers = [
    await call('PUT', '/v1/clouds/key', { key: 'x' }, phone),
    await call('POST', '/v1/clouds/close', { what: 'key' }, phone),
    await call('PUT', '/v1/clouds/config', { enabled: false }, phone),
  ];
  expect(answers.map(({ status }) => status)).toEqual([403, 403, 403]);
  expect(
    (await call('GET', '/v1/clouds', undefined, phone)).body,
  ).toMatchObject({ enabled: true });
});

it('runs a chat in the cloud, sends the next message to the same agent and keeps the key out of the database', async () => {
  const made = await chat();
  expect(made.body).toMatchObject({
    location: 'cloud',
    cwd: null,
    cloud: { label: 'Cursor cloud', branch: 'main' },
    pullRequestFix: { on: false },
  });
  const { id } = made.body;
  await say(id, '@@ say Sorted.\n@@ pr https://github.com/acme/shelf/pull/7');
  const run = await settled(id, 'completed');
  expect(run.pullRequests).toMatchObject([{ number: 7 }]);

  await say(id, '@@ say Again.');
  await vi.waitFor(async () =>
    expect((await wordsOf(id)).at(-1)).toBe('assistant: Again.'),
  );
  await settled(id, 'completed');
  expect(newestAgent().runs).toHaveLength(2);
  expect(
    readFileSync(join(root, 'profile', 'geniro.db'), 'latin1'),
  ).not.toContain(FAKE_CLOUD_KEY);
  expect(daemon.output()).not.toContain(FAKE_CLOUD_KEY);
});

it(
  'leaves the agent at work when Geniro quits, and shows what it did meanwhile once',
  withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
    const { id } = (await chat()).body;
    await say(
      id,
      '@@ say One.\n@@ tool shell {"command":"ls"}\n@@ wait\n@@ say Two.',
    );
    await vi.waitFor(async () =>
      expect(newestAgent().runs[0]!.events.length).toBeGreaterThan(1),
    );
    expect((await call('GET', '/v1/agents/activity')).body).toEqual({
      working: false,
    });
    await stopDaemon(daemon.child);
    expect(newestAgent().runs[0]!.status).toBe('RUNNING');
    cloud.release();
    await vi.waitFor(() =>
      expect(newestAgent().runs[0]!.status).toBe('FINISHED'),
    );
    const asked = cloud.requests.filter((line) =>
      line.startsWith('POST'),
    ).length;
    await boot();

    await settled(id, 'completed');
    expect((await wordsOf(id)).slice(1)).toEqual([
      'assistant: One.',
      'assistant: Two.',
    ]);
    expect(
      (await rowsOf(id)).filter(({ kind }) => kind === 'tool_call'),
    ).toHaveLength(1);
    expect((await rowsOf(id)).filter(({ kind }) => kind === 'error')).toEqual(
      [],
    );
    expect(
      cloud.requests.filter((line) => line.startsWith('POST')),
    ).toHaveLength(asked);
  }),
  Infinity,
);

it(
  'stops the agent itself, also right after a restart',
  withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
    const { id } = (await chat()).body;
    await say(id, '@@ say One.\n@@ wait');
    await vi.waitFor(() =>
      expect(newestAgent().runs[0]!.events.length).toBeGreaterThan(1),
    );
    await restart();
    await call('POST', `/v1/chats/${id}/cancel`);
    await settled(id, 'cancelled');
    expect(newestAgent().runs[0]!.status).toBe('CANCELLED');
  }),
  Infinity,
);

it('takes the key away only once every agent under it is shown, told to stop and has stopped', async () => {
  const { id } = (await chat()).body;
  await say(id, '@@ say One.\n@@ wait');
  await vi.waitFor(() =>
    expect(newestAgent().runs[0]!.events.length).toBeGreaterThan(0),
  );
  const working = { closed: false, chats: [{ runId: id, stop: 'working' }] };

  expect(
    (await call('PUT', '/v1/clouds/key', { key: OTHER_CLOUD_KEY })).body.code,
  ).toBe('CLOUD_KEY_OTHER_ACCOUNT');
  expect(await close('key')).toMatchObject(working);
  expect(await close('key', { shown: [randomUUID()] })).toMatchObject(working);
  expect(newestAgent().runs[0]!.status).toBe('RUNNING');

  cloud.hold = /cancel$/;
  const closing = close('key', { shown: [id] });
  await vi.waitFor(() => expect(cloud.requests.at(-1)).toMatch(/cancel$/));
  expect((await chat()).body.code).toBe('CLOUD_UNAVAILABLE');
  expect((await call('GET', '/v1/clouds')).body.places).toContainEqual(
    expect.objectContaining({ agent: 'cursor-agent', hasKey: true }),
  );
  cloud.hold = null;
  cloud.stopAll();
  expect(await closing).toEqual({ closed: true, chats: [] });
  expect((await runOf(id)).status).toBe('cancelled');
  expect((await chat()).body.code).toBe('CLOUD_KEY_MISSING');
  await call('PUT', '/v1/clouds/key', { key: FAKE_CLOUD_KEY });
});

it('keeps remote work on while a stop is not confirmed, until the user says they looked', async () => {
  const { id } = (await chat({ agentKind: 'codex' })).body;
  await say(id, '@@ say One.\n@@ cut');
  await vi.waitFor(async () =>
    expect((await wordsOf(id)).at(-1)).toBe('assistant: One.'),
  );
  const unconfirmed = {
    closed: false,
    chats: [{ runId: id, stop: 'unconfirmed' }],
  };
  expect(await close('remote-work', { shown: [id] })).toMatchObject(
    unconfirmed,
  );
  expect(await close('remote-work')).toMatchObject(unconfirmed);
  expect(await close('remote-work', { shown: [id] })).toMatchObject(
    unconfirmed,
  );
  expect((await call('GET', '/v1/clouds')).body.enabled).toBe(true);

  expect(await close('remote-work', { shown: [id], sure: true })).toEqual({
    closed: true,
    chats: [],
  });
  expect((await call('GET', '/v1/clouds')).body.enabled).toBe(false);
  await call('PUT', '/v1/clouds/config', { enabled: true });
  expect(await close('remote-work')).toEqual({ closed: true, chats: [] });
  await call('PUT', '/v1/clouds/config', { enabled: true });
});

it('says in an export that a chat ran in a cloud, and nothing of the vendor’s side of it', async () => {
  const { id } = (await chat()).body;
  await say(id, 'Hello');
  await settled(id, 'completed');
  const { run } = (await call('GET', `/v1/chats/${id}/export`)).body;
  expect(run.location).toBe('cloud');
  expect(JSON.stringify(run)).not.toContain(newestAgent().id);
});

it.each(['codex', 'cursor-agent'])(
  'changes the model of a %s cloud chat only before its conversation has begun',
  async (agentKind) => {
    const { id } = (await chat({ agentKind })).body;
    const pick = (model: string) =>
      call('PATCH', `/v1/chats/${id}/settings`, { model });
    expect((await pick('first')).body.model).toBe('first');
    await say(id, 'Hello');
    await settled(id, 'completed');
    expect((await pick('second')).body.code).toBe('SET_BY_THE_CLOUD');
    expect((await runOf(id)).model).toBe('first');
  },
);

it('starts a saved agent where its file says, with its instructions, and nobody can join it', async () => {
  const started = await call('POST', '/v1/agent-library/ada/runs', {
    cwd: shelf,
    prompt: '@@ say Sorted.',
    cloudSource: SOURCE,
  });
  expect(started.body).toMatchObject({
    location: 'cloud',
    agentId: 'ada',
    workerName: 'Ada',
  });
  await settled(started.body.id, 'completed');
  expect((await wordsOf(started.body.id)).at(0)).toBe('user: @@ say Sorted.');
  expect(newestAgent().prompts[0]).toContain('Keep the shelf sorted.');

  const joined = await call(
    'POST',
    `/v1/teams/runs/${started.body.id}/agents`,
    { agentId: 'ada' },
  );
  expect(joined.status).toBeGreaterThanOrEqual(400);

  const refused = await call('POST', '/v1/agent-library/ada/runs', {
    cwd: shelf,
    prompt: 'Sort it.',
    cloudSource: { ...SOURCE, pushed: false },
  });
  expect(refused.body.code).toBe('CLOUD_BRANCH_NOT_PUSHED');
});

it('starts no team with an agent in a cloud, and says which agent', async () => {
  const refused = await call('POST', '/v1/teams/crew/runs', {
    cwd: shelf,
    prompt: 'Sort it.',
  });

  expect(refused.body).toMatchObject({
    code: 'TEAM_AGENT_IN_CLOUD',
    message: expect.stringContaining('Ada works in a cloud'),
  });
});

it('works a card and a schedule of a cloud agent with no worktree, and leaves the card in its column', async () => {
  const project = (
    await call('POST', '/v1/projects', { name: 'Shelf', folder: shelf })
  ).body;
  const card = (
    await call('POST', '/v1/tasks', {
      projectId: project.id,
      title: 'Sort the shelf',
      description: '@@ say Sorted.',
      agentId: 'ada',
    })
  ).body;
  expect((await call('GET', `/v1/tasks/${card.id}/workplace`)).body.place).toBe(
    'cloud',
  );
  const start = { from: card.status, startedBy: 'user' };
  expect(
    (await call('POST', `/v1/tasks/${card.id}/runs`, start)).body.code,
  ).toBe('CLOUD_NO_REPOSITORY');
  const started = await call('POST', `/v1/tasks/${card.id}/runs`, {
    ...start,
    cloudSource: SOURCE,
  });
  const run = await settled(started.body.runId, 'completed');
  expect(run).toMatchObject({ taskId: card.id, workplace: 'cloud' });
  expect((await call('GET', `/v1/tasks/${card.id}`)).body).toMatchObject({
    status: 'in_progress',
    worktreePath: null,
    workplace: 'cloud',
  });

  const schedule = (
    await call('POST', '/v1/schedules', {
      projectId: project.id,
      name: 'Morning sort',
      prompt: '@@ say Sorted again.',
      target: {
        agentKind: null,
        teamSlug: null,
        agentId: 'ada',
        model: null,
        effort: null,
        modelParameters: {},
        configDir: null,
      },
      repeat: {
        kind: 'manual',
        time: null,
        date: null,
        weekday: null,
        everyHours: null,
      },
    })
  ).body;
  await call('POST', `/v1/schedules/${schedule.id}/run-now`);
  const [fire] = (await call('POST', '/v1/schedules/due')).body.fires;
  expect(fire.inCloud).toBe(true);
  const fired = await call('POST', `/v1/schedules/fires/${fire.fireId}/runs`, {
    branch: null,
    cloudSource: SOURCE,
  });
  await settled(fired.body.runId, 'completed');
});

it('starts a cloud agent once for a program with a key', async () => {
  const key = Buffer.from(
    JSON.stringify({ id: randomUUID(), name: 'CI', right: 'run' }),
  ).toString('base64url');
  const ask = (): Promise<Reply> =>
    call(
      'POST',
      '/api/v1/chats',
      {
        agent: 'ada',
        project: 'Shelf',
        message: '@@ say Restocked.',
        context: { cloudSource: SOURCE },
      },
      {
        'x-geniro-key': key,
        'idempotency-key': 'n-1',
      },
    );
  const started = await ask();
  expect(started.body).toMatchObject({ id: expect.any(String) });
  await settled(started.body.id, 'completed');
  const agents = cloud.agents.size;

  expect((await ask()).body.id).toBe(started.body.id);
  expect(cloud.agents.size).toBe(agents);
  expect(await wordsOf(started.body.id)).toEqual([
    'user: @@ say Restocked.',
    'assistant: Restocked.',
  ]);
});

it(
  'says of a Codex turn cut by a restart that nobody knows its end, and never sends it again',
  withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
    const made = await chat({ agentKind: 'codex' });
    const { id } = made.body;
    const log = join(root, 'bin', 'log');
    const before = existsSync(log) ? readFileSync(log, 'utf8').length : 0;
    await say(id, '@@ say One.\n@@ wait');
    await vi.waitFor(async () =>
      expect((await wordsOf(id)).at(-1)).toBe('assistant: One.'),
    );
    await restart();
    const run = await settled(id, 'cancelled');
    expect(run.cloud).toMatchObject({
      label: 'Codex cloud',
      outcome: 'unknown',
    });
    const said = readFileSync(log, 'utf8').slice(before);
    expect(said).not.toContain('SIGINT');
    expect(said.match(/"--cloud"/g)).toHaveLength(1);
  }),
  Infinity,
);

it(
  'holds a message back while Codex works, and then sends it once however often it is posted',
  withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
    const { id } = (await chat({ agentKind: 'codex' })).body;
    const log = join(root, 'bin', 'log');
    const before = readFileSync(log, 'utf8').length;
    const sentToCloud = (): string[][] =>
      readFileSync(log, 'utf8')
        .slice(before)
        .split('\n')
        .filter((line) => line.includes('"--cloud"'))
        .map((line) => (JSON.parse(line) as { args: string[] }).args);
    await say(id, '@@ say One.\n@@ wait');
    await vi.waitFor(async () =>
      expect((await wordsOf(id)).at(-1)).toBe('assistant: One.'),
    );
    const queued = {
      text: 'And then?',
      clientMessageId: randomUUID(),
      waitForAnswer: true,
    };
    const send = (): Promise<Reply> =>
      call('POST', `/v1/chats/${id}/messages`, queued);
    expect((await send()).body.code).toBe('RUN_BUSY');
    expect(sentToCloud()).toHaveLength(1);

    writeFileSync(join(root, 'bin', 'release'), '');
    try {
      await settled(id, 'completed');
      await Promise.all([send(), send()]);
      await vi.waitFor(async () =>
        expect((await wordsOf(id)).slice(-2)).toEqual([
          'user: And then?',
          'assistant: You said: And then?',
        ]),
      );
      await settled(id, 'completed');
      await send();
    } finally {
      rmSync(join(root, 'bin', 'release'));
    }
    expect(sentToCloud().map((args) => args.slice(0, 2))).toEqual([
      ['exec', '--cloud'],
      ['exec', 'resume'],
    ]);
    expect(
      (await wordsOf(id)).filter((words) => words === 'user: And then?'),
    ).toHaveLength(1);
  }),
  Infinity,
);

it(
  'stays up with no window while Codex works, takes its whole answer, and only then leaves',
  withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
    const windowMs = 1_500;
    const { id } = (await chat({ agentKind: 'codex' })).body;
    await stopDaemon(daemon.child);
    await boot({ GENIRO_IDLE_EXIT_MS: String(windowMs) });
    const { child } = daemon;
    const left = new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
    });
    try {
      await say(id, '@@ say One.\n@@ wait\n@@ say Two.');
      await sleep(3 * windowMs);
      expect(child.exitCode).toBeNull();
      writeFileSync(join(root, 'bin', 'release'), '');
      await left;
    } finally {
      rmSync(join(root, 'bin', 'release'), { force: true });
      await boot();
    }
    expect((await runOf(id)).status).toBe('completed');
    expect((await wordsOf(id)).slice(-2)).toEqual([
      'assistant: One.',
      'assistant: Two.',
    ]);
  }),
  Infinity,
);

it('says a chat waits for the user while its Codex asks on ChatGPT, until they write here again', async () => {
  const { id } = (await chat({ agentKind: 'codex' })).body;
  await say(id, '@@ ask');
  await settled(id, 'cancelled');
  await vi.waitFor(async () =>
    expect(await runOf(id)).toMatchObject({
      cloud: { outcome: 'asked' },
      flag: { message: expect.stringContaining('Answer it in ChatGPT') },
    }),
  );
  expect(await rowsOf(id)).toContainEqual(
    expect.objectContaining({
      kind: 'turn_cancelled',
      payload: expect.objectContaining({ outcome: 'asked' }),
    }),
  );

  await say(id, '@@ say Two.');
  await settled(id, 'completed');
  expect(await runOf(id)).toMatchObject({
    cloud: { outcome: null },
    flag: null,
  });
});
