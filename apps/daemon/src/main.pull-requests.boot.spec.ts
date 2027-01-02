import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Kysely } from 'kysely';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';

import {
  afterAllDaemon,
  beforeAllDaemon,
  bootDaemon,
  stopDaemon,
  stopDaemons,
} from './__tests__/boot-daemon';
import {
  type FixtureDatabase,
  openDatabase,
} from './__tests__/profile-database';
import {
  type PullRequestAgent,
  writePullRequestAgent,
} from './__tests__/pull-request-agent';
import type { DaemonInfo } from './utils/handshake';
import type {
  ChatHistoryWire,
  PullRequestFollowView,
  PullRequestReading,
  RunWire,
} from './v1/agents/chat.types';
import { member, teamOf } from './v1/teams/__tests__/team-builders';

/**
 * Boots the real daemon with an agent that opens pull requests, and answers for
 * their hosts through the route Electron main reports to: from a red reading to
 * the words the agent is handed, in a chat and in a team, and across a restart.
 */

interface FollowsDatabase {
  pull_request_follows: Record<string, unknown> & { pr_key: string };
}

/** Several turns of a real daemon, and in two of them its restart. */
const SCENARIO_LIMIT_MS = 60_000;

let userData: string;
let work: string;
let agent: PullRequestAgent;
let child: ChildProcess;
let info: DaemonInfo;
let nextNumber = 100;

async function boot(): Promise<void> {
  const booted = await bootDaemon(userData, {
    GENIRO_CLI_PATHS: agent.cliPaths,
  });
  ({ child, info } = booted);
  await call('PUT', '/v1/pull-requests/follows/config', {
    autoFix: true,
    offSince: null,
    followSince: new Date(0).toISOString(),
  });
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`http://${info.host}:${info.port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${info.token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${path} answered ${res.status}: ${text}`);
  }
  return (text === '' ? null : JSON.parse(text)) as T;
}

async function writeFollow(
  url: string,
  data: Record<string, unknown>,
): Promise<void> {
  const orm = await openDatabase(join(userData, 'geniro.db'), false);
  try {
    const db = orm.em
      .fork()
      .getKysely<FixtureDatabase>() as unknown as Kysely<FollowsDatabase>;
    await db
      .updateTable('pull_request_follows')
      .set(data)
      .where('url', '=', url)
      .execute();
  } finally {
    await orm.close(true);
  }
}

const folder = (name: string): string => {
  const path = join(work, name);
  mkdirSync(path, { recursive: true });
  return path;
};

const github = (): string =>
  `https://github.com/acme/web/pull/${(nextNumber += 1)}`;
const gitlab = (): string =>
  `https://gitlab.com/acme/web/-/merge_requests/${(nextNumber += 1)}`;

async function runOf(runId: string): Promise<RunWire> {
  const lists = await Promise.all([
    call<{ runs?: RunWire[] } | RunWire[]>('GET', '/v1/chats'),
    call<{ runs?: RunWire[] } | RunWire[]>('GET', '/v1/teams/runs'),
  ]);
  const run = lists
    .flatMap((list) => (Array.isArray(list) ? list : (list.runs ?? [])))
    .find(({ id }) => id === runId);
  if (run === undefined) {
    throw new Error(`run ${runId} is on neither list`);
  }
  return run;
}

const settled = (runId: string, prompts: number, cwd: string) =>
  expect
    .poll(async () => ({
      status: (await runOf(runId)).status,
      prompts: agent.prompts(cwd).length,
    }))
    .toEqual({ status: 'completed', prompts });

async function followOf(
  runId: string,
  url: string,
): Promise<PullRequestFollowView> {
  const { follows } = await call<{ follows: PullRequestFollowView[] }>(
    'GET',
    `/v1/pull-requests/follows?runId=${runId}`,
  );
  const follow = follows.find((candidate) => candidate.url === url);
  if (follow === undefined) {
    throw new Error(`${url} is not followed`);
  }
  return follow;
}

/** What Geniro told the thread, as its transcript rows keep it. */
async function deliveredRows(
  runId: string,
): Promise<{ text: string; delivery: string }[]> {
  const { items } = await call<ChatHistoryWire>(
    'GET',
    `/v1/chats/${runId}/items`,
  );
  return items.flatMap(({ payload }) => {
    const { pullRequestChecks } = payload as {
      pullRequestChecks?: { text: string; delivery: string }[];
    };
    return pullRequestChecks ?? [];
  });
}

