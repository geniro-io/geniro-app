import { type ChildProcess, execFileSync } from 'node:child_process';
import {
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
  stopDaemon,
} from './__tests__/boot-daemon';
import type { DaemonInfo } from './utils/handshake';

/**
 * Scheduled tasks over the REAL daemon's HTTP surface, as the Mac's own
 * conductor and a paired phone reach it. Only the wire is read here: routes,
 * bodies, status codes and error codes.
 */

/** The header the LAN gateway stamps on every request it proxies from a paired device. */
const PAIRED_DEVICE_HEADERS = { 'x-geniro-via': 'remote' };

/** A fire's branch: geniro/sched-<schedule slug>-<YYYYMMDD-HHmm>. */
const SCHEDULE_BRANCH = /^geniro\/sched-[a-z0-9-]+-\d{8}-\d{4}$/;

const MAC_TARGET = {
  agentKind: 'claude',
  teamSlug: null,
  model: null,
  effort: null,
  modelParameters: {},
  configDir: null,
};

const DAILY_AT_NINE = {
  kind: 'daily',
  time: '09:00',
  date: null,
  weekday: null,
  everyHours: null,
};

const MANUAL = {
  kind: 'manual',
  time: null,
  date: null,
  weekday: null,
  everyHours: null,
};

/** The routes only Electron main may call, each with a body the guard never gets to read. */
const DESKTOP_ONLY_ROUTES: { path: string; body: unknown }[] = [
  { path: '/v1/schedules/due', body: undefined },
  {
    path: '/v1/schedules/fires/no-such-fire/runs',
    body: { branch: null, folder: '/repo' },
  },
  {
    path: '/v1/schedules/fires/no-such-fire/failed',
    body: { reason: 'sent from a paired device' },
  },
  { path: '/v1/schedules/worktrees/finished', body: { fireIds: [] } },
];

interface Reply {
  status: number;
  body: unknown;
}

interface Repeat {
  kind: string;
  time: string | null;
  date: string | null;
  weekday: number | null;
  everyHours: number | null;
}

interface ScheduleWire {
  id: string;
  name: string;
  enabled: boolean;
  nextFireAt: string | null;
  target: { approval: string | null };
}

interface FireWire {
  id: string;
  scheduleId: string;
  state: string;
  reason: string | null;
  runId: string | null;
  branch: string | null;
}

interface DueFire {
  fireId: string;
  scheduleId: string;
  folder: string;
  branch: string | null;
}

let child: ChildProcess | undefined;
let info: DaemonInfo;
let root: string;
let folder: string;
let projectId: string;

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function call(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  options: { body?: unknown; paired?: boolean } = {},
): Promise<Reply> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${info.token}`,
    ...(options.paired ? PAIRED_DEVICE_HEADERS : {}),
  };
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }
  const res = await fetch(`http://${info.host}:${info.port}${path}`, {
    method,
    headers,
    body: payload,
  });
  return { status: res.status, body: parseBody(await res.text()) };
}

const codeOf = (reply: Reply): unknown =>
  (reply.body as { code?: unknown } | null)?.code;

function scheduleBody(
  name: string,
  repeat: Repeat,
  prompt = 'Summarise the open pull requests',
) {
  return { projectId, name, prompt, target: MAC_TARGET, repeat };
}

async function createManual(
  name: string,
  paired = false,
): Promise<ScheduleWire> {
  const reply = await call('POST', '/v1/schedules', {
    paired,
    body: scheduleBody(name, MANUAL),
  });
  expect(reply.status, `create ${name}`).toBe(201);
  return reply.body as ScheduleWire;
}

async function runNow(scheduleId: string): Promise<FireWire> {
  const reply = await call('POST', `/v1/schedules/${scheduleId}/run-now`);
  expect(reply.status).toBe(201);
  return reply.body as FireWire;
}

async function listedSchedules(): Promise<ScheduleWire[]> {
  const reply = await call('GET', `/v1/schedules?projectId=${projectId}`);
  expect(reply.status).toBe(200);
  return (reply.body as { schedules: ScheduleWire[] }).schedules;
}

