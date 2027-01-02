import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { io } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { withHeartbeatLimit } from '../../../vitest.test-limit';
import {
  afterAllDaemon,
  beforeAllDaemon,
  BOOT_TIMEOUT_MS,
  bootDaemon,
  type BootedDaemon,
  homeOf,
  STOP_TIMEOUT_MS,
  stopDaemon,
} from './__tests__/boot-daemon';
import {
  SINGLE_AGENT_NODE,
  THREAD_OVERVIEW_PARTS,
} from './v1/agents/chat.types';
import { managerReplyKey } from './v1/agents/utils/manager-reply';
import { writeScriptedClaude } from './v1/external-api/__tests__/scripted-claude';
import {
  BROUGHT,
  CHECKOUT,
  CodeDoor,
  Gateway,
  LOCATION,
  MACHINE_ID,
} from './v1/machine-chats/__tests__/two-geniros';

/** A chat of this Mac that runs on the user's server: two real daemons and a way between them. */

const REBOOT_LIMIT_MS = BOOT_TIMEOUT_MS + 2 * STOP_TIMEOUT_MS;
/** A copy that was lost is asked for again after 2 s and then after 4 s. */
const RETRIES_LIMIT_MS = 20_000;
/** Five thousand rows, page by page, over and over cut. */
const THOUSANDS_LIMIT_MS = 30_000;

/** A call held back by the end of its turn is looked at again after 15 s. */
const HELD_CALL_LIMIT_MS = 25_000;

const KEY_ID = randomUUID();
/** A picture of one white dot. */
const PREVIEW_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

let root: string;
let mac: BootedDaemon;
let server: BootedDaemon;
let gateway: Gateway;
let door: CodeDoor;
let doorPort: number;

interface Reply {
  status: number;
  body: any;
}

interface Frame {
  id: string | undefined;
  event: string;
  data: any;
}