/** Leaves the thread stopped by the user, with a turn cut off. */
async function stopAtWork(runId: string, path: string, cwd: string) {
  const before = agent.prompts(cwd).length;
  await call('POST', `${path}/messages`, {
    text: `WORK ${join(userData, 'never-released')}`,
  });
  await expect.poll(() => agent.prompts(cwd).length).toBe(before + 1);
  await call('POST', `${path}/cancel`);
  await expect.poll(async () => (await runOf(runId)).status).toBe('cancelled');
}

/** A chat in a folder of its own whose agent has just opened `urls`. */
async function chatWith(name: string, urls: readonly string[]) {
  const cwd = folder(name);
  const { id } = await call<RunWire>('POST', '/v1/chats', {
    agentKind: 'claude',
    cwd,
    approval: 'auto',
  });
  await call('POST', `/v1/chats/${id}/messages`, {
    text: urls.map((url) => `OPEN ${url}`).join('\n') || 'Hello',
  });
  await settled(id, 1, name);
  for (const url of urls) {
    await expect
      .poll(async () => (await followOf(id, url).catch(() => null))?.id ?? null)
      .not.toBeNull();
  }
  return id;
}

/** A finished run of the team `pair`, in a folder of its own, whose lead has just opened `url`. */
async function teamWith(name: string, url: string) {
  const { id } = await call<RunWire>('POST', '/v1/teams/pair/runs', {
    prompt: `OPEN ${url}`,
    cwd: folder(name),
  });
  await settled(id, 1, name);
  await expect
    .poll(async () => (await followOf(id, url).catch(() => null))?.id ?? null)
    .not.toBeNull();
  return id;
}

const reading = (
  url: string,
  headSha: string,
  state: 'failed' | 'passed' | 'running' = 'failed',
): PullRequestReading => ({
  host: url.includes('gitlab') ? 'gitlab' : 'github',
  state: 'open',
  draft: false,
  author: 'ada',
  viewer: 'ada',
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  updatedAt: new Date(Date.now() - 3_600_000).toISOString(),
  headSha,
  base: 'main',
  conflict: false,
  checks: {
    finished: state !== 'running',
    complete: true,
    run: null,
    waitsForPress: false,
    cancelled: false,
    list: [
      { id: `unit-${headSha}`, name: 'unit', url: null, required: true, state },
    ],
  },
});

async function report(
  runId: string,
  readings: readonly [url: string, reading: PullRequestReading][],
): Promise<void> {
  await call('POST', '/v1/pull-requests/follows/readings', {
    readings: await Promise.all(
      readings.map(async ([url, answer]) => ({
        followId: (await followOf(runId, url)).id,
        reading: answer,
      })),
    ),
  });
}

/** The host answers the same twice, over a minute apart. */
async function settle(
  runId: string,
  readings: readonly [url: string, reading: PullRequestReading][],
): Promise<void> {
  await report(runId, readings);
  for (const [url] of readings) {
    await writeFollow(url, {
      settled_at: new Date(Date.now() - 120_000).toISOString(),
    });
  }
  await report(runId, readings);
}

const newsIn = (prompts: readonly string[]): string[] =>
  prompts.filter((prompt) => prompt.includes('Geniro checked'));

beforeAllDaemon(async () => {
  userData = mkdtempSync(join(tmpdir(), 'geniro-pull-requests-'));
  work = join(userData, 'work');
  mkdirSync(work);
  mkdirSync(join(userData, 'teams'));
  writeFileSync(
    join(userData, 'teams', 'pair.team.yaml'),
    stringify(teamOf([member('lead'), member('reviewer')], { name: 'Pair' })),
  );
  agent = writePullRequestAgent(userData);
  await boot();
});

afterAllDaemon(async () => {
  await stopDaemons();
  rmSync(userData, { recursive: true, force: true });
});