async function claimDue(): Promise<{ fires: DueFire[]; anyEnabled: boolean }> {
  const reply = await call('POST', '/v1/schedules/due');
  expect([200, 201]).toContain(reply.status);
  return reply.body as { fires: DueFire[]; anyEnabled: boolean };
}

async function finishedFires(fireIds: string[]): Promise<string[]> {
  const reply = await call('POST', '/v1/schedules/worktrees/finished', {
    body: { fireIds },
  });
  expect([200, 201]).toContain(reply.status);
  return (reply.body as { finished: string[] }).finished;
}

function initProjectRepository(path: string): void {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: path, stdio: 'ignore' });
  git('init', '-q');
  writeFileSync(join(path, 'README.md'), '# Schedules spec project\n');
  git('add', 'README.md');
  git(
    '-c',
    'user.name=Schedules spec',
    '-c',
    'user.email=schedules-spec@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-q',
    '-m',
    'Initial commit',
  );
}

beforeAllDaemon(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-schedules-spec-')));
  const userData = join(root, 'user-data');
  mkdirSync(userData);
  folder = join(root, 'project');
  mkdirSync(folder);
  initProjectRepository(folder);
  ({ child, info } = await bootDaemon(userData));
  const created = await call('POST', '/v1/projects', {
    body: { name: 'Schedules spec', folder },
  });
  expect(created.status).toBe(201);
  projectId = (created.body as { id: string }).id;
});

afterAllDaemon(async () => {
  if (child !== undefined) {
    await stopDaemon(child);
  }
  rmSync(root, { recursive: true, force: true });
});