async function ask(
  { info }: BootedDaemon,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const response = await fetch(`http://${info.host}:${info.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${info.token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? null : JSON.parse(text),
  };
}

const boot = (name: 'mac' | 'server'): Promise<BootedDaemon> =>
  bootDaemon(join(root, name), {
    ...(name === 'server'
      ? { GENIRO_WINDOWLESS: 'true', TMPDIR: join(root, 'scratch') }
      : {}),
    GENIRO_CLI_PATHS: JSON.stringify({
      claude: name === 'server' ? join(root, 'claude') : '/usr/bin/false',
      codex: '/usr/bin/false',
      'cursor-agent': '/usr/bin/false',
      grok: '/usr/bin/false',
    }),
  });

const setLinks = (machines: unknown[], headers = {}) =>
  ask(
    mac,
    'PUT',
    '/v1/machines/links',
    { machines, codeDoor: doorPort },
    { 'x-geniro-main': mac.info.mainToken, ...headers },
  );
const push = (state?: 'ready' | 'no-answer' | 'needs-update') =>
  setLinks([gateway.link(state)]);

/** The daemon writes these files too, so a write here waits its turn. */
const writableDb = (name: 'mac' | 'server') =>
  new DatabaseSync(join(root, name, 'geniro.db'), { timeout: 5000 });

function rowsOf<Row>(
  name: 'mac' | 'server',
  table: string,
  runId: string,
): Row[] {
  const database = new DatabaseSync(join(root, name, 'geniro.db'), {
    readOnly: true,
  });
  try {
    const key =
      table === 'runs'
        ? 'id'
        : table === 'thread_messages'
          ? 'to_run_id'
          : 'run_id';
    return database
      .prepare(`select * from ${table} where ${key} = ?`)
      .all(runId) as Row[];
  } finally {
    database.close();
  }
}

const itemsOf = (name: 'mac' | 'server', runId: string) =>
  rowsOf<{ seq: number; payload: string }>(name, 'items', runId)
    .toSorted((a, b) => a.seq - b.seq)
    .map(({ seq, payload }) => ({ seq, payload }));

async function row(
  daemon: BootedDaemon,
  runId: string,
): Promise<Record<string, unknown>> {
  const chats = await ask(daemon, 'GET', `/v1/chats?runId=${runId}`);
  const teams = await ask(daemon, 'GET', `/v1/teams/runs?runId=${runId}`);
  return [...chats.body, ...teams.body][0] as Record<string, unknown>;
}

const settled = (runId: string) =>
  vi.waitFor(async () => {
    const wire = await row(mac, runId);
    expect(['completed', 'failed', 'cancelled']).toContain(wire?.status);
    return wire;
  });

const same = (runId: string) =>
  vi.waitFor(() => {
    const there = itemsOf('server', runId);
    expect(there.length).toBeGreaterThan(0);
    expect(itemsOf('mac', runId)).toEqual(there);
  });

/** What stands beside the rows comes with the last of them, a moment after the rows are the same. */
const counted = (runId: string, turns: number) =>
  vi.waitFor(() => {
    const [here, there] = (['mac', 'server'] as const).map((name) =>
      rowsOf<{ id: string }>(name, 'usage_events', runId)
        .map(({ id }) => id)
        .toSorted(),
    );
    expect(there).toHaveLength(turns);
    expect(here).toEqual(there);
  });

async function start(message?: string): Promise<string> {
  const runId = randomUUID();
  const started = await ask(mac, 'POST', '/v1/chats', {
    runId,
    agentKind: 'claude',
    cwd: join(root, 'shelf'),
    approvalMode: 'ask',
    location: LOCATION,
  });
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  expect(started.body.id).toBe(runId);
  if (message !== undefined) {
    const sent = await say(runId, message);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  }
  return runId;
}

const say = (runId: string, text: string, headers = {}) =>
  ask(
    mac,
    'POST',
    `/v1/chats/${runId}/messages`,
    { text, clientMessageId: randomUUID() },
    headers,
  );

async function projectAt(folder: string, texts = {}): Promise<string> {
  const { status, body } = await ask(mac, 'POST', '/v1/projects', {
    name: folder,
    folder: join(root, folder),
    ...texts,
  });
  expect(status, JSON.stringify(body)).toBe(201);
  return String(body.id);
}

async function agentNamed(name: string, place = {}): Promise<string> {
  const { status, body } = await ask(mac, 'POST', '/v1/agent-library', {
    agent: { name, agent: 'claude', approval: 'auto' },
    projectId: null,
    ...place,
  });
  expect(status, JSON.stringify(body)).toBe(201);
  return String(body.id);
}

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-machine-')));
  for (const folder of [
    'mac',
    'server',
    'shelf',
    'there',
    'agents',
    'teams',
    'nightly',
    'fire-lost',
    'fire-lost-bare',
    'fire-lost-words',
    'board',
    'lost',
    'lost-too',
    'removed',
    'finished',
    'asked',
    'unattended',
    'copies',
    'shared',
    'attached',
    'scratch',
    'reported',
    'kept',
    'other',
    'program',
    'deleted',
    'moved-from',
    'moved-to',
    'placed',
    'placed-team',
    'placed-nightly',
    'manager-start',
    'attach-there',
    'asked-again',
  ]) {
    mkdirSync(join(root, folder));
  }
  for (const [name, lines] of [
    ['mac', ['Answer in one line.']],
    ['server', ['This box is shared.']],
  ] as const) {
    const profile = join(homeOf(join(root, name)), '.claude');
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(profile, 'CLAUDE.md'), lines.join('\n'));
  }
  writeFileSync(
    join(homeOf(join(root, 'mac')), '.claude', 'settings.json'),
    JSON.stringify({
      permissions: { allow: ['Bash(git status)'] },
      env: { SOME_KEY: 'stays-here' },
    }),
  );
  writeFileSync(join(root, 'prompts.log'), '');
  writeScriptedClaude(join(root, 'claude'), join(root, 'prompts.log'));
  [mac, server] = await Promise.all([boot('mac'), boot('server')]);
  gateway = new Gateway(() => server.info);
  await gateway.listen();
  door = new CodeDoor(join(root, 'there'), () => mac.info.mainToken);
  doorPort = await door.listen();
  expect((await push()).status).toBe(200);
  await vi.waitFor(async () => {
    const { body } = await ask(mac, 'GET', '/v1/machines');
    expect(body.machines[0].agents).toContain('claude');
  });
});

afterAllDaemon(async () => {
  await gateway.close();
  door.close();
  await Promise.all([stopDaemon(mac.child), stopDaemon(server.child)]);
  rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
  if (gateway.facts !== null) {
    gateway.facts = null;
    await push('no-answer');
    await push();
    await vi.waitFor(async () => {
      const { body } = await ask(mac, 'GET', '/v1/machines');
      expect(body.machines[0].state).toBe('ready');
    });
  }
});

describe('a chat of this Mac on the user’s server', () => {
  // First: taking a server out brings every chat there in step, those of the other tests too.
  it('ends a permission on the server before the server is taken out of this Mac', async () => {
    const runId = await allowed('The first may merge');
    const look = await ask(mac, 'POST', '/v1/machines/dev-server/look');
    expect(look.status).toBe(204);
    expect(allowedThere(runId)).toEqual([]);
    expect(await standingFor(runId)).toEqual([]);
  });

  it('lets a paired phone sign in the agent of a chat there, and nothing else of that server’s setup', async () => {
    const phone = { 'x-geniro-via': 'remote' };
    const setup = async () =>
      (await ask(mac, 'GET', '/v1/machine-setup', undefined, phone)).body
        .machines[0] as {
        machineId: string;
        rows: { id: string; signIn: { inChat: unknown } | null }[];
      };
    const machine = await vi.waitFor(async () => {
      const read = await setup();
      expect(read.rows.map(({ id }) => id)).toContain('claude');
      return read;
    });
    const isRefused = async (path: string, body: object, code: string) =>
      expect(
        (await ask(mac, 'POST', path, body, phone)).body?.code,
        JSON.stringify(body),
      ).toBe(code);
    const presses = `/v1/machine-setup/${machine.machineId}`;
    for (const { id: row } of machine.rows) {
      for (const kind of ['grant', 'sign-in', 'retry', 'cancel', 'leave']) {
        await isRefused(`${presses}/press`, { row, kind }, 'DESKTOP_ONLY');
      }
    }
    await isRefused(
      `${presses}/code`,
      { row: 'claude', code: 'c0de' },
      'DESKTOP_ONLY',
    );

    const chat = `/v1/chats/${await start()}/sign-ins`;
    const here = await ask(mac, 'POST', '/v1/chats', {
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
    });
    const signIn = { agent: 'claude' };
    const another = { ...signIn, id: randomUUID() };
    for (const [path, body, code] of [
      [chat, { agent: 'grok' }, 'CHAT_SIGN_IN_UNKNOWN'],
      [`/v1/chats/${here.body.id}/sign-ins`, signIn, 'CHAT_SIGN_IN_UNKNOWN'],
      [`/v1/chats/${randomUUID()}/sign-ins`, signIn, 'CHAT_SIGN_IN_UNKNOWN'],
      [`${chat}/cancel`, another, 'SIGN_IN_NOT_OF_CHAT'],
      [`${chat}/code`, { ...another, code: 'c0de' }, 'SIGN_IN_NOT_OF_CHAT'],
    ] as const) {
      await isRefused(path, body, code);
    }

    expect((await ask(mac, 'POST', chat, signIn, phone)).status).toBe(204);
    await vi.waitFor(async () =>
      expect(
        (await setup()).rows.find(({ id }) => id === 'claude')!.signIn!.inChat,
      ).toBeNull(),
    );
  });

  it('has the pull requests of a chat followed on the server, where its agent is woken, and a merge on this Mac told there', async () => {
    const url = 'https://github.com/acme/shelf/pull/7';
    const runId = await start(`OPEN ${url}`);
    await settled(runId);
    const [listed] = await vi.waitFor(async () => {
      const { status, body } = await ask(
        mac,
        'GET',
        `/v1/pull-requests/follows?runId=${runId}`,
      );
      expect(status, JSON.stringify(body)).toBe(200);
      const { follows } = body as { follows: unknown[] };
      expect(follows).toHaveLength(1);
      return follows;
    });
    expect(listed).toMatchObject({ url, fix: { on: true } });

    const switched = await ask(mac, 'PUT', '/v1/pull-requests/follows/fix', {
      runId,
      url,
      on: false,
    });
    expect(switched.status, JSON.stringify(switched.body)).toBe(200);
    const there = await ask(
      server,
      'GET',
      `/v1/pull-requests/follows?runId=${runId}`,
    );
    expect(there.body.follows).toMatchObject([{ fix: { on: false } }]);

    const merged = await ask(mac, 'POST', '/v1/pull-requests/follows/merged', {
      runId,
      url,
      how: 'squashed',
      base: 'main',
      skippedReview: false,
    });
    expect(merged.status, JSON.stringify(merged.body)).toBe(204);
    await same(runId);
    expect(JSON.stringify(itemsOf('server', runId))).toContain(
      'pullRequestMerged',
    );
  });

  it('takes the way to a server from Electron main alone, not from a window or a phone', async () => {
    const elsewhere = [{ ...gateway.link(), port: 9 }];
    for (const headers of [
      { 'x-geniro-main': mac.info.token },
      { 'x-geniro-via': 'remote' },
    ]) {
      expect(await setLinks(elsewhere, headers)).toMatchObject({
        status: 403,
        body: { code: 'MAIN_ONLY' },
      });
    }
    await settled(await start('Still there'));
  });

  it('starts under one id on both, and belongs to the server', async () => {
    const runId = await start('Hello');
    const wire = await settled(runId);

    expect(await ask(mac, 'GET', `/v1/machines/chats/${runId}`)).toMatchObject({
      status: 200,
      body: { machineId: LOCATION.slice('machine:'.length) },
    });
    expect(wire).toMatchObject({
      location: LOCATION,
      status: 'completed',
      machine: {
        name: 'Dev server',
        gone: false,
        folder: join(root, 'shelf'),
        brought: null,
      },
    });
    const [copy] = rowsOf<Record<string, unknown>>('mac', 'runs', runId);
    const [original] = rowsOf<Record<string, unknown>>('server', 'runs', runId);
    expect(copy).toMatchObject({
      location: LOCATION,
      cwd: null,
      profile_id: original!.profile_id,
    });
    expect(original).toMatchObject({
      location: null,
      cwd: join(root, 'there'),
      start_sha: 'a'.repeat(40),
      start_dirty: 1,
    });
    expect(door.asked.at(-1)).toEqual({
      path: '/place',
      body: {
        machineId: MACHINE_ID,
        runId,
        folder: join(root, 'shelf'),
        freshCopy: false,
        projectId: null,
        again: null,
      },
    });
    await same(runId);
    expect(readFileSync(join(root, 'prompts.log'), 'utf8')).toContain('Hello');
  });

  it('asks and is answered through this Mac, and a phone gets a phone’s rights', async () => {
    const runId = await start('RUN make');
    const card = await vi.waitFor(async () => {
      const { body } = await ask(mac, 'GET', `/v1/chats/${runId}/items`);
      const items = body.items as { kind: string; payload: { id: string } }[];
      const asked = items.find(({ kind }) => kind === 'approval_request');
      expect(asked).toBeDefined();
      return asked!;
    });
    await vi.waitFor(async () =>
      expect(await row(mac, runId)).toMatchObject({
        status: 'running',
        awaiting: 'approval',
      }),
    );

    const path = `/v1/chats/${runId}/questions/${encodeURIComponent(card.payload.id)}/verdict`;
    const answered = await ask(
      mac,
      'POST',
      path,
      { allow: true },
      {
        'x-geniro-via': 'remote',
      },
    );
    expect(answered.status, JSON.stringify(answered.body)).toBe(204);
    expect(gateway.seen).toContainEqual({
      method: 'POST',
      path,
      via: 'remote',
    });
    await settled(runId);
    await same(runId);
    expect(JSON.stringify(itemsOf('mac', runId))).toContain('Ran it');
  });

  it.each([
    ['a permission', 'RUN make', { allow: true }, 'Ran it'],
    ['a question', 'ASK', { allow: true, answer: 'UTC' }, 'Heard: '],
  ])(
    'has the manager of this Mac show %s of its agent, and pass the answer on',
    async (_what, message, verdict, heard) => {
      const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
        agentKind: 'claude',
      });
      expect(manager.status, JSON.stringify(manager.body)).toBe(201);
      const managerPath = `/v1/chats/${manager.body.id}`;
      type Row = {
        kind: string;
        payload: {
          id: string;
          outcome?: string;
          input: { threadRunId: string };
        };
      };
      const rowsOfManager = async (): Promise<Row[]> =>
        (await ask(mac, 'GET', `${managerPath}/items`)).body.items as Row[];
      const runId = await start(message);
      const relayed = await vi.waitFor(async () => {
        const found = (await rowsOfManager()).find(
          ({ kind, payload }) =>
            kind === 'approval_request' && payload.input.threadRunId === runId,
        );
        expect(found).toBeDefined();
        return found!;
      });
      const answered = await ask(
        mac,
        'POST',
        `${managerPath}/questions/${encodeURIComponent(relayed.payload.id)}/verdict`,
        verdict,
      );
      expect(answered.status, JSON.stringify(answered.body)).toBe(204);
      await settled(runId);
      await same(runId);
      await vi.waitFor(async () =>
        expect(await rowsOfManager()).toContainEqual(
          expect.objectContaining({
            kind: 'approval_verdict',
            payload: expect.objectContaining({
              id: relayed.payload.id,
              outcome: 'delivered',
            }),
          }),
        ),
      );
      const requests = (await rowsOfManager()).filter(
        ({ kind, payload }) =>
          kind === 'approval_request' && payload.input.threadRunId === runId,
      );
      expect(requests).toHaveLength(1);
      expect(JSON.stringify(itemsOf('server', runId))).toContain(heard);
    },
  );

  it('saves the whole of a chat as a file, from the server', async () => {
    const runId = await start('Save it.');
    await settled(runId);
    await same(runId);
    const saved = await ask(mac, 'GET', `/v1/chats/${runId}/export`);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.items).toHaveLength(itemsOf('mac', runId).length);
  });

  it('shows a page whose video is too large to copy, and plays the video from the server', async () => {
    const runId = await start('Show it.');
    await settled(runId);
    const artifact = randomUUID();
    const key = 'k'.repeat(43);
    const video = `${'a'.repeat(64)}.mp4`;
    const folder = join(root, 'server', 'artifacts', runId, artifact);
    mkdirSync(join(folder, 'media'), { recursive: true });
    writeFileSync(
      join(folder, 'meta.json'),
      JSON.stringify({ key, version: 1, kind: 'report' }),
    );
    writeFileSync(join(folder, 'v1.html'), '<p>What it looks like</p>');
    writeFileSync(join(folder, 'media', video), 'the film begins');
    truncateSync(join(folder, 'media', video), 51 * 1024 * 1024);
    const at = `http://${mac.info.host}:${mac.info.port}/v1/artifacts/${runId}/${artifact}`;

    const page = await fetch(`${at}?key=${key}&v=1`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('What it looks like');

    const play = (with_: string) =>
      fetch(`${at}/media/${video}?key=${with_}`, {
        headers: { range: 'bytes=4-7' },
      });
    const played = await play(key);
    expect(played.status).toBe(206);
    expect(await played.text()).toBe('film');
    expect(Object.fromEntries(played.headers)).toMatchObject({
      'content-type': 'video/mp4',
      'content-range': `bytes 4-7/${51 * 1024 * 1024}`,
      'accept-ranges': 'bytes',
      'cross-origin-resource-policy': 'cross-origin',
    });
    expect((await play('x'.repeat(43))).status).toBe(404);
    expect(
      existsSync(
        join(root, 'mac', 'artifacts', runId, artifact, 'media', video),
      ),
    ).toBe(false);
  });

  it('refuses while the server is silent, writes nothing, and catches up after', async () => {
    const release = join(root, 'release');
    const runId = await start(`WORK ${release}`);
    await same(runId);
    gateway.cut();
    await push('no-answer');
    const before = itemsOf('mac', runId);

    const refused = await say(runId, 'Are you there?');
    expect(refused).toMatchObject({
      status: 409,
      body: { code: 'MACHINE_UNREACHABLE' },
    });
    const stopped = await ask(mac, 'POST', `/v1/chats/${runId}/cancel`);
    expect(stopped.body.code).toBe('MACHINE_UNREACHABLE');
    expect(itemsOf('mac', runId)).toEqual(before);
    const read = await ask(mac, 'GET', `/v1/chats/${runId}/items`);
    expect(read.status).toBe(200);
    expect(read.body.items).toHaveLength(before.length);
    for (const part of [
      'state',
      `overview?parts=${encodeURIComponent(THREAD_OVERVIEW_PARTS.join())}`,
      'timeline',
      'waterfall',
      'artifacts',
      'team-notes',
      'outcomes',
      'totals',
      'metrics',
      'goals',
      'review-comments',
      'analysis',
      'lessons',
      'export',
      'search?query=there',
    ]) {
      const answer = await ask(mac, 'GET', `/v1/chats/${runId}/${part}`);
      expect([part, answer.status]).toEqual([part, 200]);
    }

    writeFileSync(release, '');
    await vi.waitFor(async () =>
      expect((await row(server, runId)).status).toBe('completed'),
    );
    gateway.mend();
    await push();
    expect((await settled(runId)).status).toBe('completed');
    await same(runId);
  });

  it(
    'tells of an end it missed while the server was silent, though the first answers after it are lost',
    withHeartbeatLimit(RETRIES_LIMIT_MS, async () => {
      const release = join(root, 'release-missed');
      const runId = await start(`WORK ${release}`);
      await same(runId);
      gateway.cut();
      await push('no-answer');
      writeFileSync(release, '');
      await vi.waitFor(async () =>
        expect((await row(server, runId)).status).toBe('completed'),
      );

      const { host, port, token } = mac.info;
      const told: unknown[] = [];
      const window = io(`http://${host}:${port}`, {
        path: '/ws',
        transports: ['websocket'],
        auth: { token },
      });
      window.on('run_status', (event: { runId: string; status: unknown }) => {
        if (event.runId === runId && event.status !== null) {
          told.push(event.status);
        }
      });
      try {
        await vi.waitFor(() => expect(window.connected).toBe(true));
        gateway.mend();
        gateway.loseCopies(2);
        await push();
        expect((await settled(runId)).status).toBe('completed');
        await same(runId);
        await vi.waitFor(() => expect(told).toContain('completed'));
      } finally {
        window.disconnect();
      }
    }),
    Infinity,
  );

  /** A window of this Mac, and what it hears of each ending with the rows the copy held then. */
  const endingsOf = async (runId: string) => {
    const { host, port, token } = mac.info;
    const heard: { status: unknown; rows: unknown; summary: unknown }[] = [];
    const window = io(`http://${host}:${port}`, {
      path: '/ws',
      transports: ['websocket'],
      auth: { token },
    });
    window.on(
      'run_status',
      (event: { runId: string; status: unknown; summary?: unknown }) => {
        if (event.runId !== runId || event.status === null) {
          return;
        }
        heard.push({
          status: event.status,
          rows: itemsOf('mac', runId),
          summary: event.summary,
        });
      },
    );
    await vi.waitFor(() => expect(window.connected).toBe(true));
    return {
      statuses: () => heard.map(({ status }) => status),
      rowsAt: (end: string) => heard.find(({ status }) => status === end)?.rows,
      summaryAt: (end: string) =>
        heard.find(({ status }) => status === end)?.summary,
      close: () => window.disconnect(),
    };
  };
  const copiesAsked = () =>
    gateway.seen.filter(({ path }) => path.endsWith('/copy')).length;

  it('tells a window of one ending once', async () => {
    const runId = await start();
    const window = await endingsOf(runId);
    try {
      await say(runId, 'Hello');
      await settled(runId);
      await same(runId);
      await say(runId, `WORK ${join(root, 'never-told-twice')}`);
      await vi.waitFor(() => expect(window.statuses().at(-1)).toBe('running'));
      expect(
        window.statuses().filter((status) => status === 'completed'),
      ).toEqual(['completed']);
    } finally {
      await ask(mac, 'POST', `/v1/chats/${runId}/cancel`);
      window.close();
    }
  });

  it(
    'tells of no ending before the rows of it could be copied',
    withHeartbeatLimit(RETRIES_LIMIT_MS, async () => {
      const release = join(root, 'release-uncopied');
      const runId = await start(`WORK ${release}`);
      await same(runId);
      const window = await endingsOf(runId);
      try {
        const before = copiesAsked();
        gateway.failing = '/copy';
        writeFileSync(release, '');
        // The second ask is the retry, so the first has been given up on.
        await vi.waitFor(() =>
          expect(copiesAsked()).toBeGreaterThan(before + 1),
        );
        expect(window.statuses()).not.toContain('completed');

        gateway.failing = null;
        await vi.waitFor(() =>
          expect(window.statuses()).toContain('completed'),
        );
        expect(window.rowsAt('completed')).toEqual(itemsOf('server', runId));
      } finally {
        gateway.failing = null;
        window.close();
      }
    }),
    Infinity,
  );

  it('tells of an ending once its rows are here, though the answer on its way was older', async () => {
    const runId = await start('Hello');
    await settled(runId);
    await same(runId);
    const window = await endingsOf(runId);
    try {
      const older = gateway.holdCopy();
      await ask(server, 'PATCH', `/v1/chats/${runId}`, { title: 'Again' });
      await older.asked;
      const sent = say(runId, 'FAIL');
      await vi.waitFor(async () =>
        expect((await row(server, runId)).status).toBe('failed'),
      );
      older.release();
      await sent;
      await vi.waitFor(() => expect(window.statuses()).toContain('failed'));
      expect(window.rowsAt('failed')).toEqual(itemsOf('server', runId));
    } finally {
      window.close();
    }
  });

  it('tells how the chat ended last, not an ending it could not copy before the server went quiet', async () => {
    const release = join(root, 'release-outdated');
    const runId = await start(`WORK ${release}`);
    await same(runId);
    const window = await endingsOf(runId);
    try {
      const before = copiesAsked();
      gateway.failing = '/copy';
      writeFileSync(release, '');
      await vi.waitFor(() => expect(copiesAsked()).toBeGreaterThan(before));
      gateway.cut();
      await push('no-answer');
      await vi.waitFor(async () =>
        expect((await row(server, runId)).status).toBe('completed'),
      );
      await ask(server, 'POST', `/v1/chats/${runId}/messages`, {
        text: 'FAIL',
        clientMessageId: randomUUID(),
      });
      await vi.waitFor(async () =>
        expect((await row(server, runId)).status).toBe('failed'),
      );
      gateway.failing = null;
      gateway.mend();
      await push();
      await vi.waitFor(() => expect(window.statuses()).toContain('failed'));
      expect(window.statuses()).not.toContain('completed');
    } finally {
      gateway.failing = null;
      gateway.mend();
      window.close();
    }
  });

  it('tells of an ending though a file of the chat cannot be fetched', async () => {
    const release = join(root, 'release-unfetched');
    const runId = await start(`WORK ${release}`);
    await same(runId);
    const made = join(root, 'server', 'artifacts', runId);
    mkdirSync(made, { recursive: true });
    writeFileSync(join(made, 'page.html'), '<p>Done</p>');
    // A file where this Mac would make the folder: nothing of the chat's can be written there.
    mkdirSync(join(root, 'mac', 'artifacts'), { recursive: true });
    writeFileSync(join(root, 'mac', 'artifacts', runId), '');
    const window = await endingsOf(runId);
    try {
      writeFileSync(release, '');
      await vi.waitFor(() => expect(window.statuses()).toContain('completed'));
      expect(window.rowsAt('completed')).toEqual(itemsOf('server', runId));
    } finally {
      window.close();
    }
  });

  it('tells of an ending before the files of the chat are here, with what the agent said though it was missed', async () => {
    const release = join(root, 'release-files');
    const runId = await start(`WORK ${release}`);
    await same(runId);
    gateway.cut();
    await push('no-answer');
    const made = join(root, 'server', 'artifacts', runId);
    mkdirSync(made, { recursive: true });
    writeFileSync(join(made, 'page.html'), '<p>Done</p>');
    writeFileSync(release, '');
    await vi.waitFor(async () =>
      expect((await row(server, runId)).status).toBe('completed'),
    );
    const window = await endingsOf(runId);
    const file = gateway.holdFile(runId);
    try {
      gateway.mend();
      await push();
      await file.asked;
      await vi.waitFor(() => expect(window.statuses()).toContain('completed'));
      expect(window.summaryAt('completed')).toBe(`Finished ${release}`);
      const copied = join(root, 'mac', 'artifacts', runId, 'page.html');
      expect(existsSync(copied)).toBe(false);
      file.release();
      await vi.waitFor(() => expect(existsSync(copied)).toBe(true));
    } finally {
      file.release();
      window.close();
    }
  });

  it('has the window that shows the chat read what was written while the server was silent', async () => {
    const release = join(root, 'release-shown');
    const runId = await start(`WORK ${release}`);
    await same(runId);
    const { host, port, token } = mac.info;
    const window = io(`http://${host}:${port}`, {
      path: '/ws',
      transports: ['websocket'],
      auth: { token },
    });
    const items = async (afterSeq: number) =>
      (
        (
          await ask(
            mac,
            'GET',
            `/v1/chats/${runId}/items?afterSeq=${afterSeq}&limit=50`,
          )
        ).body.items as { seq: number }[]
      ).map(({ seq }) => seq);
    const announced: number[] = [];
    const read: number[][] = [];
    const joined = vi.fn();
    window.on('joined', joined);
    window.on('item', (item: { runId: string; seq: number }) => {
      if (item.runId === runId) {
        announced.push(item.seq);
      }
    });
    window.on('rows_missed', (missed: { runId: string; afterSeq: number }) => {
      if (missed.runId === runId) {
        void items(missed.afterSeq).then((seqs) => read.push(seqs));
      }
    });
    try {
      window.emit('join', { runId });
      await vi.waitFor(() => expect(joined).toHaveBeenCalled());
      const shown = itemsOf('mac', runId).at(-1)!.seq;
      gateway.cut();
      await push('no-answer');
      writeFileSync(release, '');
      await vi.waitFor(async () =>
        expect((await row(server, runId)).status).toBe('completed'),
      );
      gateway.mend();
      await push();
      await vi.waitFor(() => expect(read).toHaveLength(1));
      const written = itemsOf('server', runId)
        .map(({ seq }) => seq)
        .filter((seq) => seq > shown);
      expect(written.length).toBeGreaterThan(0);
      expect(announced).not.toEqual(expect.arrayContaining(written));
      expect(read).toEqual([written]);
    } finally {
      window.disconnect();
    }
  });

  it(
    'leaves a working chat alone when this Mac starts again',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const release = join(root, 'release-2');
      const runId = await start(`WORK ${release}`);
      await same(runId);
      await stopDaemon(mac.child);
      mac = await boot('mac');
      expect(await row(mac, runId)).toMatchObject({ status: 'running' });
      expect((await ask(mac, 'GET', '/v1/agents/activity')).body).toEqual({
        working: false,
      });

      await push();
      writeFileSync(release, '');
      expect((await settled(runId)).status).toBe('completed');
      await same(runId);
    }),
    Infinity,
  );

  const askToStart = (runId: string) =>
    ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
      location: LOCATION,
    });
  const listed = (runId: string) =>
    vi.waitFor(async () =>
      expect(await row(mac, runId)).toMatchObject({
        id: runId,
        location: LOCATION,
      }),
    );

  it('lists a chat the server started though its answer broke off, and starts no second one', async () => {
    const runId = randomUUID();
    gateway.loseStart();
    const lost = await askToStart(runId);
    expect(lost.body.code).toBe('MACHINE_ANSWER_LOST');
    await listed(runId);

    const again = await askToStart(runId);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.id).toBe(runId);
  });

  it('lists a chat the server made though it answered the start with an error, and starts no second one', async () => {
    const runId = randomUUID();
    gateway.failStart();
    expect((await askToStart(runId)).status).toBe(500);
    await listed(runId);

    const again = await askToStart(runId);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.id).toBe(runId);
    expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
  });

  it('lists a chat the server started though this Mac could not write it at first', async () => {
    const runId = randomUUID();
    const database = writableDb('mac');
    database.exec(
      "create trigger full_disk before insert on runs begin select raise(abort, 'disk full'); end",
    );
    try {
      expect((await askToStart(runId)).status).toBe(500);
      expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
    } finally {
      database.exec('drop trigger full_disk');
      database.close();
    }
    await listed(runId);
  });

  it(
    'lists a chat the server started though this Mac was closed before it heard',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const runId = randomUUID();
      gateway.loseStart(true);
      expect((await askToStart(runId)).body.code).toBe('MACHINE_ANSWER_LOST');
      await push('no-answer');
      await stopDaemon(mac.child);
      mac = await boot('mac');
      expect(await row(mac, runId)).toBeUndefined();

      gateway.mend();
      await push();
      await listed(runId);
    }),
    Infinity,
  );

  it('starts nothing here for a press the server may have taken, whatever place it names now', async () => {
    const runId = randomUUID();
    const here = () =>
      ask(mac, 'POST', '/v1/chats', {
        runId,
        agentKind: 'claude',
        cwd: join(root, 'shelf'),
        location: null,
      });
    gateway.loseStart(true);
    expect((await askToStart(runId)).body.code).toBe('MACHINE_ANSWER_LOST');
    await push('no-answer');
    expect((await here()).status).toBe(409);
    expect(await row(mac, runId)).toBeUndefined();

    gateway.mend();
    await push();
    const found = await vi.waitFor(async () => {
      const answer = await here();
      expect(answer.status, JSON.stringify(answer.body)).toBe(201);
      return answer.body as unknown;
    });
    expect(found).toMatchObject({ id: runId, location: LOCATION });
    expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
  });

  it(
    'counts the tool calls of a chat there once in the figures of this Mac, after it started again too, and tells an open Stats',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const bashCalls = async (): Promise<number> => {
        const { body } = await ask(mac, 'GET', '/v1/stats/tool-usage');
        return (body.rows as { subject: string; calls: number }[])
          .filter(({ subject }) => subject === 'Bash')
          .reduce((sum, { calls }) => sum + calls, 0);
      };
      const before = await bashCalls();
      const { host, port, token } = mac.info;
      const told: unknown[] = [];
      const window = io(`http://${host}:${port}`, {
        path: '/ws',
        transports: ['websocket'],
        auth: { token },
      });
      window.on('usage_recorded', (event: { runId: string }) => {
        told.push(event.runId);
      });
      let runId: string;
      try {
        await vi.waitFor(() => expect(window.connected).toBe(true));
        runId = await start('OPEN https://github.com/acme/shelf/pull/9');
        await settled(runId);
        await same(runId);
        await vi.waitFor(() => expect(told).toContain(runId));
        await vi.waitFor(async () =>
          expect(await bashCalls()).toBe(before + 1),
        );
      } finally {
        window.disconnect();
      }

      await stopDaemon(mac.child);
      mac = await boot('mac');
      await push();
      await ask(server, 'PATCH', `/v1/chats/${runId}`, { title: 'Counted' });
      await vi.waitFor(async () =>
        expect((await row(mac, runId)).title).toBe('Counted'),
      );
      expect(await bashCalls()).toBe(before + 1);
    }),
    Infinity,
  );

  it('has the lines of a chat counted on the server that holds its folder, once in the figures of this Mac', async () => {
    const runId = randomUUID();
    const startSha = 'a'.repeat(40);
    const started = await ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
      approvalMode: 'ask',
      location: LOCATION,
      startSha,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    expect((await say(runId, 'Count my lines')).status).toBe(201);
    await settled(runId);
    await same(runId);
    const folder = {
      runId,
      root: String((await row(server, runId)).cwd),
      branch: null,
    };
    const lines = (name: 'mac' | 'server') =>
      rowsOf<{ kind: string }>(name, 'usage_activity', runId).filter(
        ({ kind }) => kind === 'lines',
      );

    const baseline = await ask(mac, 'POST', '/v1/stats/line-baselines', folder);
    expect(baseline.body).toEqual({ baseSha: startSha });
    const posted = await ask(mac, 'POST', '/v1/stats/line-snapshots', {
      ...folder,
      baseSha: startSha,
      linesAdded: 3,
      linesRemoved: 1,
      partial: false,
    });
    expect(posted.status, JSON.stringify(posted.body)).toBe(201);
    await vi.waitFor(() => {
      expect(lines('server')).toHaveLength(1);
      expect(lines('mac')).toEqual(lines('server'));
    });

    await push('no-answer');
    await push();
    await say(runId, 'Again');
    await settled(runId);
    await same(runId);
    await counted(runId, 2);
    expect(lines('mac')).toEqual(lines('server'));
    expect(lines('mac')).toHaveLength(1);
  });

  it('counts one chat’s work once however often it is copied', async () => {
    const runId = await start('Count me');
    await settled(runId);
    await same(runId);
    await counted(runId, 1);
    const figures = () => ask(mac, 'GET', `/v1/chats/${runId}/totals`);
    const there = await ask(server, 'GET', `/v1/chats/${runId}/totals`);
    gateway.cut();
    await push('no-answer');
    expect((await figures()).body).toEqual(there.body);
    gateway.mend();
    await push();
    await push('no-answer');
    await push();
    await say(runId, 'Again');
    await settled(runId);
    await same(runId);
    await counted(runId, 2);
  });

  it(
    'copies thousands of missed rows whole through a connection that keeps breaking',
    withHeartbeatLimit(THOUSANDS_LIMIT_MS, async () => {
      const runId = await start('Talk a lot');
      await settled(runId);
      await same(runId);
      gateway.cut();
      await push('no-answer');
      const before = await row(mac, runId);

      const database = writableDb('server');
      const rows = database
        .prepare('select * from items where run_id = ? order by seq')
        .all(runId);
      const last = rows.at(-1)!;
      const columns = Object.keys(last);
      const add = database.prepare(
        `insert into items (${columns.join(', ')}) values (${columns.map(() => '?').join(', ')})`,
      );
      database.exec('begin');
      for (let extra = 1; extra <= 5_000; extra += 1) {
        const copy = {
          ...last,
          id: randomUUID(),
          seq: Number(last.seq) + extra,
          payload: JSON.stringify({
            text: `${extra} ${'word '.repeat(extra % 90)}`,
          }),
        };
        add.run(...columns.map((column) => copy[column as keyof typeof copy]));
      }
      // The CLI's own number of a message is written into it later, and moves no date.
      const said = rows.find(({ role }) => role === 'user')!;
      database
        .prepare('update items set payload = ? where id = ?')
        .run(
          JSON.stringify({ ...JSON.parse(String(said.payload)), late: 'mark' }),
          said.id!,
        );
      database.exec('commit');
      database.close();

      gateway.mend();
      let draw = 7;
      let grown = 0;
      while (grown < rows.length + 400) {
        draw = (draw * 16_807) % 2_147_483_647;
        gateway.cutAfter(draw % 400_000);
        await push();
        await vi.waitFor(() => expect(gateway.spent).toBe(true));
        await push('no-answer');
        grown = itemsOf('mac', runId).length;
      }
      expect(grown).toBeLessThan(rows.length + 5_000);
      gateway.cutAfter(null);
      await push();
      await vi.waitFor(() =>
        expect(itemsOf('mac', runId)).toEqual(itemsOf('server', runId)),
      );
      expect(itemsOf('mac', runId)).toHaveLength(rows.length + 5_000);
      const after = await row(mac, runId);
      for (const field of ['project', 'taskId', 'groupId', 'color', 'notes']) {
        expect(after[field]).toEqual(before[field]);
      }
    }),
    Infinity,
  );

  /** A program that follows the chat on this Mac; it hangs up once `enough` says so. */
  async function follow(
    runId: string,
    enough: (frames: Frame[]) => boolean,
  ): Promise<Frame[]> {
    const { info } = mac;
    const response = await fetch(
      `http://${info.host}:${info.port}/api/v1/chats/${runId}/events`,
      {
        headers: {
          authorization: `Bearer ${info.token}`,
          'x-geniro-key': Buffer.from(
            JSON.stringify({ id: KEY_ID, name: 'Nightly', right: 'read' }),
          ).toString('base64url'),
        },
      },
    );
    expect(response.status).toBe(200);
    const frames: Frame[] = [];
    let rest = '';
    const decoder = new TextDecoder();
    for await (const chunk of response.body!) {
      rest += decoder.decode(chunk, { stream: true });
      const blocks = rest.split('\n\n');
      rest = blocks.pop()!;
      for (const block of blocks) {
        const event = /^event: (.*)$/m.exec(block)?.[1];
        if (event !== undefined) {
          const id = /^id: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)![1]!;
          frames.push({ id, event, data: JSON.parse(data) });
        }
        if (enough(frames)) {
          return frames;
        }
      }
    }
    return frames;
  }

  it('tells a program of no end while rows of it are still on their way', async () => {
    const release = join(root, 'release-long');
    const runId = await start(`WORK ${release}`);
    await same(runId);
    gateway.cut();
    await push('no-answer');
    writeFileSync(release, '');
    await vi.waitFor(async () =>
      expect((await row(server, runId)).status).toBe('completed'),
    );
    const database = writableDb('server');
    const said = database
      .prepare("select * from items where run_id = ? and role = 'user'")
      .get(runId)!;
    const columns = Object.keys(said);
    const add = database.prepare(
      `insert into items (${columns.join(', ')}) values (${columns.map(() => '?').join(', ')})`,
    );
    const { last } = database
      .prepare('select max(seq) as last from items where run_id = ?')
      .get(runId) as { last: number };
    const written = last + 1_000;
    database.exec('begin');
    for (let seq = last + 1; seq <= written; seq += 1) {
      const copy = { ...said, id: randomUUID(), seq };
      add.run(...columns.map((column) => copy[column as keyof typeof copy]));
    }
    database.exec('commit');
    database.close();

    const second = gateway.holdCopy({ of: runId, after: 1 });
    gateway.mend();
    await push();
    await second.asked;
    const frames = await follow(runId, (heard) => {
      const states = heard.filter(({ event }) => event === 'state');
      if (states.length === 2) {
        second.release();
      }
      return states.length >= 2 && states.at(-1)!.data.status !== 'running';
    });

    expect(frames.at(-1)!.data.status).toBe('completed');
    expect(Number(frames.findLast(({ id }) => id !== undefined)!.id)).toBe(
      written,
    );
  });

  const asTheyStand = async (
    path: string,
    projectId: string,
  ): Promise<void> => {
    const runId = randomUUID();
    const started = await ask(mac, 'POST', path, {
      runId,
      projectId,
      cwd: join(root, 'shelf'),
      prompt: 'Hello both',
      location: LOCATION,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    expect(started.body).toMatchObject({
      id: runId,
      location: LOCATION,
      project: { id: projectId },
    });
    expect((await settled(runId)).status).toBe('completed');
    await same(runId);
    const [there] = rowsOf<any>('server', 'runs', runId);
    expect(there.project_instructions).toContain('Say please');
    expect((await ask(server, 'GET', '/v1/teams')).body).toEqual([]);
  };
  const house = {
    instructionBlocks: [{ id: 'house', title: 'House', text: 'Say please' }],
  };

  it('sends a saved agent as it stands, with the instructions of this Mac’s project', async () => {
    const projectId = await projectAt('agents', house);
    await asTheyStand(
      `/v1/agent-library/${await agentNamed('Linus')}/runs`,
      projectId,
    );
  });

  it('takes an agent of this Mac into a chat that runs there, without its account here', async () => {
    const [lead, helper] = [
      await agentNamed('Linus', { location: LOCATION }),
      await agentNamed('Helper'),
    ];
    const { status, body } = await ask(
      mac,
      'POST',
      `/v1/agent-library/${lead}/runs`,
      { cwd: join(root, 'shelf'), prompt: 'Hello' },
    );
    expect(status, JSON.stringify(body)).toBe(201);
    await settled(body.id);
    expect(
      itemsOf('server', body.id).map(
        ({ payload }) => JSON.parse(payload) as { text?: string },
      ),
    ).toContainEqual(
      expect.objectContaining({ text: 'Hello', typedAt: expect.any(String) }),
    );

    const added = await ask(mac, 'POST', `/v1/teams/runs/${body.id}/agents`, {
      agentId: helper,
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    await vi.waitFor(async () =>
      expect(await row(mac, body.id)).toMatchObject({
        joinedAgents: [{ agentId: helper, by: 'user' }],
      }),
    );
    const [there] = rowsOf<{ team_snapshot: string }>(
      'server',
      'runs',
      body.id,
    );
    expect(there!.team_snapshot).toContain('Helper');
    await same(body.id);
    expect((await ask(server, 'GET', '/v1/agent-library')).body.agents).toEqual(
      [],
    );
  });

  it('runs a saved agent there without the connections its page here has off, also while this Mac is away', async () => {
    const id = await agentNamed('Margaret', { location: LOCATION });
    const { body } = await ask(mac, 'POST', `/v1/agent-library/${id}/runs`, {
      cwd: join(root, 'shelf'),
      prompt: 'Hello',
    });
    const runId = String(body.id);
    await settled(runId);
    const offThere = () =>
      (
        JSON.parse(rowsOf<any>('server', 'runs', runId)[0].team_snapshot) as {
          members: { mcpDisabled?: string[] }[];
        }
      ).members[0]!.mcpDisabled;
    expect(offThere()).toBeUndefined();
    const saved = await ask(mac, 'GET', `/v1/agent-library/${id}`);
    const written = await ask(mac, 'PUT', `/v1/agent-library/${id}`, {
      agent: { ...saved.body.agent, mcpDisabled: ['linear'] },
      baseHash: saved.body.hash,
    });
    expect(written.status, JSON.stringify(written.body)).toBe(200);
    const sent = await ask(mac, 'POST', `/v1/teams/runs/${runId}/messages`, {
      text: 'Go on',
      clientMessageId: randomUUID(),
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    await vi.waitFor(() => expect(offThere()).toEqual(['linear']));
  });

  it('sends along what was attached to the first message of a saved agent and to a card', async () => {
    const upload = await ask(mac, 'POST', '/v1/chats/uploads', {
      name: 'notes.txt',
      data: Buffer.from('from the Mac').toString('base64'),
    });
    const kept = join(root, 'other', 'brief.pdf');
    writeFileSync(kept, 'the brief');
    const agentId = await agentNamed('Radia', { location: LOCATION });
    const started = await ask(
      mac,
      'POST',
      `/v1/agent-library/${agentId}/runs`,
      {
        cwd: join(root, 'shelf'),
        prompt: `Read ${upload.body.path}, not /Users/me/typed.txt`,
        location: LOCATION,
      },
    );
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('attached'),
      title: 'Read the brief',
      agentId,
      status: 'todo',
    });
    const gone = join(root, 'other', 'gone.csv');
    writeFileSync(gone, '');
    for (const path of [kept, gone]) {
      const added = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/files`, {
        path,
      });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
    }
    rmSync(gone);
    const run = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
      from: 'todo',
    });
    expect(run.status, JSON.stringify(run.body)).toBe(201);
    await settled(started.body.id);
    await settled(run.body.runId);

    const heard = readFileSync(join(root, 'prompts.log'), 'utf8');
    const there = join(root, 'server', 'chat-uploads');
    const named = (name: string): string =>
      heard.match(
        new RegExp(`${there}/[0-9a-f-]{36}/${name}`.replaceAll('.', '\\.')),
      )?.[0] ?? '';
    expect(readFileSync(named('notes.txt'), 'utf8')).toBe('from the Mac');
    expect(readFileSync(named('brief.pdf'), 'utf8')).toBe('the brief');
    expect(heard).toContain('not /Users/me/typed.txt');
    expect(heard).toContain(
      'gone.csv (on the user’s Mac, not here: it is not there any more)',
    );
    expect(heard).not.toContain(kept);
    expect(heard).not.toContain(upload.body.path);
  });

  it('takes a message with a file sent again for the same message, and sends the file once', async () => {
    const runId = await start('Hello');
    await settled(runId);
    const upload = await ask(mac, 'POST', '/v1/chats/uploads', {
      name: 'again.txt',
      data: Buffer.from('said once').toString('base64'),
    });
    const clientMessageId = randomUUID();
    const send = (text: string) =>
      ask(mac, 'POST', `/v1/chats/${runId}/messages`, {
        text,
        clientMessageId,
      });
    const text = `Read ${upload.body.path}`;
    gateway.failing = '/v1/chats/uploads';
    try {
      expect((await send(text)).status).toBe(500);
    } finally {
      gateway.failing = null;
    }

    const atOnce = await Promise.all([send(text), send(text)]);
    const later = await send(text);

    expect([...atOnce, later].map(({ status }) => status)).toEqual([
      201, 201, 201,
    ]);
    const there = join(root, 'server', 'chat-uploads');
    expect(
      readdirSync(there, { recursive: true }).filter((path) =>
        String(path).endsWith('again.txt'),
      ),
    ).toHaveLength(1);
    expect((await send(`${text} now`)).status).toBe(409);
  });

  it(
    'takes a message with a file for the same one after this Mac started again',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const runId = await start('Hello');
      await settled(runId);
      const own = join(root, 'other', 'plan.txt');
      writeFileSync(own, 'the plan');
      const clientMessageId = randomUUID();
      const send = async () => {
        const copied = await ask(mac, 'POST', '/v1/chats/uploads/copy', {
          path: own,
          once: clientMessageId,
        });
        return ask(mac, 'POST', `/v1/chats/${runId}/messages`, {
          text: `Read ${copied.body.path}`,
          clientMessageId,
        });
      };
      const first = await send();
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      await settled(runId);
      await stopDaemon(mac.child);
      mac = await boot('mac');
      await push();
      rmSync(own);

      const again = await send();
      expect(again.status, JSON.stringify(again.body)).toBe(201);
      expect(again.body.id).toBe(first.body.id);
    }),
    Infinity,
  );

  it('sends a team as it stands, with the instructions of this Mac’s project', async () => {
    const projectId = await projectAt('teams', house);
    const team = await ask(mac, 'POST', '/v1/teams/of-agents', {
      definition: {
        name: 'Pair',
        members: [
          { id: 'lead', uses: await agentNamed('Alan') },
          { id: 'second', uses: await agentNamed('Grace') },
        ],
        lead: 'lead',
        instructionBlocks: [],
      },
    });
    expect(team.status, JSON.stringify(team.body)).toBe(201);
    await asTheyStand(`/v1/teams/${team.body.slug}/runs`, projectId);
  });

  it('runs a schedule there, and hears of its end', async () => {
    const schedule = await ask(mac, 'POST', '/v1/schedules', {
      projectId: await projectAt('nightly'),
      name: 'Nightly',
      prompt: 'Look around',
      target: { agentId: await agentNamed('Ada', { location: LOCATION }) },
      repeat: {
        kind: 'manual',
        time: null,
        date: null,
        weekday: null,
        everyHours: null,
      },
    });
    expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
    const path = `/v1/schedules/${schedule.body.id}`;
    await ask(mac, 'POST', `${path}/run-now`);
    const [due] = (await ask(mac, 'POST', '/v1/schedules/due')).body.fires;
    expect(due).toMatchObject({ elsewhere: true });
    const fired = await ask(
      mac,
      'POST',
      `/v1/schedules/fires/${due.fireId}/runs`,
      { branch: null, folder: due.folder, elsewhere: due.elsewhere },
    );
    expect(fired.status, JSON.stringify(fired.body)).toBe(201);
    expect(door.asked.at(-1)?.body).toMatchObject({ freshCopy: true });
    await settled(fired.body.runId);
    await same(fired.body.runId);
    expect(JSON.stringify(itemsOf('mac', fired.body.runId))).toContain(
      'Scheduled run of',
    );
    await vi.waitFor(async () =>
      expect((await ask(mac, 'GET', `${path}/fires`)).body.fires).toMatchObject(
        [{ state: 'done' }],
      ),
    );
  });

  describe.each([
    ['a saved agent whose start', 'fire-lost', 'start'],
    ['a bare agent app whose start', 'fire-lost-bare', 'start'],
    ['a bare agent app whose first message', 'fire-lost-words', 'message'],
  ])('a scheduled run of %s was not answered', (_who, folder, lost) => {
    it(
      'is known to its schedule once this Mac started again, and nothing starts beside it',
      withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
        const work = join(root, folder, 'done');
        const schedule = await ask(mac, 'POST', '/v1/schedules', {
          projectId: await projectAt(folder),
          name: 'Nightly',
          prompt: `WORK ${work}`,
          target: {
            ...(folder === 'fire-lost'
              ? { agentId: await agentNamed('Mary') }
              : { agentKind: 'claude' }),
            location: LOCATION,
          },
          repeat: {
            kind: 'manual',
            time: null,
            date: null,
            weekday: null,
            everyHours: null,
          },
        });
        expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
        const path = `/v1/schedules/${schedule.body.id}`;
        const fires = async () => {
          const all: { state: string; runId: string | null }[] = (
            await ask(mac, 'GET', `${path}/fires`)
          ).body.fires;
          return all.filter(({ state }) => state !== 'skipped');
        };
        const runNow = () => ask(mac, 'POST', `${path}/run-now`);
        const busy = { status: 409, body: { code: 'SCHEDULE_RUN_ACTIVE' } };
        await runNow();
        const [due] = (await ask(mac, 'POST', '/v1/schedules/due')).body.fires;

        if (lost === 'start') {
          gateway.loseStart(true);
        } else {
          gateway.loseMessage(true);
        }
        const fired = await ask(
          mac,
          'POST',
          `/v1/schedules/fires/${due.fireId}/runs`,
          { branch: null, folder: due.folder, elsewhere: due.elsewhere },
        );
        expect(fired, JSON.stringify(fired.body)).toMatchObject({
          status: 201,
          body: { state: 'started', runId: null },
        });
        expect(await runNow()).toMatchObject(busy);
        await stopDaemon(mac.child);
        mac = await boot('mac');
        expect(await runNow()).toMatchObject(busy);
        const edited = await ask(mac, 'PATCH', path, {
          prompt: `WORK ${work} EDITED`,
        });
        expect(edited.status, JSON.stringify(edited.body)).toBe(200);

        gateway.mend();
        await push();
        await vi.waitFor(async () => {
          expect(
            (await ask(mac, 'POST', '/v1/schedules/due')).body.fires,
          ).toEqual([]);
          expect(await fires()).toMatchObject([
            { state: 'started', runId: expect.any(String) },
          ]);
        });
        const runId = (await fires())[0]!.runId;
        expect(await runNow()).toMatchObject(busy);
        writeFileSync(work, '');
        await vi.waitFor(async () =>
          expect(await fires()).toMatchObject([{ state: 'done', runId }]),
        );
        const said = readFileSync(join(root, 'prompts.log'), 'utf8');
        expect(said.split(work)).toHaveLength(2);
        expect(said).not.toContain('EDITED');
      }),
      Infinity,
    );
  });

  it('starts no schedule there once its project was given another folder', async () => {
    const projectId = await projectAt('moved-from');
    const schedule = await ask(mac, 'POST', '/v1/schedules', {
      projectId,
      name: 'Moved',
      prompt: 'Look around',
      target: { agentId: await agentNamed('Radia', { location: LOCATION }) },
      repeat: {
        kind: 'manual',
        time: null,
        date: null,
        weekday: null,
        everyHours: null,
      },
    });
    expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
    await ask(mac, 'POST', `/v1/schedules/${schedule.body.id}/run-now`);
    const [due] = (await ask(mac, 'POST', '/v1/schedules/due')).body.fires;
    const moved = await ask(mac, 'PATCH', `/v1/projects/${projectId}`, {
      folder: join(root, 'moved-to'),
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const asked = door.asked.length;

    const fired = await ask(
      mac,
      'POST',
      `/v1/schedules/fires/${due.fireId}/runs`,
      { branch: null, folder: due.folder, elsewhere: due.elsewhere },
    );

    expect(fired).toMatchObject({
      status: 400,
      body: { code: 'RUN_PROJECT_MOVED' },
    });
    expect(door.asked).toHaveLength(asked);
  });

  it('runs a card again in the thread it has there, and stops that with the card', async () => {
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('board'),
      title: 'Tidy up',
      description: 'Sweep the floor',
      agentId: await agentNamed('Joan', { location: LOCATION }),
      status: 'todo',
    });
    const run = async (from: string, prompt?: string): Promise<string> => {
      const started = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
        from,
        prompt,
      });
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      return started.body.runId as string;
    };
    const runId = await run('todo');
    await settled(runId);
    expect(await run('in_progress', `WORK ${join(root, 'never')}`)).toBe(runId);
    await vi.waitFor(async () =>
      expect((await row(mac, runId)).status).toBe('running'),
    );
    const deleted = await ask(
      mac,
      'DELETE',
      `/v1/tasks/${card.body.id}?stopAgent=true`,
    );
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    await vi.waitFor(async () =>
      expect((await row(server, runId)).status).toBe('cancelled'),
    );
  });

  it('takes what the autopilot says for its own word, and a person’s press for theirs', async () => {
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('unattended'),
      title: 'Tidy up alone',
      description: 'Sweep the floor',
      agentId: await agentNamed('Peggy', { location: LOCATION }),
      status: 'todo',
    });
    const run = async (startedBy: 'user' | 'autopilot'): Promise<string> => {
      const {
        body: { status },
      } = await ask(mac, 'GET', `/v1/tasks/${card.body.id}`);
      const started = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
        from: status,
        startedBy,
      });
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      const { runId } = started.body as { runId: string };
      // The copy still shows the turn before until it hears of this one.
      await vi.waitFor(async () =>
        expect((await row(server, runId)).status).toBe('completed'),
      );
      await same(runId);
      await settled(runId);
      return runId;
    };
    const attended = (runId: string) =>
      rowsOf<{ attended: number }>('server', 'runs', runId)[0]!.attended;

    const runId = await run('user');
    expect(await run('autopilot')).toBe(runId);
    expect(attended(runId)).toBe(0);
    expect(await run('user')).toBe(runId);
    expect(attended(runId)).toBe(1);
  });

  it('gives a program its documented actions there, within its key', async () => {
    const program = (
      right: 'read' | 'run',
      method: string,
      path: string,
      body?: unknown,
      number: string = randomUUID(),
    ) =>
      ask(mac, method, `/api/v1/chats/${path}`, body, {
        'idempotency-key': number,
        'x-geniro-key': Buffer.from(
          JSON.stringify({ id: KEY_ID, name: 'Nightly', right }),
        ).toString('base64url'),
      });
    const read = async (runId: string): Promise<Reply['body']> => {
      const { body } = await program('run', 'GET', runId);
      return body as Record<string, unknown>;
    };

    const runId = await start(`WORK ${join(root, 'never-done')}`);
    await same(runId);
    expect((await program('read', 'POST', `${runId}/stop`)).status).toBe(403);
    expect(await row(server, runId)).toMatchObject({ status: 'running' });
    expect(await program('run', 'POST', `${runId}/stop`)).toMatchObject({
      status: 200,
      body: { stopped: true },
    });
    await vi.waitFor(async () =>
      expect((await row(server, runId)).status).toBe('cancelled'),
    );
    await vi.waitFor(async () =>
      expect((await read(runId)).chat.status).toBe('stopped'),
    );

    const number = randomUUID();
    const send = () =>
      program('run', 'POST', `${runId}/messages`, { message: 'ASK' }, number);
    const sent = await send();
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    expect((await send()).body.seq).toBe(sent.body.seq);
    const question = await vi.waitFor(async () => {
      const { chat, waiting } = await read(runId);
      expect(chat.status).toBe('waiting');
      expect(waiting).toMatchObject([{ event: 'question' }]);
      return waiting[0].data.id as string;
    });
    const answered = await program('run', 'POST', `${runId}/answers`, {
      question,
      answer: 'Switch to UTC',
    });
    expect(answered.status, JSON.stringify(answered.body)).toBe(202);
    await settled(runId);
    await same(runId);
    expect(JSON.stringify(itemsOf('mac', runId))).toContain('Heard: ');
    expect((await read(runId)).waiting).toEqual([]);

    const locked = await start('RUN make');
    await vi.waitFor(async () =>
      expect((await read(locked)).waiting).toMatchObject([
        { event: 'approval', data: { text: 'make' } },
      ]),
    );
    const [{ data }] = (await read(locked)).waiting;
    expect(
      await program('run', 'POST', `${locked}/answers`, {
        question: data.id,
        answer: 'Yes, and always',
      }),
    ).toMatchObject({ status: 400 });
    await program('run', 'POST', `${locked}/stop`);
  });

  it('starts one chat of a server agent however often a program asks under one key', async () => {
    const projectId = await projectAt('program');
    await agentNamed('Hedy', { location: LOCATION });
    const number = randomUUID();
    const begin = (message: string) =>
      ask(
        mac,
        'POST',
        '/api/v1/chats',
        { agent: 'Hedy', project: projectId, message },
        {
          'idempotency-key': number,
          'x-geniro-key': Buffer.from(
            JSON.stringify({ id: KEY_ID, name: 'Nightly', right: 'run' }),
          ).toString('base64url'),
        },
      );

    const first = await begin('Hello');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    await settled(first.body.id);
    const again = await begin('Hello');

    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    await same(first.body.id);
    expect(
      rowsOf('server', 'items', first.body.id).filter(
        (item) => (item as { role: string }).role === 'user',
      ),
    ).toHaveLength(1);
    expect(await row(mac, first.body.id)).toMatchObject({
      startedWith: 'Nightly',
    });
    expect((await begin('Another')).status).toBe(409);
  });

  it('delivers what a thread of this Mac says where the chat runs', async () => {
    const runId = await start('Hello');
    await settled(runId);
    const from = await ask(mac, 'POST', '/v1/chats', {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
      approvalMode: 'ask',
    });
    const told = await ask(
      mac,
      'POST',
      `/v1/mcp/${from.body.id}/agent`,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'message_thread',
          arguments: { thread: runId, message: 'The port is 4100 now' },
        },
      },
      { accept: 'application/json, text/event-stream' },
    );
    expect(JSON.stringify(told.body)).toContain('woken');

    await vi.waitFor(() =>
      expect(readFileSync(join(root, 'prompts.log'), 'utf8')).toContain(
        'The port is 4100 now',
      ),
    );
    expect(readFileSync(join(root, 'prompts.log'), 'utf8')).toContain(
      `reply address for message_thread: ${from.body.id}`,
    );
    await settled(runId);
    await same(runId);
    // Kept as sent and nothing more: no turn of this Mac is owed it.
    expect(rowsOf('mac', 'thread_messages', runId)).toMatchObject([
      { status: 'delivered', woke_at: null, wakes: 0, delivery_id: null },
    ]);
  });

  it('lowers the flag of a chat there once the manager of this Mac passed the answer on', async () => {
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const runId = await start(
      `TOOL notify_user ${JSON.stringify({ message: 'Turn the VPN on' })}`,
    );
    await settled(runId);
    await vi.waitFor(async () =>
      expect(await row(mac, runId)).toMatchObject({
        flag: { message: 'Turn the VPN on' },
      }),
    );
    const told = await ask(
      mac,
      'POST',
      `/v1/mcp/${manager.body.id}/agent`,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'tell_threads',
          arguments: { to: [runId], message: 'The VPN is on' },
        },
      },
      { accept: 'application/json, text/event-stream' },
    );
    expect(JSON.stringify(told.body)).not.toContain('refused');
    await vi.waitFor(async () =>
      expect(await row(mac, runId)).toMatchObject({ flag: null }),
    );
  });

  it('lowers the flag the user put away with Got it on the server too, once it answers', async () => {
    const runId = await start(
      `TOOL notify_user ${JSON.stringify({ message: 'Plug it in' })}`,
    );
    await settled(runId);
    await vi.waitFor(async () =>
      expect(await row(mac, runId)).toMatchObject({
        flag: { message: 'Plug it in' },
      }),
    );
    await push('no-answer');
    const gotIt = await ask(
      mac,
      'POST',
      `/v1/command-center/done/${runId}/dismiss`,
      {},
    );
    expect(gotIt.status, JSON.stringify(gotIt.body)).toBe(201);
    await vi.waitFor(async () =>
      expect((await row(mac, runId)).flag ?? null).toBeNull(),
    );
    expect((await row(server, runId)).flag).toBeTruthy();

    await push();
    await vi.waitFor(async () =>
      expect((await row(server, runId)).flag ?? null).toBeNull(),
    );
    expect((await row(mac, runId)).flag ?? null).toBeNull();
  });

  const toolCall = (runId: string, name: string, args: object) =>
    ask(
      mac,
      'POST',
      `/v1/mcp/${runId}/agent`,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      },
      { accept: 'application/json, text/event-stream' },
    );
  /** The agent of a chat there writes to a thread of this Mac. */
  const replyFrom = async (runId: string, to: string, message: string) => {
    await say(
      runId,
      `TOOL message_thread ${JSON.stringify({ thread: to, message })}`,
    );
    await settled(runId);
    await same(runId);
  };

  it('lets a chat there answer the chat of a project that asked it, and quotes what it was asked', async () => {
    const projectId = await projectAt('asked');
    const asker = await ask(mac, 'POST', `/v1/projects/${projectId}/chats`, {
      agentKind: 'claude',
    });
    expect(asker.status, JSON.stringify(asker.body)).toBe(201);
    const runId = randomUUID();
    const started = await ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
      projectId,
      location: LOCATION,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    await say(runId, 'Hello');
    await settled(runId);
    const asked = await toolCall(asker.body.id, 'tell_threads', {
      to: [runId],
      message: 'How far are you?',
    });
    expect(JSON.stringify(asked.body)).not.toContain('refused');
    await settled(runId);
    await same(runId);

    await replyFrom(runId, asker.body.id, 'Half way');
    await vi.waitFor(() =>
      expect(
        rowsOf<{ text: string }>('mac', 'thread_messages', asker.body.id),
      ).toMatchObject([{ text: 'Half way' }]),
    );
    await vi.waitFor(() =>
      expect(JSON.stringify(itemsOf('mac', asker.body.id))).toContain(
        'How far are you?',
      ),
    );
  });

  it('shows the manager that it awaits the reply of a chat there, and quotes what it asked', async () => {
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const managerIdle = () =>
      vi.waitFor(() =>
        expect(
          rowsOf<{ status: string }>('mac', 'runs', manager.body.id)[0]!.status,
        ).toBe('failed'),
      );
    // It has had a turn, so a reply can wake it; its CLI here fails at once.
    await say(manager.body.id, 'Morning');
    await managerIdle();
    const runId = await start('Hello');
    await settled(runId);
    const awaiting = async () => {
      const { body } = await ask(mac, 'GET', '/v1/command-center/board');
      return (
        body.cards as {
          run: { id: string };
          contact: { awaitingReply: boolean };
        }[]
      ).find((card) => card.run.id === runId)?.contact.awaitingReply;
    };
    await toolCall(manager.body.id, 'tell_threads', {
      to: [runId],
      message: 'Status?',
      expect_reply: true,
    });
    await vi.waitFor(async () => expect(await awaiting()).toBe(true));
    await settled(runId);

    await replyFrom(runId, manager.body.id, 'Soon');
    await managerIdle();
    expect((await say(manager.body.id, 'What did it say?')).status).toBe(201);
    await vi.waitFor(() =>
      expect(
        itemsOf('mac', manager.body.id).map(({ payload }) => payload),
      ).toContainEqual(
        expect.stringContaining('"inReplyTo":{"text":"Status?"'),
      ),
    );
  });

  const standingFor = async (runId: string) => {
    const { body } = await ask(mac, 'GET', '/v1/command-center/permissions');
    return (
      body.permissions as {
        id: string;
        words: string;
        threads: { runId: string; state: string; machine: string | null }[];
      }[]
    ).filter(({ threads }) => threads.some((one) => one.runId === runId));
  };
  const endFor = (id: string, runId: string) =>
    ask(mac, 'POST', `/v1/command-center/permissions/${id}/end`, { runId });
  const saidEnded = (managerId: string) =>
    itemsOf('mac', managerId).some(({ payload }) =>
      payload.includes('You ended your permission'),
    );
  const allowedThere = (runId: string) =>
    rowsOf<{ permission: string | null; permission_ended: string | null }>(
      'server',
      'thread_messages',
      runId,
    ).filter((row) => row.permission !== null && row.permission_ended === null);
  /** The user says it to the manager, who passes it on as their permission. */
  const permits = async (
    managerId: string,
    words: string,
    runId: string,
    forMs?: number,
  ) => {
    expect((await say(managerId, words)).status).toBe(201);
    const isOver = (status?: string) =>
      itemsOf('mac', managerId).some(({ payload }) =>
        payload.includes(words),
      ) && status === 'failed';
    await vi.waitFor(() =>
      expect(
        isOver(rowsOf<{ status: string }>('mac', 'runs', managerId)[0]?.status),
      ).toBe(true),
    );
    // Its CLI here fails at once, and the user's words are passed on in an open turn alone.
    const database = writableDb('mac');
    database
      .prepare(
        "delete from items where run_id = ? and kind in ('turn_complete', 'turn_cancelled', 'error')",
      )
      .run(managerId);
    database.close();
    return async () =>
      JSON.stringify(
        await toolCall(managerId, 'tell_threads', {
          to: [runId],
          message: 'Go on by yourself.',
          expect_reply: false,
          permission: {
            give: true,
            ...(forMs === undefined
              ? {}
              : { until: new Date(Date.now() + forMs).toISOString() }),
          },
        }),
      );
  };

  it('keeps a permission the server may have taken where the user can end it, and ends it there once it answers', async () => {
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const runId = await start('Hello');
    await settled(runId);
    const pass = await permits(
      manager.body.id,
      'They may merge by themselves',
      runId,
    );
    gateway.loseMessage(true);
    expect(await pass()).toContain('unknown');
    await push('no-answer');
    await vi.waitFor(() => expect(allowedThere(runId)).toHaveLength(1));

    const [permission] = await standingFor(runId);
    await endFor(permission!.id, runId);
    expect(await standingFor(runId)).toMatchObject([
      { threads: [{ state: 'ending', machine: 'Dev server' }] },
    ]);
    expect(saidEnded(manager.body.id)).toBe(false);

    gateway.mend();
    await push();
    await vi.waitFor(() => expect(allowedThere(runId)).toEqual([]));
    await vi.waitFor(async () => expect(await standingFor(runId)).toEqual([]));
    expect(saidEnded(manager.body.id)).toBe(true);
    await settled(runId);
  });

  it('keeps the permission a lost one was to replace, which its thread still works by, and ends it there', async () => {
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const runId = await start('Hello');
    await settled(runId);
    const words = ['They may merge by themselves', 'Finish, but do not merge'];
    await (
      await permits(manager.body.id, words[0]!, runId)
    )();
    await vi.waitFor(() => expect(allowedThere(runId)).toHaveLength(1));
    await settled(runId);
    const pass = await permits(manager.body.id, words[1]!, runId);

    gateway.cut();
    expect(await pass()).toContain('unknown');
    const standing = await standingFor(runId);
    expect(standing.map((one) => one.words.includes(words[1]!))).toEqual([
      false,
      true,
    ]);
    expect(allowedThere(runId)).toHaveLength(1);

    expect(standing.map(({ threads }) => threads[0]!.state)).toEqual([
      'stands',
      'unconfirmed',
    ]);

    await push('no-answer');
    gateway.mend();
    await push();
    // It never came, so what the thread works by stands, and it alone.
    await vi.waitFor(async () =>
      expect(await standingFor(runId)).toMatchObject([
        {
          words: expect.stringContaining(words[0]!),
          threads: [{ state: 'stands' }],
        },
      ]),
    );
    expect(
      itemsOf('mac', manager.body.id).some(({ payload }) =>
        payload.includes('Your permission does not stand'),
      ),
    ).toBe(true);
    await endFor(standing[0]!.id, runId);
    await vi.waitFor(() => expect(allowedThere(runId)).toEqual([]));
    expect(await standingFor(runId)).toEqual([]);
    await settled(runId);
  });

  /** A chat there the user let go on without them. */
  const allowed = async (words: string) => {
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const runId = await start('Hello');
    await settled(runId);
    await (
      await permits(manager.body.id, words, runId)
    )();
    await vi.waitFor(() => expect(allowedThere(runId)).toHaveLength(1));
    await settled(runId);
    return runId;
  };

  it('ends a permission on the server when this Mac is taken out of it', async () => {
    const runId = await allowed('The second may merge');
    const erased = await ask(
      server,
      'DELETE',
      '/v1/machine-sync/homes',
      undefined,
      { 'x-geniro-main': server.info.mainToken },
    );
    expect(erased.status, JSON.stringify(erased.body)).toBe(200);
    expect(allowedThere(runId)).toEqual([]);
  });

  it(
    'ends a permission on the server at its time with this Mac away, by the clock there',
    withHeartbeatLimit(15_000, async () => {
      const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
        agentKind: 'claude',
      });
      const runId = await start('Hello');
      await settled(runId);
      const pass = await permits(manager.body.id, 'For a moment', runId, 3_000);
      await pass();
      await vi.waitFor(() => expect(allowedThere(runId)).toHaveLength(1));
      gateway.cut();
      await push('no-answer');
      const [permission] = await standingFor(runId);
      await endFor(permission!.id, runId);

      await vi.waitFor(() => expect(allowedThere(runId)).toEqual([]));
      expect(
        rowsOf<{ permission_ended: string | null }>(
          'server',
          'thread_messages',
          runId,
        ).map((row) => row.permission_ended),
      ).toContain('time');
      expect(await standingFor(runId)).toMatchObject([
        { threads: [{ state: 'ending' }] },
      ]);
      gateway.mend();
      await push();
      await vi.waitFor(async () =>
        expect(await standingFor(runId)).toEqual([]),
      );
      await settled(runId);
    }),
    Infinity,
  );

  it('tells the manager of a finish it never saw start: a chat there done before and done again', async () => {
    const finish = (summary: string) =>
      `TOOL record_outcome ${JSON.stringify({ outcome: 'success', summary, needs_you: '' })}`;
    const runId = await start(finish('Swept'));
    await settled(runId);
    await same(runId);
    // Opened after the chat was done, which puts it on the manager's roster.
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const toldDone = () =>
      itemsOf('mac', manager.body.id).filter(({ payload }) =>
        payload.includes(`"threadDone":[{"runId":"${runId}"`),
      ).length;
    await vi.waitFor(() => expect(toldDone()).toBe(1));

    await push('no-answer');
    const again = await ask(server, 'POST', `/v1/chats/${runId}/messages`, {
      text: finish('Swept again'),
      clientMessageId: randomUUID(),
    });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    await vi.waitFor(async () =>
      expect((await row(server, runId)).status).toBe('completed'),
    );
    await push();
    await vi.waitFor(() => expect(toldDone()).toBe(2));
  });

  it('brings the manager the answer to a Reply in a chat there it does not hold, and no other chat with it', async () => {
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
    });
    const [runId, other] = [await start('Hello'), await start('Hello')];
    await settled(runId);
    await settled(other);
    const held = () => {
      const database = new DatabaseSync(join(root, 'mac', 'geniro.db'), {
        readOnly: true,
      });
      try {
        return database
          .prepare(
            'select thread_run_id from command_center_roster where manager_run_id = ?',
          )
          .all(manager.body.id)
          .map((entry) => entry.thread_run_id);
      } finally {
        database.close();
      }
    };
    expect(held()).not.toContain(runId);

    const clientMessageId = randomUUID();
    const marked = {
      answer: 'final',
      reply_to: managerReplyKey(clientMessageId),
    };
    const replied = await ask(mac, 'POST', `/v1/chats/${runId}/messages`, {
      text: `TOOL record_outcome ${JSON.stringify(marked)}`,
      clientMessageId,
      fromManager: true,
    });
    expect(replied.status, JSON.stringify(replied.body)).toBe(201);

    const answers = () =>
      itemsOf('mac', manager.body.id).filter(({ payload }) =>
        payload.includes(`"threadReplied":{"runId":"${runId}"`),
      );
    await vi.waitFor(() => expect(answers()).toHaveLength(1));
    expect(answers()[0]!.payload).toContain('Tool said: ');
    expect(held()).toContain(runId);
    expect(held()).not.toContain(other);
  });

  it(
    'still counts the open question of a chat there after this Mac started again, the server silent',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const runId = await start('ASK');
      const open = () =>
        ask(mac, 'GET', `/v1/chats/${runId}/state`).then(
          ({ body }) => body.openRequests as unknown[],
        );
      await vi.waitFor(async () => expect(await open()).toHaveLength(1));
      const asked = await open();
      await vi.waitFor(async () =>
        expect(await row(mac, runId)).toMatchObject({ awaiting: 'question' }),
      );
      await push('no-answer');
      await stopDaemon(mac.child);
      mac = await boot('mac');
      expect(await open()).toEqual(asked);

      await push();
      const [card] = asked as { payload: { id: string } }[];
      const answered = await ask(
        mac,
        'POST',
        `/v1/chats/${runId}/questions/${encodeURIComponent(card!.payload.id)}/verdict`,
        { allow: true, answer: 'UTC' },
      );
      expect(answered.status, JSON.stringify(answered.body)).toBe(204);
      await settled(runId);
      await vi.waitFor(async () => expect(await open()).toEqual([]));
    }),
    Infinity,
  );

  it('is in the list of this Mac when it was begun in the server’s own window, and goes on from either', async () => {
    const begun = await ask(server, 'POST', '/v1/chats', {
      runId: randomUUID(),
      agentKind: 'claude',
      cwd: join(root, 'there'),
      approvalMode: 'ask',
    });
    expect(begun.status, JSON.stringify(begun.body)).toBe(201);
    const runId = String(begun.body.id);
    expect(await row(mac, runId)).toBeUndefined();
    const told = await ask(server, 'POST', `/v1/chats/${runId}/messages`, {
      text: 'Said there',
      clientMessageId: randomUUID(),
    });
    expect(told.status, JSON.stringify(told.body)).toBe(201);

    expect(await settled(runId)).toMatchObject({
      location: LOCATION,
      project: null,
      machine: { name: 'Dev server', folder: null },
    });
    expect((await say(runId, 'Said here')).status).toBe(201);
    await vi.waitFor(() =>
      expect(JSON.stringify(itemsOf('server', runId))).toContain(
        'You said: Said here',
      ),
    );
    await settled(runId);
    await same(runId);

    expect((await ask(mac, 'POST', `/v1/chats/${runId}/archive`)).status).toBe(
      200,
    );
    expect(await row(mac, runId)).toBeUndefined();
    expect(await row(server, runId)).toBeUndefined();
    expect((await ask(mac, 'DELETE', `/v1/chats/${runId}`)).status).toBe(200);
    expect(rowsOf('server', 'runs', runId)).toEqual([]);
  });

  it('does not come back to this Mac once its copy was removed here alone, though it goes on in the server’s own window', async () => {
    const begin = async (): Promise<string> => {
      const { body } = await ask(server, 'POST', '/v1/chats', {
        runId: randomUUID(),
        agentKind: 'claude',
        cwd: join(root, 'there'),
        approvalMode: 'ask',
      });
      const sent = await ask(server, 'POST', `/v1/chats/${body.id}/messages`, {
        text: 'Said there',
        clientMessageId: randomUUID(),
      });
      expect(sent.status, JSON.stringify(sent.body)).toBe(201);
      return String(body.id);
    };
    const runId = await begin();
    await settled(runId);
    gateway.cut();
    await push('no-answer');
    const gone = await ask(mac, 'DELETE', `/v1/chats/${runId}?copy=only`);
    expect(gone.body).toEqual({ deleted: true });
    gateway.mend();
    await push();

    const later = await begin();
    await settled(later);
    expect(rowsOf('mac', 'runs', runId)).toEqual([]);
    expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
  });

  const startedHere = async (runId: string): Promise<void> => {
    const started = await ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
  };
  const beganThere = async (runId: string, text: string): Promise<void> => {
    const begun = await ask(server, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'there'),
    });
    expect(begun.status, JSON.stringify(begun.body)).toBe(201);
    const told = await ask(server, 'POST', `/v1/chats/${runId}/messages`, {
      text,
      clientMessageId: randomUUID(),
    });
    expect(told.status, JSON.stringify(told.body)).toBe(201);
  };

  it("tells the agent of a Mac's chat that no Finder stands where it runs, and analyses it in the Mac's folder", async () => {
    const runId = await start('Say which computer you are on');
    await settled(runId);
    await same(runId);
    const system = () =>
      readFileSync(join(root, 'prompts.log.system'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as [string, string])
        .findLast(([prompt]) => prompt.includes('which computer'))![1];
    expect(system()).not.toContain('Finder');
    expect(system()).toContain("This chat runs on a server of the user's");
    const listed = await ask(
      server,
      'POST',
      `/v1/mcp/${runId}/agent`,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'execute',
          arguments: {
            code: "return [await geniro.describe('list_threads'), await geniro.describe('show_artifact')]",
            description: 'Read two descriptions',
          },
        },
      },
      { accept: 'application/json, text/event-stream' },
    );
    const descriptions = JSON.stringify(listed.body);
    expect(descriptions).toContain("Geniro threads on the user's Mac");
    expect(descriptions).toContain("copies the folder's path");
    expect(descriptions).not.toContain('Finder');

    const analysis = await ask(mac, 'POST', `/v1/chats/${runId}/analyses`, {
      agentKind: 'claude',
    });
    expect(analysis.status, JSON.stringify(analysis.body)).toBe(201);
    expect(analysis.body.cwd).toBe(join(root, 'shelf'));
  });

  it('leaves a chat of this Mac as it was though the server has one of its own under the same id', async () => {
    const [shared, other] = [randomUUID(), randomUUID()];
    await startedHere(shared);
    const [mine] = rowsOf<object>('mac', 'runs', shared);
    gateway.cut();
    await push('no-answer');
    // The newer of the two is asked for first.
    await beganThere(other, 'Another one');
    await beganThere(shared, 'The one there');
    gateway.mend();
    await push();

    await listed(other);
    expect(rowsOf('mac', 'runs', shared)).toEqual([mine]);
    expect(itemsOf('mac', shared)).toEqual([]);
  });

  it('starts nothing on the server under the id of a chat this Mac already has', async () => {
    const runId = randomUUID();
    await startedHere(runId);

    const again = await askToStart(runId);

    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toMatchObject({ id: runId, location: null });
    expect(rowsOf('server', 'runs', runId)).toEqual([]);
  });

  describe('what its agent asks of this Mac', () => {
    /** A call of the chat's agent, as its CLI on the server makes it. */
    const call = async (
      runId: string,
      name: string,
      args: object = {},
      memberId = 'agent',
    ) => {
      const { status, body } = await ask(
        server,
        'POST',
        `/v1/mcp/${runId}/${memberId}`,
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        },
        { accept: 'application/json, text/event-stream' },
      );
      expect(status, JSON.stringify(body)).toBe(200);
      const { result } = body as {
        result: { content: { text: string }[]; isError?: boolean };
      };
      return {
        text: result.content[0]!.text,
        isError: result.isError === true,
      };
    };

    it('works its card on the board here, its screenshot with the report', async () => {
      const grace = await agentNamed('Grace', { location: LOCATION });
      const card = await ask(mac, 'POST', '/v1/tasks', {
        projectId: await projectAt('reported'),
        title: 'Draw the shelf',
        agentId: grace,
        status: 'todo',
      });
      const kept = join(root, 'other', 'mock.txt');
      writeFileSync(kept, 'the mock-up');
      expect(
        (
          await ask(mac, 'POST', `/v1/tasks/${card.body.id}/files`, {
            path: kept,
          })
        ).status,
      ).toBe(201);
      const run = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
        from: 'todo',
      });
      expect(run.status, JSON.stringify(run.body)).toBe(201);
      const runId = String(run.body.runId);
      const { cwd } = await settled(runId);
      const shot = join(String(cwd), 'shot.png');
      writeFileSync(shot, 'a picture');

      const reported = await call(
        runId,
        'update_task',
        {
          status: 'in_review',
          report: `Drawn. ![the shelf](${shot}) ![no](/etc/secret.png)`,
        },
        grace,
      );
      expect(reported.isError, reported.text).toBe(false);
      expect(reported.text).toContain('/etc/secret.png is outside');

      const { body: now } = await ask(mac, 'GET', `/v1/tasks/${card.body.id}`);
      expect(now).toMatchObject({ status: 'in_review', runId });
      const copy = /!\[the shelf\]\(([^)]+)\)/.exec(now.report)![1]!;
      expect(copy).toContain(join(root, 'mac'));
      expect(readFileSync(copy, 'utf8')).toBe('a picture');

      const read = await call(runId, 'get_task', {}, grace);
      expect(read.text).not.toContain(kept);
      const there = new RegExp(
        `${join(root, 'server', 'chat-uploads')}/[0-9a-f-]{36}/mock.txt`,
      ).exec(read.text)![0];
      expect(readFileSync(there, 'utf8')).toBe('the mock-up');

      const made = await call(
        runId,
        'create_task',
        { project: 'reported', title: 'Paint it', type: 'task' },
        grace,
      );
      expect(made.text).toContain('Paint it');
      expect(
        JSON.stringify((await ask(server, 'GET', '/v1/tasks')).body),
      ).not.toContain('Paint it');

      const nobody = await call(runId, 'create_task', {
        project: 'reported',
        title: 'Sell it',
        type: 'task',
      });
      expect(nobody).toMatchObject({ isError: true });
      expect(
        JSON.stringify((await ask(mac, 'GET', '/v1/tasks')).body),
      ).not.toContain('Sell it');
    });

    it('has what it says of its card kept while this Mac is away, and written once it is back', async () => {
      const grace = await agentNamed('Keeper', { location: LOCATION });
      const projectId = await projectAt('kept');
      const initiative = async (title: string): Promise<string> => {
        const made = await ask(mac, 'POST', '/v1/tasks', {
          projectId,
          title,
          type: 'epic',
        });
        return String(made.body.id);
      };
      const named = await initiative('Named by the agent');
      const picked = await initiative('Picked by the user');
      const started: { id: string; runId: string }[] = [];
      for (const title of [
        'Moved by hand',
        'Left to its agent',
        'Filed by hand',
      ]) {
        const card = await ask(mac, 'POST', '/v1/tasks', {
          projectId,
          title,
          agentId: grace,
          status: 'todo',
        });
        const id = String(card.body.id);
        const run = await ask(mac, 'POST', `/v1/tasks/${id}/runs`, {
          from: 'todo',
        });
        expect(run.status, JSON.stringify(run.body)).toBe(201);
        const runId = String(run.body.runId);
        await settled(runId);
        started.push({ id, runId });
      }
      const [moved, waiting, filed] = started;
      gateway.cut();
      await push('no-answer');
      const theirs = { status: 'in_review', report: 'Weighed.' };
      const said = await Promise.all([
        call(moved!.runId, 'update_task', theirs, grace),
        call(waiting!.runId, 'update_task', theirs, grace),
        call(
          filed!.runId,
          'update_task',
          { epic: named, priority: 'high', report: 'Weighed.' },
          grace,
        ),
      ]);
      for (const { isError, text } of said) {
        expect(isError, text).toBe(false);
        expect(text).toContain('do not send it again');
      }
      const refiled = await ask(mac, 'PATCH', `/v1/tasks/${filed!.id}`, {
        parentId: picked,
      });
      expect(refiled.status, JSON.stringify(refiled.body)).toBe(200);
      const status = await ask(mac, 'PATCH', `/v1/tasks/${moved!.id}/status`, {
        from: 'in_progress',
        to: 'done',
      });
      expect(status.status, JSON.stringify(status.body)).toBe(200);
      gateway.mend();
      await push();
      const card = async (id: string): Promise<unknown> =>
        (await ask(mac, 'GET', `/v1/tasks/${id}`)).body;
      await vi.waitFor(async () => {
        expect(await card(waiting!.id)).toMatchObject({
          status: 'in_review',
          report: 'Weighed.',
        });
        expect(await card(moved!.id)).toMatchObject({
          status: 'done',
          report: 'Weighed.',
        });
        expect(await card(filed!.id)).toMatchObject({
          parent: { id: picked },
          priority: 'high',
          report: 'Weighed.',
        });
        expect(rowsOf('server', 'kept_reports', moved!.runId)).toEqual([]);
      });
    }, 60_000);

    it('sees the threads and the chats of this Mac, and writes to one', async () => {
      const here = await ask(mac, 'POST', '/v1/chats', {
        runId: randomUUID(),
        agentKind: 'claude',
        cwd: join(root, 'shelf'),
        approvalMode: 'ask',
        firstMessage: 'Weigh the parcels',
      });
      const runId = await start('Hello');
      await settled(runId);

      const listed = (await call(runId, 'list_threads', { limit: 50 })).text;
      expect(listed).toContain(here.body.id);
      expect(listed).not.toContain(runId);

      const told = await call(runId, 'message_thread', {
        thread: here.body.id,
        message: 'Weigh the red one twice',
      });
      expect(told.isError, told.text).toBe(false);
      expect(rowsOf('mac', 'thread_messages', here.body.id)).toMatchObject([
        { from_run_id: runId, text: 'Weigh the red one twice' },
      ]);
      await vi.waitFor(() =>
        expect(JSON.stringify(itemsOf('server', runId))).toContain(
          'Weigh the red one twice',
        ),
      );
      await same(runId);

      const refused = await call(runId, 'message_thread', {
        thread: randomUUID(),
        message: 'Anyone?',
      });
      expect(refused).toMatchObject({ isError: true });
      expect(refused.text).toContain('NOT_FOUND');
    });

    it(
      'calls a saved agent of this Mac by name',
      withHeartbeatLimit(HELD_CALL_LIMIT_MS, async () => {
        await agentNamed('Katherine', { projectId: null });
        const { status, body } = await ask(mac, 'POST', '/v1/chats', {
          runId: randomUUID(),
          agentKind: 'claude',
          cwd: join(root, 'shelf'),
          approval: 'auto',
          location: LOCATION,
        });
        expect(status, JSON.stringify(body)).toBe(201);
        const runId = String(body.id);
        expect((await call(runId, 'list_agents')).text).toContain('Katherine');

        await say(
          runId,
          `TOOL call_agent ${JSON.stringify({ agent: 'Katherine', title: 'Count', message: 'Count the red parcels' })}`,
        );
        await vi.waitFor(() =>
          expect(JSON.stringify(itemsOf('server', runId))).toContain(
            'You said: Count the red parcels',
          ),
        );
        await settled(runId);
        await same(runId);
      }),
      Infinity,
    );

    /** The window of this Mac as its browser answers, and what it was asked. */
    const withWindow = async (
      use: (
        asked: { runId: string; op: unknown; allowedHosts: unknown }[],
        pages: Promise<string>[],
      ) => Promise<void>,
    ): Promise<void> => {
      const window = io(`http://${mac.info.host}:${mac.info.port}`, {
        path: '/ws',
        transports: ['websocket'],
        auth: { token: mac.info.token },
      });
      const asked: { runId: string; op: unknown; allowedHosts: unknown }[] = [];
      const pages: Promise<string>[] = [];
      window.on('browser_request', async ({ id, runId, op, allowedHosts }) => {
        asked.push({ runId, op, allowedHosts });
        const told = { id, ok: true, text: 'The shelf page', tab: 't1' };
        if (op.kind !== 'artifactPreview') {
          window.emit('browser_reply', told);
          return;
        }
        pages.push(
          fetch(
            `http://${mac.info.host}:${mac.info.port}${op.pages.light[0]}`,
          ).then((page) => page.text()),
        );
        await pages[0];
        window.emit('browser_reply', {
          ...told,
          shots: ['light', 'dark'].map((theme) => ({
            theme,
            png: PREVIEW_PNG,
            height: 10,
            clipped: false,
            findings: [],
            more: 0,
            unscored: { count: 0, examples: [] },
          })),
        });
      });
      await new Promise<void>((resolve) => {
        window.on('connect', () => {
          window.emit('browser_host');
          resolve();
        });
      });
      try {
        await use(asked, pages);
      } finally {
        window.close();
      }
    };

    it('works in the browser of this Mac', () =>
      withWindow(async (asked) => {
        const { status, body } = await ask(mac, 'POST', '/v1/chats', {
          runId: randomUUID(),
          agentKind: 'claude',
          cwd: join(root, 'shelf'),
          approval: 'auto',
          location: LOCATION,
        });
        expect(status, JSON.stringify(body)).toBe(201);
        const runId = String(body.id);
        await say(runId, 'TOOL browser_open {"url":"http://localhost:4100/"}');
        await settled(runId);
        expect(asked).toEqual([
          {
            runId,
            op: { kind: 'open', url: 'http://localhost:4100/' },
            allowedHosts: null,
          },
        ]);
        expect(JSON.stringify(itemsOf('server', runId))).toContain(
          'The shelf page',
        );
      }));

    it('opens a new site there only once the user allowed it on this Mac', () =>
      withWindow(async (asked) => {
        const runId = await start();
        const cards = (name: 'mac' | 'server') =>
          rowsOf<{ kind: string; payload: string }>(name, 'items', runId)
            .filter(({ kind }) => kind === 'approval_request')
            .map(({ payload }) => String(JSON.parse(payload).id));
        const allow = (daemon: BootedDaemon, card: string) =>
          ask(
            daemon,
            'POST',
            `/v1/chats/${runId}/questions/${encodeURIComponent(card)}/verdict`,
            { allow: true },
          );
        const open = 'TOOL browser_open {"url":"https://shop.test/"}';

        await say(runId, open);
        await vi.waitFor(() => expect(cards('server')).toHaveLength(1));
        const said = await allow(server, cards('server')[0]!);
        expect(said.status, JSON.stringify(said.body)).toBeLessThan(300);
        await vi.waitFor(() =>
          expect(JSON.stringify(itemsOf('server', runId))).toContain(
            'has not allowed shop.test on the Mac',
          ),
        );
        expect(asked).toEqual([]);
        await settled(runId);

        await say(runId, open);
        await vi.waitFor(() => expect(cards('server')).toHaveLength(2));
        expect((await allow(mac, cards('server')[1]!)).status).toBeLessThan(
          300,
        );
        await vi.waitFor(() =>
          expect(asked).toEqual([
            {
              runId,
              op: { kind: 'open', url: 'https://shop.test/' },
              allowedHosts: ['shop.test'],
            },
          ]),
        );
        await settled(runId);
      }));

    it('has this Mac draw the preview of a page its chat there made', () =>
      withWindow(async (asked, pages) => {
        const runId = await start('Hello');
        await settled(runId);

        const drawn = await call(runId, 'show_artifact', {
          title: 'Shelf count',
          html: '<g-page><p>Seven red parcels</p></g-page>',
          preview: true,
        });

        expect(drawn.text).toContain(
          'Preview of "Shelf count" — NOT published',
        );
        expect(asked.map(({ op, runId: of }) => [of, op])).toMatchObject([
          [runId, { kind: 'artifactPreview' }],
        ]);
        expect(await pages[0]).toContain('Seven red parcels');
      }));
  });

  it('goes on in the thread a card’s lost start made there, and makes no second one', async () => {
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('lost'),
      title: 'Tidy up once',
      description: 'Sweep the floor',
      agentId: await agentNamed('Mary', { location: LOCATION }),
      status: 'todo',
    });
    const run = () =>
      ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
        from: 'todo',
      });
    const before = await ask(server, 'GET', '/v1/teams/runs');
    gateway.loseStart();
    expect((await run()).body.code).toBe('MACHINE_ANSWER_LOST');

    const started = await run();
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    await settled(started.body.runId);
    const after = await ask(server, 'GET', '/v1/teams/runs');
    expect(after.body).toHaveLength(before.body.length + 1);
  });

  it('starts no card here while the start its server never answered works there', async () => {
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('lost-too'),
      title: `WORK ${join(root, 'never-made')}`,
      agentId: await agentNamed('Joan', { location: LOCATION }),
      status: 'todo',
    });
    const run = (place = {}) =>
      ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
        from: 'todo',
        ...place,
      });
    gateway.loseStart();
    expect((await run()).body.code).toBe('MACHINE_ANSWER_LOST');
    await ask(mac, 'PATCH', `/v1/tasks/${card.body.id}`, {
      agentId: await agentNamed('Joan here'),
    });

    const refused = await vi.waitFor(async () => {
      const answer = await run({ checkout: true });
      expect(answer.body.code).toBe('MACHINE_START_FOUND');
      return answer;
    });
    expect(refused.status).toBe(409);
    const { body } = await ask(mac, 'GET', '/v1/teams/runs');
    const there = (body as { id: string; taskId: string }[]).find(
      ({ taskId }) => taskId === card.body.id,
    )!;
    await ask(mac, 'POST', `/v1/teams/runs/${there.id}/cancel`);
    await settled(there.id);
  });

  it('keeps what this Mac says of the chat, and shelves it on both', async () => {
    const runId = await start('Shelve me');
    await settled(runId);
    await ask(mac, 'PUT', `/v1/chats/${runId}/color`, { color: 'red' });
    await ask(mac, 'PATCH', `/v1/chats/${runId}/notes`, {
      notes: 'mine',
      base: '',
    });
    const renamed = await ask(mac, 'PATCH', `/v1/chats/${runId}`, {
      title: 'Shelf work',
    });
    expect(renamed.body).toMatchObject({ title: 'Shelf work', color: 'red' });
    expect(await row(server, runId)).toMatchObject({
      title: 'Shelf work',
      color: null,
    });

    const archived = await ask(mac, 'POST', `/v1/chats/${runId}/archive`);
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    expect(archived.body).toMatchObject({ color: 'red', notes: 'mine' });
    expect(archived.body.archivedAt).not.toBeNull();
    expect(rowsOf<any>('server', 'runs', runId)[0].archived_at).not.toBeNull();
    await ask(mac, 'POST', `/v1/chats/${runId}/unarchive`);
    expect(door.asked.at(-1)).toMatchObject({
      path: '/place',
      body: { runId, again: { head: 'a'.repeat(40), more: 1 } },
    });
    expect(rowsOf<any>('server', 'runs', runId)[0].archived_at).toBeNull();
    expect((await row(mac, runId)).archivedAt).toBeNull();
  });

  it('refuses to shelve or delete while the server is silent, but for the copy alone', async () => {
    const runId = await start();
    gateway.cut();
    await push('no-answer');
    const refused = await ask(mac, 'DELETE', `/v1/chats/${runId}`);
    expect(refused.body.code).toBe('MACHINE_UNREACHABLE');
    const shelve = () => ask(mac, 'POST', `/v1/chats/${runId}/archive`);
    expect((await shelve()).body.code).toBe('MACHINE_UNREACHABLE');
    await setLinks([]);
    expect((await shelve()).body.archivedAt).not.toBeNull();
    await push('no-answer');
    const here = await ask(mac, 'DELETE', `/v1/chats/${runId}?copy=only`);
    expect(here.body).toEqual({ deleted: true });
    expect(rowsOf('mac', 'runs', runId)).toEqual([]);
    expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
    gateway.mend();
    await push();
  });

  it('keeps a copy deleted here deleted, though an answer about it was still on its way', async () => {
    const runId = await start('Forget me here');
    await settled(runId);
    await same(runId);
    const copy = gateway.holdCopy();
    await ask(server, 'PATCH', `/v1/chats/${runId}`, { title: 'Renamed' });
    await copy.asked;

    const gone = await ask(mac, 'DELETE', `/v1/chats/${runId}?copy=only`);
    expect(gone.body).toEqual({ deleted: true });
    copy.release();
    const after = await start('Another one');
    await settled(after);
    await same(after);

    expect(rowsOf('mac', 'runs', runId)).toEqual([]);
    expect(rowsOf('mac', 'items', runId)).toEqual([]);
    expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
  });

  it.each([
    [
      'another format',
      { status: 200, body: { format: 99, agents: ['claude'] } },
    ],
    ['no such address', { status: 404, body: { code: 'NOT_FOUND' } }],
  ])(
    'only reads a chat of a server whose Geniro shares chats in another way (%s), and goes on once it was updated',
    async (_what, facts) => {
      const runId = await start('Before the update');
      await settled(runId);
      await same(runId);
      const stateOf = async (): Promise<string> =>
        String((await ask(mac, 'GET', '/v1/machines')).body.machines[0].state);

      gateway.facts = facts;
      await push('no-answer');
      await push();
      await vi.waitFor(async () =>
        expect(await stateOf()).toBe('needs-update'),
      );
      expect((await say(runId, 'Go on')).body.code).toBe(
        'MACHINE_NEEDS_UPDATE',
      );
      const read = await ask(mac, 'GET', `/v1/chats/${runId}/items`);
      expect(read.body.items).toHaveLength(itemsOf('server', runId).length);

      gateway.facts = null;
      await push('no-answer');
      await push();
      await vi.waitFor(async () => expect(await stateOf()).toBe('ready'));
      expect((await say(runId, 'Go on')).status).toBe(201);
      await settled(runId);
    },
  );

  it.each([
    ['while the server answers', false],
    ['while the server is silent', true],
  ])(
    'reads a chat deleted on the server as stopped, %s',
    async (_when, isSilent) => {
      const runId = await start(`WORK ${join(root, 'never-deleted')}`);
      await same(runId);
      const window = await endingsOf(runId);
      try {
        if (isSilent) {
          gateway.cut();
          await push('no-answer');
        }
        const deleted = await ask(server, 'DELETE', `/v1/chats/${runId}`);
        expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
        if (isSilent) {
          gateway.mend();
          await push();
        }

        await vi.waitFor(async () =>
          expect(await row(mac, runId)).toMatchObject({
            status: 'cancelled',
            machine: { gone: true },
          }),
        );
        await vi.waitFor(() =>
          expect(window.statuses()).toContain('cancelled'),
        );
        expect(
          window.statuses().filter((status) => status === 'cancelled'),
        ).toEqual(['cancelled']);
      } finally {
        window.close();
      }
    },
  );

  it('takes Run now again once the chat of its last fire was deleted on the server', async () => {
    const schedule = await ask(mac, 'POST', '/v1/schedules', {
      projectId: await projectAt('deleted'),
      name: 'Hourly',
      prompt: `WORK ${join(root, 'never-fired')}`,
      target: { agentId: await agentNamed('Kurt', { location: LOCATION }) },
      repeat: {
        kind: 'manual',
        time: null,
        date: null,
        weekday: null,
        everyHours: null,
      },
    });
    expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
    const path = `/v1/schedules/${schedule.body.id}`;
    await ask(mac, 'POST', `${path}/run-now`);
    const [due] = (await ask(mac, 'POST', '/v1/schedules/due')).body.fires;
    const fired = await ask(
      mac,
      'POST',
      `/v1/schedules/fires/${due.fireId}/runs`,
      { branch: null, folder: due.folder, elsewhere: due.elsewhere },
    );
    expect(fired.status, JSON.stringify(fired.body)).toBe(201);
    await same(fired.body.runId);

    const deleted = await ask(
      server,
      'DELETE',
      `/v1/teams/runs/${fired.body.runId}`,
    );
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    await vi.waitFor(async () =>
      expect((await row(mac, fired.body.runId)).status).toBe('cancelled'),
    );

    const again = await ask(mac, 'POST', `${path}/run-now`);
    expect(again.status, JSON.stringify(again.body)).toBeLessThan(300);
  });

  it('deletes a chat on both once it was archived longer than this Mac keeps one, and on neither while the server is silent', async () => {
    const runId = await start('Keep me for a day');
    await settled(runId);
    await ask(mac, 'POST', `/v1/chats/${runId}/archive`);
    for (const name of ['mac', 'server'] as const) {
      const database = writableDb(name);
      try {
        database
          .prepare('update runs set archived_at = ? where id = ?')
          .run(Date.now() - 3 * 86_400_000, runId);
      } finally {
        database.close();
      }
    }
    const sweep = async (): Promise<unknown> =>
      (await ask(mac, 'POST', '/v1/chats/sweep-archived', { olderThanDays: 2 }))
        .body;
    gateway.cut();
    await push('no-answer');
    expect(await sweep()).toEqual({ deleted: 0 });
    expect(rowsOf('mac', 'runs', runId)).toHaveLength(1);
    gateway.mend();
    await push();
    expect(await sweep()).toEqual({ deleted: 1 });
    expect(rowsOf('server', 'runs', runId)).toEqual([]);
    expect(rowsOf('mac', 'runs', runId)).toEqual([]);
  });

  it('is reflected on here alone, as its archive chose, and shows what came of it', async () => {
    const configured = await ask(mac, 'PUT', '/v1/lessons/config', {
      mode: 'auto',
      reflector: null,
      checker: null,
    });
    expect(configured.status, JSON.stringify(configured.body)).toBe(200);
    const runId = await start('Weigh it');
    await settled(runId);
    await say(
      runId,
      `TOOL flag_issue ${JSON.stringify({ cost: 'disagreement', category: 'other', summary: 'The user says the weight is wrong' })}`,
    );
    await vi.waitFor(() =>
      expect(rowsOf('mac', 'agent_flags', runId)).toMatchObject([
        { cost: 'disagreement' },
      ]),
    );
    await settled(runId);
    await ask(mac, 'POST', `/v1/chats/${runId}/archive?lessons=skip`);
    const segments = async (of: BootedDaemon) =>
      (
        await ask(
          of,
          'GET',
          `/v1/lessons/segments?runId=${runId}&status=${encodeURIComponent('skipped,queued,reflecting')}`,
        )
      ).body.segments as { status: string }[];
    await vi.waitFor(async () =>
      expect(await segments(mac)).toMatchObject([{ status: 'skipped' }]),
    );
    await ask(mac, 'PUT', '/v1/lessons/config', {
      mode: 'off',
      reflector: null,
      checker: null,
    });
    expect(await segments(server)).toEqual([]);
    const reflected = () =>
      rowsOf<{ reflected_through_seq: number | null }>('mac', 'runs', runId)[0]
        ?.reflected_through_seq;
    const through = reflected();
    expect(through).toBeGreaterThan(0);

    const written = await ask(
      server,
      'POST',
      `/v1/machine-exchange/chats/${runId}/ask`,
      {
        id: randomUUID(),
        ask: {
          kind: 'lessonRow',
          row: { kind: 'lesson_outcome', payload: { title: 'Weigh twice' } },
        },
      },
    );
    expect(written.body).toEqual({ said: { written: true } });
    await vi.waitFor(() =>
      expect(JSON.stringify(itemsOf('mac', runId))).toContain('Weigh twice'),
    );
    expect(reflected()).toBe(through);
  });

  it('deletes a chat on both', async () => {
    const runId = await start('Delete me');
    await settled(runId);
    expect((await ask(mac, 'DELETE', `/v1/chats/${runId}`)).status).toBe(200);
    expect(rowsOf('server', 'runs', runId)).toEqual([]);
    expect(rowsOf('mac', 'items', runId)).toEqual([]);
  });

  it('works there with the memory, the knowledge and the MCP servers of this Mac, and what the agent saves is here', async () => {
    const projectId = await projectAt('shared');
    const elsewhere = await projectAt('other');
    const note = async (title: string, project: string | null) => {
      const { status, body } = await ask(mac, 'POST', '/v1/memories', {
        type: 'project',
        scope: project === null ? 'global' : 'project',
        projectId: project,
        title,
        body: `${title}, always.`,
      });
      expect(status, JSON.stringify(body)).toBe(201);
    };
    await note('Tag releases after CI', null);
    await note('Prices are in cents', projectId);
    await note('The board is drawn by hand', elsewhere);
    const added = await ask(mac, 'POST', '/v1/mcp-registry/servers', {
      name: 'prices',
      projectId,
      kind: 'command',
      command: 'node',
      args: ['prices.cjs'],
      auth: 'none',
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);

    const runId = randomUUID();
    const started = await ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'shared'),
      approvalMode: 'ask',
      location: LOCATION,
      projectId,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const [there] = rowsOf<{ memory_index: string }>('server', 'runs', runId);
    expect(there!.memory_index).toContain('Tag releases after CI');
    expect(there!.memory_index).toContain('Prices are in cents');
    expect(there!.memory_index).not.toContain('drawn by hand');

    const said = async (message: string): Promise<string> => {
      const before = itemsOf('server', runId).length;
      expect((await say(runId, message)).status).toBe(201);
      return vi.waitFor(() => {
        const rows = itemsOf('server', runId).slice(before);
        const answer = rows.find(({ payload }) =>
          payload.includes('Tool said: '),
        );
        expect(answer).toBeDefined();
        return answer!.payload;
      });
    };
    expect(await said('TOOL read_mcp_servers {}')).toContain('prices');
    expect(
      await said(
        `TOOL memory_save ${JSON.stringify({ type: 'project', scope: 'project', title: 'Refunds round down', body: 'To the cent.' })}`,
      ),
    ).not.toContain('REFUSED');

    await vi.waitFor(async () => {
      const { body } = await ask(
        mac,
        'GET',
        `/v1/memories?scope=project&projectId=${projectId}`,
      );
      const entries = JSON.stringify(body);
      expect(entries).toContain('Refunds round down');
    });
    const profile = join(homeOf(join(root, 'server')), '.claude');
    expect(readFileSync(join(profile, 'CLAUDE.md'), 'utf8')).toBe(
      'Answer in one line.',
    );
    const settings = readFileSync(join(profile, 'settings.json'), 'utf8');
    expect(settings).toContain('Bash(git status)');
    expect(settings).not.toContain('stays-here');
    const own = await ask(server, 'GET', '/v1/memories');
    expect(JSON.stringify(own.body)).not.toContain('Prices are in cents');
  });

  it('makes no chat when its code cannot get there, and says why', async () => {
    const before = (await ask(server, 'GET', '/v1/chats')).body.length;
    door.refusal = 'Dev server: 612 MB here are not committed';

    const refused = await ask(mac, 'POST', '/v1/chats', {
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
      location: LOCATION,
    });

    expect(refused).toMatchObject({
      status: 409,
      body: { message: 'Dev server: 612 MB here are not committed' },
    });
    expect((await ask(server, 'GET', '/v1/chats')).body).toHaveLength(before);
  });

  it('leaves no copy of the code there when the server could not be told what is switched off here', async () => {
    const runId = randomUUID();
    gateway.failing = '/account-rules';
    const refused = await ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'shelf'),
      location: LOCATION,
    });
    gateway.failing = null;

    expect(refused).toMatchObject({
      status: 409,
      body: { code: 'MACHINE_RULES_NOT_THERE' },
    });
    expect(door.asked.at(-1)).toMatchObject({ path: '/place' });
    expect(gateway.calls).toContainEqual({
      channel: 'geniro:releaseMachineChat',
      args: [runId],
    });
  });

  it('tells the agent there which files stayed on this Mac, and which it may never commit', async () => {
    door.left = ['.env', 'apps/ui/.env.local'];
    door.settings = ['apps/daemon/.env'];
    const runId = await start('Look around');
    door.left = [];
    door.settings = [];

    const [there] = rowsOf<any>('server', 'runs', runId);
    expect(there.project_instructions).toContain('.env, apps/ui/.env.local');
    expect(there.project_instructions).toMatch(
      /this chat alone: apps\/daemon\/\.env\. Never commit them/,
    );
  });

  it('says in the chat, and to its agent, what of this Mac had not come when it began', async () => {
    gateway.failing = '/mcp-servers';
    const runId = await start();
    gateway.failing = null;

    expect(itemsOf('mac', runId).map(({ payload }) => payload)).toContainEqual(
      expect.stringMatching(/Not all of this had come.*MCP servers and keys\./),
    );
    const [there] = rowsOf<any>('server', 'runs', runId);
    expect(there.project_instructions).toContain('MCP servers and keys');

    const whole = await start();
    expect(JSON.stringify(itemsOf('mac', whole))).not.toContain('had come');
  });

  it(
    'offers to continue the team run its server crashed in, and continues it there',
    withHeartbeatLimit(REBOOT_LIMIT_MS, async () => {
      const team = await ask(mac, 'POST', '/v1/teams/of-agents', {
        definition: {
          name: 'Crashed',
          members: [{ id: 'lead', uses: await agentNamed('Kurt') }],
          lead: 'lead',
          instructionBlocks: [],
        },
      });
      expect(team.status, JSON.stringify(team.body)).toBe(201);
      const runId = randomUUID();
      const started = await ask(
        mac,
        'POST',
        `/v1/teams/${team.body.slug}/runs`,
        {
          runId,
          cwd: join(root, 'shelf'),
          prompt: `WORK ${join(root, 'never-crashed')}`,
          location: LOCATION,
        },
      );
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      await same(runId);
      const gone = new Promise((resolve) => {
        server.child.once('exit', resolve);
      });
      server.child.kill('SIGKILL');
      await gone;
      server = await boot('server');

      const held = async () =>
        (await ask(mac, 'GET', '/v1/interrupted-runs')).body.runs as {
          runId: string;
        }[];
      await vi.waitFor(async () =>
        expect((await held()).map((run) => run.runId)).toContain(runId),
      );
      const answered = await ask(mac, 'POST', '/v1/interrupted-runs/answer', {
        continueRunIds: [runId],
        declineRunIds: [],
      });
      expect(answered.body, JSON.stringify(answered.body)).toEqual({
        continued: [runId],
        declined: [],
      });
      expect((await held()).map((run) => run.runId)).not.toContain(runId);
      expect((await settled(runId)).status).toBe('completed');
    }),
    Infinity,
  );

  it('ends a finished card’s work on the server, lets its folder go, and cuts it anew before the chat works again', async () => {
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('finished'),
      title: 'Wax the boards',
      description: 'All of them',
      agentId: await agentNamed('Nina', { location: LOCATION }),
      status: 'todo',
    });
    const started = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
      from: 'todo',
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const { runId } = started.body as { runId: string };
    await settled(runId);
    await same(runId);
    const released = () =>
      gateway.calls.filter(
        ({ channel, args }) =>
          channel === 'geniro:releaseMachineChat' && args[0] === runId,
      );
    const over = async () =>
      (
        await ask(server, 'POST', '/v1/machine-exchange/chats/finished', {
          runIds: [runId],
        })
      ).body.archived as string[];
    expect(await over()).toEqual([]);

    const moved = await ask(mac, 'PATCH', `/v1/tasks/${card.body.id}/status`, {
      from: 'in_progress',
      to: 'done',
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    // The end of its turn may be told after the move, and finishes the card again.
    await vi.waitFor(async () => {
      expect(released()).not.toEqual([]);
      expect(await over()).toEqual([runId]);
      const [copy] = rowsOf<{ remote_state: string }>('mac', 'runs', runId);
      expect(JSON.parse(copy!.remote_state)).toMatchObject({ ended: 'folder' });
    });

    const placed = door.asked.length;
    const sent = await ask(mac, 'POST', `/v1/teams/runs/${runId}/messages`, {
      text: `WORK ${join(root, 'never-dry')}`,
      clientMessageId: randomUUID(),
    });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(door.asked.slice(placed)).toMatchObject([
      { path: '/place', body: { runId, again: { work: 'b'.repeat(40) } } },
    ]);
    await vi.waitFor(async () => expect(await over()).toEqual([]));
    await ask(server, 'POST', `/v1/teams/runs/${runId}/cancel`);
  });

  it('stops the chat of a server the user removed and puts its card back, and not one of a silent server', async () => {
    const card = await ask(mac, 'POST', '/v1/tasks', {
      projectId: await projectAt('removed'),
      title: 'Paint the fence',
      description: 'White',
      agentId: await agentNamed('Ivy', { location: LOCATION }),
      status: 'todo',
    });
    const started = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
      from: 'todo',
      prompt: `WORK ${join(root, 'never-removed')}`,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const { runId } = started.body as { runId: string };
    await same(runId);
    const status = async (): Promise<unknown> =>
      (await ask(mac, 'GET', `/v1/tasks/${card.body.id}`)).body.status;

    await push('no-answer');
    expect((await row(mac, runId)).status).toBe('running');
    expect(await status()).toBe('in_progress');

    await setLinks([]);
    await vi.waitFor(async () => {
      expect((await row(mac, runId)).status).toBe('cancelled');
      expect(await status()).toBe('todo');
    });
    expect(itemsOf('mac', runId).length).toBeGreaterThan(0);

    await push();
    await ask(server, 'POST', `/v1/chats/${runId}/cancel`);
  });

  it('gives a card and a schedule a copy of their own, and a card that works in the checkout the folder as it stands', async () => {
    const projectId = await projectAt('copies');
    execFileSync('git', ['init', '-q', join(root, 'copies')]);
    execFileSync('git', [
      ...['-C', join(root, 'copies'), '-c', 'user.name=S'],
      ...['-c', 'user.email=s@example.invalid', 'commit', '-q'],
      ...['--no-verify', '--allow-empty', '-m', 'first'],
    ]);
    const agentId = await agentNamed('Edsger', { location: LOCATION });
    const freshCopyOf = async (createWorktree: boolean): Promise<unknown> => {
      const card = await ask(mac, 'POST', '/v1/tasks', {
        projectId,
        title: 'Tidy up',
        description: 'Sweep the floor',
        agentId,
        status: 'todo',
        createWorktree,
      });
      expect(card.status, JSON.stringify(card.body)).toBe(201);
      const run = await ask(mac, 'POST', `/v1/tasks/${card.body.id}/runs`, {
        from: 'todo',
      });
      expect(run.status, JSON.stringify(run.body)).toBe(201);
      return door.asked.findLast(({ path }) => path === '/place')?.body
        .freshCopy;
    };

    expect(await freshCopyOf(true)).toBe(true);
    expect(await freshCopyOf(false)).toBe(false);
  });

  const taskOn = async (
    projectId: string,
    title: string,
    named: Record<string, unknown>,
  ): Promise<string> => {
    const { status, body } = await ask(mac, 'POST', '/v1/tasks', {
      projectId,
      title,
      description: 'Sweep the floor',
      status: 'todo',
      ...named,
    });
    expect(status, JSON.stringify(body)).toBe(201);
    return String(body.id);
  };
  const pressRun = (id: string, body: Record<string, unknown> = {}) =>
    ask(mac, 'POST', `/v1/tasks/${id}/runs`, { from: 'todo', ...body });

  it('runs a card of a bare agent app on the server its project names, and one that says This Mac here', async () => {
    const projectId = await projectAt('placed');
    const moved = await ask(mac, 'PATCH', `/v1/projects/${projectId}`, {
      location: LOCATION,
    });
    expect(moved.body).toMatchObject({ location: LOCATION });
    const there = await taskOn(projectId, 'Tidy up', { agentKind: 'claude' });
    const queue = await ask(mac, 'GET', `/v1/projects/${projectId}/queue`);
    expect(queue.body.queued).toMatchObject([{ id: there, elsewhere: true }]);

    const started = await pressRun(there);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const runId = started.body.runId as string;
    await settled(runId);
    await same(runId);
    expect(JSON.stringify(itemsOf('server', runId))).toContain('Tidy up');
    expect(await row(mac, runId)).toMatchObject({ location: LOCATION });
    const again = await pressRun(there, {
      from: 'in_progress',
      prompt: 'Once more',
    });
    expect(again.body.runId).toBe(runId);
    await vi.waitFor(() =>
      expect(JSON.stringify(itemsOf('server', runId))).toContain('Once more'),
    );
    await settled(runId);

    const here = await taskOn(projectId, 'Stay home', {
      agentKind: 'claude',
      location: 'mac',
    });
    const local = await pressRun(here, {
      checkout: true,
      checkoutConfirmed: true,
    });
    expect(local.status, JSON.stringify(local.body)).toBe(201);
    expect(await row(mac, local.body.runId)).toMatchObject({ location: null });
    expect(rowsOf('server', 'runs', local.body.runId)).toEqual([]);
    await settled(local.body.runId);

    await setLinks([]);
    const gone = await taskOn(projectId, 'Nowhere to go', {
      agentKind: 'claude',
    });
    expect(await pressRun(gone)).toMatchObject({
      status: 409,
      body: { code: 'MACHINE_REMOVED' },
    });
    expect((await ask(mac, 'GET', `/v1/tasks/${gone}`)).body).toMatchObject({
      status: 'todo',
      runId: null,
    });
    await push();
    await vi.waitFor(async () =>
      expect(
        (await ask(mac, 'GET', '/v1/machines')).body.machines[0].state,
      ).toBe('ready'),
    );
  });

  it('runs a card of a team on the server the card names', async () => {
    const projectId = await projectAt('placed-team');
    const team = await ask(mac, 'POST', '/v1/teams/of-agents', {
      definition: {
        name: 'Crew',
        members: [
          { id: 'lead', uses: await agentNamed('Ivy') },
          { id: 'second', uses: await agentNamed('Juno') },
        ],
        lead: 'lead',
        instructionBlocks: [],
      },
    });
    expect(team.status, JSON.stringify(team.body)).toBe(201);
    const card = await taskOn(projectId, 'Crew work', {
      teamSlug: team.body.slug,
      location: LOCATION,
    });

    const started = await pressRun(card);

    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const runId = started.body.runId as string;
    await settled(runId);
    await same(runId);
    expect(await row(mac, runId)).toMatchObject({
      location: LOCATION,
      taskId: card,
    });
    expect(rowsOf('server', 'runs', runId)).toHaveLength(1);
    expect((await ask(mac, 'GET', `/v1/tasks/${card}`)).body).toMatchObject({
      branch: 'geniro/chat-there',
    });
  });

  it('runs a schedule of a bare agent app on the server it names', async () => {
    const schedule = await ask(mac, 'POST', '/v1/schedules', {
      projectId: await projectAt('placed-nightly'),
      name: 'Far nightly',
      prompt: 'Count the lamps',
      target: { agentKind: 'claude', location: LOCATION },
      repeat: {
        kind: 'manual',
        time: null,
        date: null,
        weekday: null,
        everyHours: null,
      },
    });
    expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
    await ask(mac, 'POST', `/v1/schedules/${schedule.body.id}/run-now`);
    const { fires } = (await ask(mac, 'POST', '/v1/schedules/due')).body as {
      fires: Record<string, unknown>[];
    };
    const due = fires.find(
      ({ scheduleId }) => scheduleId === schedule.body.id,
    )!;
    expect(due).toMatchObject({ elsewhere: true });

    const fired = await ask(
      mac,
      'POST',
      `/v1/schedules/fires/${due.fireId}/runs`,
      { branch: null, folder: due.folder, elsewhere: due.elsewhere },
    );

    expect(fired.status, JSON.stringify(fired.body)).toBe(201);
    await settled(fired.body.runId);
    await same(fired.body.runId);
    const rows = JSON.stringify(itemsOf('server', fired.body.runId));
    expect(rows).toContain('Scheduled run of');
    expect(rows).toContain('Count the lamps');
    expect(
      (await ask(mac, 'GET', `/v1/schedules/${schedule.body.id}/fires`)).body
        .fires,
    ).toMatchObject([{ branch: 'geniro/chat-there' }]);
  });

  it('starts one chat on the server its manager’s start was asked for, though the answer was lost and the project left the server', async () => {
    const projectId = await projectAt('manager-start');
    await ask(mac, 'PATCH', `/v1/projects/${projectId}`, {
      location: LOCATION,
    });
    const manager = await ask(mac, 'POST', '/v1/command-center/chat', {
      agentKind: 'claude',
      cwd: join(root, 'manager-start'),
    });
    expect(manager.status, JSON.stringify(manager.body)).toBe(201);
    const startId = randomUUID();
    const database = writableDb('mac');
    database
      .prepare(
        `insert into command_center_thread_starts
           (id, created_at, updated_at, manager_run_id, project_id, title, brief, agent_kind, location, watch, from_plugin, requested_at, approved_at)
         select ?, created_at, updated_at, id, ?, 'Count', 'Count the lamps', 'claude', ?, 0, 0, created_at, created_at from runs where id = ?`,
      )
      .run(startId, projectId, LOCATION, manager.body.id);
    database.close();
    await ask(mac, 'PATCH', `/v1/projects/${projectId}`, { location: null });
    const post = () =>
      ask(mac, 'POST', `/v1/command-center/starts/${startId}/runs`, {});

    gateway.loseStart();
    expect((await post()).body.code).toBe('MACHINE_ANSWER_LOST');
    const again = await post();

    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toMatchObject({ state: 'started', runId: startId });
    await settled(startId);
    await same(startId);
    expect(rowsOf('server', 'runs', startId)).toHaveLength(1);
    expect(
      itemsOf('server', startId).filter(({ payload }) =>
        payload.includes('"text":"Count the lamps"'),
      ),
    ).toHaveLength(1);
  });

  it('records the branch out on the server for a card its chat attaches there', async () => {
    const projectId = await projectAt('attach-there');
    const card = await taskOn(projectId, 'Keep the lamps', {
      agentKind: 'claude',
    });
    const runId = randomUUID();
    const started = await ask(mac, 'POST', '/v1/chats', {
      runId,
      agentKind: 'claude',
      cwd: join(root, 'attach-there'),
      approvalMode: 'auto',
      location: LOCATION,
    });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    mkdirSync(join(root, 'there', '.git'), { recursive: true });
    writeFileSync(
      join(root, 'there', '.git', 'HEAD'),
      'ref: refs/heads/geniro/chat-there\n',
    );
    try {
      expect(
        (await say(runId, `TOOL attach_task ${JSON.stringify({ task: card })}`))
          .status,
      ).toBe(201);
      await vi.waitFor(async () =>
        expect((await ask(mac, 'GET', `/v1/tasks/${card}`)).body).toMatchObject(
          { runId, branch: 'geniro/chat-there' },
        ),
      );
      await settled(runId);
    } finally {
      rmSync(join(root, 'there', '.git'), { recursive: true, force: true });
    }
  });

  it('puts a card’s chat on the server back in auto before the autopilot runs it again', async () => {
    const projectId = await projectAt('asked-again');
    const card = await taskOn(projectId, 'Run unwatched', {
      agentKind: 'claude',
      location: LOCATION,
    });
    const started = await pressRun(card);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const runId = started.body.runId as string;
    await settled(runId);
    /** Who of the chat may open a new site in this Mac's browser without a question. */
    const unasked = (): unknown =>
      JSON.parse(
        rowsOf<{ remote_state: string }>('mac', 'runs', runId)[0]!.remote_state,
      ).unattended;
    const asked = await ask(mac, 'PATCH', `/v1/chats/${runId}/settings`, {
      approval: 'ask',
    });
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    expect(await row(server, runId)).toMatchObject({ approval: 'ask' });
    expect(unasked()).toEqual([]);

    const again = await pressRun(card, {
      from: 'in_progress',
      startedBy: 'autopilot',
    });

    expect(again.body.runId, JSON.stringify(again.body)).toBe(runId);
    expect(await row(server, runId)).toMatchObject({ approval: 'auto' });
    expect(unasked()).toEqual([SINGLE_AGENT_NODE]);
    // The copy still ends with the turn before for a moment.
    await same(runId);
    await settled(runId);

    await ask(mac, 'PATCH', `/v1/tasks/${card}`, { approval: 'ask' });
    const { status } = (await ask(mac, 'GET', `/v1/tasks/${card}`)).body;
    const byPerson = await pressRun(card, { from: status });

    expect(byPerson.body.runId, JSON.stringify(byPerson.body)).toBe(runId);
    expect(await row(server, runId)).toMatchObject({ approval: 'ask' });
    expect(unasked()).toEqual([]);
  });

  it('brings the work back into the folder the chat was started in, and takes it out again', async () => {
    const runId = await start('Work');
    await settled(runId);

    const brought = await ask(mac, 'POST', `/v1/machines/chats/${runId}/bring`);

    expect(brought.body).toMatchObject({ ...BROUGHT, undone: false });
    // Main takes these keys and no other (`bringBody` of its code door).
    expect(door.asked.at(-1)).toEqual({
      path: '/bring',
      body: {
        machineId: MACHINE_ID,
        runId,
        folder: join(root, 'shelf'),
        checkout: CHECKOUT,
        place: { head: 'a'.repeat(40), work: 'b'.repeat(40), more: 1 },
      },
    });
    expect((await row(mac, runId)).machine).toMatchObject({
      brought: brought.body,
    });
    await say(runId, 'Go on');
    await settled(runId);
    await same(runId);

    await push('no-answer');
    const undone = await ask(
      mac,
      'POST',
      `/v1/machines/chats/${runId}/bring/undo`,
    );
    expect(undone.body).toMatchObject({ undone: true });
    expect((await row(mac, runId)).machine).toMatchObject({
      brought: { undone: true },
    });
    await push();
  });
});