describe('a followed pull request', () => {
  it(
    'sends a chat its red checks once, in one turn for a GitHub and a GitLab one, with a row holding the words',
    async () => {
      const urls = [github(), gitlab()] as const;
      const runId = await chatWith('two-at-once', urls);
      const red = urls.map((url): [string, PullRequestReading] => [
        url,
        reading(url, 'a1'),
      ]);
      // Electron main reports each host by itself.
      for (const one of red) {
        await settle(runId, [one]);
      }
      await settled(runId, 2, 'two-at-once');
      await report(runId, red);
      await report(runId, red);
      await settled(runId, 2, 'two-at-once');

      const [told = ''] = newsIn(agent.prompts('two-at-once'));
      expect(told).toContain('pull request #');
      expect(told).toContain('merge request !');
      const rows = await deliveredRows(runId);
      expect(rows).toHaveLength(2);
      for (const { text } of rows) {
        expect(told).toContain(text);
      }
      expect(await followOf(runId, urls[0])).toMatchObject({
        phase: 'told',
        tries: 1,
      });
    },
    SCENARIO_LIMIT_MS,
  );

  it(
    'tells a chat of passed checks once for a commit, over a restart too, and again after a push',
    async () => {
      const url = github();
      const runId = await chatWith('green', [url]);
      const green = (sha: string): [string, PullRequestReading][] => [
        [url, reading(url, sha, 'passed')],
      ];
      await settle(runId, [[url, reading(url, 'a1', 'running')]]);
      await settled(runId, 1, 'green');
      await settle(runId, green('a1'));
      await settled(runId, 2, 'green');
      await report(runId, green('a1'));
      const [row, ...more] = await deliveredRows(runId);
      expect(more).toEqual([]);
      expect(row?.text).toContain('None failed: 1 passed.');
      expect(agent.prompts('green').at(-1)).toContain(row?.text);
      expect(await followOf(runId, url)).toMatchObject({
        phase: 'watching',
        problem: null,
        tries: 0,
      });

      await stopDaemon(child);
      await writeFollow(url, {
        phase: 'owed',
        delivery: row?.delivery ?? '',
        green_sha: null,
      });
      await boot();
      await report(runId, green('a1'));
      await report(runId, green('a1'));
      await settled(runId, 2, 'green');

      await settle(runId, green('b2'));
      await settled(runId, 3, 'green');
      expect(newsIn(agent.prompts('green')).at(-1)).toContain('commit b2');
    },
    SCENARIO_LIMIT_MS,
  );

  it('tells of no passed checks once the switch is off or the pull request is merged or closed', async () => {
    const off = github();
    const merged = github();
    const closed = github();
    const runId = await chatWith('green-off', [off, merged, closed]);
    await call('PUT', '/v1/pull-requests/follows/fix', {
      runId,
      url: off,
      on: false,
    });
    await settle(runId, [
      [off, reading(off, 'a1', 'passed')],
      [merged, { ...reading(merged, 'a1', 'passed'), state: 'merged' }],
      [closed, { ...reading(closed, 'a1', 'passed'), state: 'closed' }],
    ]);
    await settled(runId, 1, 'green-off');
    expect(await deliveredRows(runId)).toEqual([]);
  });

  it(
    'starts nothing in a thread the user stopped; their next message carries the news, and a press sends it by itself',
    async () => {
      const url = github();
      const runId = await chatWith('stopped', [url]);
      await stopAtWork(runId, `/v1/chats/${runId}`, 'stopped');
      const before = agent.prompts('stopped').length;
      await settle(runId, [[url, reading(url, 'a1')]]);
      expect(await followOf(runId, url)).toMatchObject({
        phase: 'waiting',
        waitsFor: 'stopped',
      });

      await call('POST', `/v1/chats/${runId}/messages`, { text: 'Go on' });
      await settled(runId, before + 1, 'stopped');
      expect(agent.prompts('stopped').at(-1)).toMatch(
        /^Go on[\s\S]*try 1 of 3/,
      );

      await stopAtWork(runId, `/v1/chats/${runId}`, 'stopped');
      await call('POST', '/v1/pull-requests/follows/send', { runId, url });
      await report(runId, [[url, reading(url, 'a1')]]);
      await settled(runId, before + 3, 'stopped');
      expect(newsIn(agent.prompts('stopped'))).toHaveLength(2);
    },
    SCENARIO_LIMIT_MS,
  );

  it('waits for the turn at work to end, then sends what the host says by then', async () => {
    const url = github();
    const runId = await chatWith('busy', [url]);
    const release = join(userData, 'release-busy');
    await call('POST', `/v1/chats/${runId}/messages`, {
      text: `WORK ${release}`,
    });
    await expect.poll(async () => (await runOf(runId)).status).toBe('running');
    await settle(runId, [[url, reading(url, 'a1')]]);
    expect(await followOf(runId, url)).toMatchObject({
      waitsFor: 'running_turn',
      tries: 0,
    });
    await report(runId, [[url, reading(url, 'b2', 'running')]]);
    writeFileSync(release, '');
    await settled(runId, 2, 'busy');
    await settle(runId, [[url, reading(url, 'b2')]]);
    await settled(runId, 3, 'busy');
    const [told = '', ...more] = newsIn(agent.prompts('busy'));
    expect(told).toContain('commit b2');
    expect(more).toEqual([]);
  });

  it('calls the user after three tries, keeps a dismissed call down, and starts over on their message', async () => {
    const url = github();
    const runId = await chatWith('three-tries', [url]);
    for (const [at, sha] of ['a1', 'b2', 'c3'].entries()) {
      await settle(runId, [[url, reading(url, sha)]]);
      await settled(runId, at + 2, 'three-tries');
    }
    await settle(runId, [[url, reading(url, 'd4')]]);
    await expect
      .poll(async () => (await runOf(runId)).flag?.message ?? '')
      .toContain('after 3 tries');
    expect(newsIn(agent.prompts('three-tries'))).toHaveLength(3);

    await call('POST', `/v1/command-center/done/${runId}/dismiss`, {});
    await expect.poll(async () => (await runOf(runId)).flag).toBeNull();
    await report(runId, [[url, reading(url, 'd4')]]);
    expect((await runOf(runId)).flag).toBeNull();
    expect((await followOf(runId, url)).tries).toBe(3);

    await call('POST', `/v1/chats/${runId}/messages`, { text: 'Look again' });
    await settled(runId, 5, 'three-tries');
    expect(newsIn(agent.prompts('three-tries')).at(-1)).toContain('try 1 of 3');
  });

  it('keeps news from a thread whose switch went off, and gives it back when switched on', async () => {
    const url = github();
    const runId = await chatWith('switches', [url]);
    await call('PUT', `/v1/chats/${runId}/pull-request-fix`, { on: false });
    await settle(runId, [[url, reading(url, 'a1')]]);
    await settled(runId, 1, 'switches');
    const { follows } = await call<{ follows: { followId: string }[] }>(
      'GET',
      '/v1/pull-requests/follows/due',
    );
    const { id } = await followOf(runId, url);
    expect(follows.map(({ followId }) => followId)).not.toContain(id);

    await call('PUT', '/v1/pull-requests/follows/fix', {
      runId,
      url,
      on: true,
    });
    await report(runId, [[url, reading(url, 'a1')]]);
    await settled(runId, 2, 'switches');
  });

  it(
    'hands a pull request of two threads to the next one when the first is archived, with its count',
    async () => {
      const url = github();
      const first = await chatWith('first-thread', [url]);
      const second = await chatWith('second-thread', [url]);
      await settle(first, [[url, reading(url, 'a1')]]);
      await settled(first, 2, 'first-thread');
      expect((await followOf(second, url)).elsewhere).toBe(true);
      expect(newsIn(agent.prompts('second-thread'))).toEqual([]);

      await call('POST', `/v1/chats/${first}/archive`);
      await expect
        .poll(async () => (await followOf(second, url)).elsewhere)
        .toBe(false);
      await report(second, [[url, reading(url, 'a1')]]);
      await settled(second, 2, 'second-thread');
      expect(newsIn(agent.prompts('second-thread')).at(-1)).toContain(
        'try 2 of 3',
      );
    },
    SCENARIO_LIMIT_MS,
  );

  it(
    'sends a restarted daemon’s owed news once, and nothing again when its row was written',
    async () => {
      const urls = [github(), github()] as const;
      const owed = await chatWith('owed', [urls[0]]);
      const written = await chatWith('written', [urls[1]]);
      await settle(written, [[urls[1], reading(urls[1], 'a1')]]);
      await settled(written, 2, 'written');
      const [row] = await deliveredRows(written);
      await settle(owed, [[urls[0], reading(urls[0], 'a1', 'running')]]);
      await stopDaemon(child);
      await writeFollow(urls[0], { phase: 'owed', delivery: 'never-written' });
      await writeFollow(urls[1], {
        phase: 'owed',
        delivery: row?.delivery ?? '',
        told_key: null,
        tries: 0,
      });
      await boot();

      await settle(owed, [[urls[0], reading(urls[0], 'a1')]]);
      await report(written, [[urls[1], reading(urls[1], 'a1')]]);
      await settled(owed, 2, 'owed');
      await settled(written, 2, 'written');
      expect(await followOf(written, urls[1])).toMatchObject({
        phase: 'told',
        tries: 1,
      });
    },
    SCENARIO_LIMIT_MS,
  );

  it(
    'sends news once when the daemon dies between owing it and handing it over',
    async () => {
      // With a second host to hear from, geniro holds what it owes for a moment.
      const url = github();
      const runId = await chatWith('cut-off', [url, gitlab()]);
      await settle(runId, [[url, reading(url, 'a1')]]);
      expect(await followOf(runId, url)).toMatchObject({
        phase: 'owed',
        tries: 0,
      });
      child.kill('SIGKILL');
      await stopDaemon(child);
      expect(newsIn(agent.prompts('cut-off'))).toEqual([]);
      await boot();
      expect((await followOf(runId, url)).phase).toBe('owed');

      await report(runId, [[url, reading(url, 'a1')]]);
      await settled(runId, 2, 'cut-off');
      await report(runId, [[url, reading(url, 'a1')]]);
      await settled(runId, 2, 'cut-off');
      expect(newsIn(agent.prompts('cut-off'))).toHaveLength(1);
      expect(await deliveredRows(runId)).toHaveLength(1);
      expect(await followOf(runId, url)).toMatchObject({
        phase: 'told',
        tries: 1,
      });
    },
    SCENARIO_LIMIT_MS,
  );

  it(
    'wakes a finished team’s lead, a stopped team only on the user’s press, and both after a restart',
    async () => {
      const url = github();
      const id = await teamWith('team', url);
      await stopDaemon(child);
      await boot();
      await settle(id, [[url, reading(url, 'a1')]]);
      await settled(id, 2, 'team');

      await stopAtWork(id, `/v1/teams/runs/${id}`, 'team');
      await settle(id, [[url, reading(url, 'b2')]]);
      expect((await followOf(id, url)).waitsFor).toBe('stopped');
      expect(newsIn(agent.prompts('team'))).toHaveLength(1);
      await call('POST', '/v1/pull-requests/follows/send', { runId: id, url });
      await report(id, [[url, reading(url, 'b2')]]);
      await expect.poll(() => newsIn(agent.prompts('team')).length).toBe(2);
    },
    SCENARIO_LIMIT_MS,
  );

  it(
    'tells a team of passed checks once for a commit, over a restart too, after the turn at work, and a stopped one only with the user’s message',
    async () => {
      const url = github();
      const id = await teamWith('green-crew', url);
      const path = `/v1/teams/runs/${id}`;
      const green = (sha: string): [string, PullRequestReading][] => [
        [url, reading(url, sha, 'passed')],
      ];
      const told = () => newsIn(agent.prompts('green-crew'));

      await settle(id, green('a1'));
      await settled(id, 2, 'green-crew');
      await report(id, green('a1'));
      const [row, ...more] = await deliveredRows(id);
      expect(more).toEqual([]);
      expect(row?.text).toContain('None failed: 1 passed.');
      expect(told()).toEqual([expect.stringContaining(row?.text ?? '')]);

      await stopDaemon(child);
      await writeFollow(url, {
        phase: 'owed',
        delivery: row?.delivery ?? '',
        green_sha: null,
      });
      await boot();
      await report(id, green('a1'));
      await report(id, green('a1'));
      await settled(id, 2, 'green-crew');

      const release = join(userData, 'release-green-crew');
      await call('POST', `${path}/messages`, { text: `WORK ${release}` });
      await expect.poll(async () => (await runOf(id)).status).toBe('running');
      await settle(id, green('b2'));
      expect(told()).toHaveLength(1);
      writeFileSync(release, '');
      await settled(id, 3, 'green-crew');
      await report(id, green('b2'));
      await settled(id, 4, 'green-crew');
      expect(told().at(-1)).toContain('commit b2');

      await stopAtWork(id, path, 'green-crew');
      await settle(id, green('c3'));
      expect((await runOf(id)).status).toBe('cancelled');
      expect(told()).toHaveLength(2);
      await call('POST', `${path}/messages`, { text: 'Go on' });
      await settled(id, 6, 'green-crew');
      expect(told()).toHaveLength(3);
      expect(told().at(-1)).toMatch(/Go on[\s\S]*commit c3/);
    },
    SCENARIO_LIMIT_MS,
  );
});