describe('scheduled tasks over HTTP', () => {
  it('creates an enabled daily schedule that approves in auto, then pauses, renames and deletes it', async () => {
    const created = await call('POST', '/v1/schedules', {
      body: scheduleBody('Morning digest', DAILY_AT_NINE),
    });
    expect(created.status).toBe(201);
    const { id } = created.body as ScheduleWire;

    const listed = (await listedSchedules()).find((s) => s.id === id);
    expect(listed).toMatchObject({
      enabled: true,
      target: { approval: 'auto' },
    });
    expect(Date.parse(listed?.nextFireAt ?? '')).toBeGreaterThan(Date.now());

    const paused = await call('PATCH', `/v1/schedules/${id}`, {
      body: { enabled: false },
    });
    expect(paused.status).toBe(200);
    const off = (await listedSchedules()).find((s) => s.id === id);
    expect(off).toBeDefined();
    expect(off?.enabled === false || off?.nextFireAt === null).toBe(true);

    const renamed = await call('PATCH', `/v1/schedules/${id}`, {
      body: { name: 'Evening digest' },
    });
    expect(renamed.status).toBe(200);
    expect((await listedSchedules()).find((s) => s.id === id)?.name).toBe(
      'Evening digest',
    );

    const deleted = await call('DELETE', `/v1/schedules/${id}`);
    expect(deleted.status).toBe(204);
    expect((await listedSchedules()).map((s) => s.id)).not.toContain(id);
  });

  it('refuses a past once, a once on a day the calendar lacks, an empty prompt and an hourly cadence of 0 or 24 hours; a manual schedule has no next run and is never handed out', async () => {
    const pastOnce = await call('POST', '/v1/schedules', {
      body: scheduleBody('Past once', {
        kind: 'once',
        time: '09:00',
        date: '2020-01-02',
        weekday: null,
        everyHours: null,
      }),
    });
    expect(pastOnce.status).toBe(400);
    expect(codeOf(pastOnce)).toBe('SCHEDULE_INVALID');

    for (const date of ['2027-02-29', '2027-04-31', '2100-02-29']) {
      const reply = await call('POST', '/v1/schedules', {
        body: scheduleBody(`Once on ${date}`, {
          kind: 'once',
          time: '10:00',
          date,
          weekday: null,
          everyHours: null,
        }),
      });
      expect(codeOf(reply), date).toBe('VALIDATION_ERROR');
    }
    expect(
      (await listedSchedules()).filter((s) => s.name.startsWith('Once on ')),
    ).toEqual([]);

    const emptyPrompt = await call('POST', '/v1/schedules', {
      body: scheduleBody('No prompt', DAILY_AT_NINE, ''),
    });
    expect(codeOf(emptyPrompt)).toBe('VALIDATION_ERROR');

    for (const everyHours of [0, 24]) {
      const reply = await call('POST', '/v1/schedules', {
        body: scheduleBody(`Hourly ${everyHours}`, {
          kind: 'hourly',
          time: '09:00',
          date: null,
          weekday: null,
          everyHours,
        }),
      });
      expect(codeOf(reply), `hourly every ${everyHours} hours`).toBe(
        'VALIDATION_ERROR',
      );
    }

    const manual = await call('POST', '/v1/schedules', {
      body: scheduleBody('Manual only', MANUAL),
    });
    expect(manual.status).toBe(201);
    const { id } = manual.body as ScheduleWire;
    expect(manual.body).toMatchObject({ nextFireAt: null });

    const due = await claimDue();
    expect(due.fires.filter((fire) => fire.scheduleId === id)).toEqual([]);
  });

  it('hands a run-now fire out once, in the project folder on its own sched branch', async () => {
    const schedule = await createManual('Manual digest');
    const fire = await runNow(schedule.id);
    expect(fire).toMatchObject({ scheduleId: schedule.id, state: 'claimed' });

    const first = await claimDue();
    const handed = first.fires.filter(
      (item) => item.scheduleId === schedule.id,
    );
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({ fireId: fire.id, folder });
    expect(handed[0]?.branch).toMatch(SCHEDULE_BRANCH);

    const second = await claimDue();
    const again = second.fires.filter(
      (item) => item.scheduleId === schedule.id,
    );
    expect(again.every((item) => item.fireId === fire.id)).toBe(true);
  });

  it('records a fire reported failed with its reason, and refuses to start it afterwards', async () => {
    const schedule = await createManual('Failing digest');
    const fire = await runNow(schedule.id);

    const failed = await call('POST', `/v1/schedules/fires/${fire.id}/failed`, {
      body: { reason: 'The project checkout is dirty' },
    });
    expect(failed.status).toBe(204);

    const history = await call('GET', `/v1/schedules/${schedule.id}/fires`);
    expect(history.status).toBe(200);
    const fires = (history.body as { fires: FireWire[] }).fires;
    expect(fires.find((item) => item.id === fire.id)).toMatchObject({
      state: 'failed',
      reason: 'The project checkout is dirty',
    });

    const started = await call('POST', `/v1/schedules/fires/${fire.id}/runs`, {
      body: { branch: null, folder, elsewhere: false },
    });
    expect(started.status).toBe(409);
    expect(codeOf(started)).toBe('SCHEDULE_FIRE_TAKEN');
  });

  it('answers every desktop-only route 403 DESKTOP_ONLY to a paired device, and the phone routes normally', async () => {
    const schedule = await createManual('Phone digest', true);
    const { id } = schedule;

    const listed = await call('GET', `/v1/schedules?projectId=${projectId}`, {
      paired: true,
    });
    expect(listed.status).toBe(200);

    const renamed = await call('PATCH', `/v1/schedules/${id}`, {
      paired: true,
      body: { name: 'Phone digest, renamed' },
    });
    expect(renamed.status).toBe(200);

    const started = await call('POST', `/v1/schedules/${id}/run-now`, {
      paired: true,
    });
    expect(started.status).toBe(201);

    for (const route of DESKTOP_ONLY_ROUTES) {
      const reply = await call('POST', route.path, {
        paired: true,
        body: route.body,
      });
      expect(reply.status, route.path).toBe(403);
      expect(codeOf(reply), route.path).toBe('DESKTOP_ONLY');
    }
  });

  it('keeps a claimed fire out of the finished list until it is reported failed, and never finishes an unknown fire', async () => {
    const schedule = await createManual('Finish check');
    const fire = await runNow(schedule.id);

    expect(await finishedFires([fire.id, 'no-such-fire'])).toEqual([]);

    const failed = await call('POST', `/v1/schedules/fires/${fire.id}/failed`, {
      body: { reason: 'Nothing to run' },
    });
    expect(failed.status).toBe(204);

    expect(await finishedFires([fire.id, 'no-such-fire'])).toEqual([fire.id]);
  });
});
