import type { ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { connect, type Socket as NetSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { io, type Socket } from 'socket.io-client';
import { describe, expect, it, vi } from 'vitest';

import {
  HEARTBEAT_MS,
  withHeartbeatLimit,
  withinHeartbeats,
} from '../../../vitest.test-limit';
import {
  afterAllDaemon,
  beforeAllDaemon,
  BOOT_TIMEOUT_MS,
  bootDaemon,
  STOP_TIMEOUT_MS,
  stopDaemon,
  stopDaemons,
} from './__tests__/boot-daemon';
import { GENIRO_ORM_RUNTIME } from './db/sqlite.driver';
import { BOOT_STEPS, BOOTING_LINE_PREFIX } from './utils/boot-progress';
import { DAEMON_STOP_CAUSE_NAME, type DaemonInfo } from './utils/handshake';
import { readProcessStartTimes } from './utils/process-identity';
import {
  APP_MIGRATIONS_TABLE,
  MIGRATING_LINE_PREFIX,
} from './v1/migrations/migrations.types';
import { MIGRATIONS } from './v1/migrations/utils/migration-registry';
import { Item } from './v1/runs/entity/item.entity';
import { Run } from './v1/runs/entity/run.entity';

/**
 * Boots the REAL daemon — the whole Nest container, compiled from source as its
 * build compiles it — and drives it from outside.
 *
 * Every other spec here builds the instance it tests by hand, so a break in
 * the framework underneath (a DI change, a lifecycle-order change, a library
 * pair that refuses to render the OpenAPI document) would ship green.
 */

/** How long a socket step may take, counted in this worker's heartbeats. */
const SOCKET_TIMEOUT_MS = 5_000;
const DOCUMENT_BUILD_TIMEOUT_MS = 60_000;

let child: ChildProcess;
let userData: string;
let info: DaemonInfo;
let output = (): string => '';

const base = () => `http://${info.host}:${info.port}`;
const auth = () => ({ authorization: `Bearer ${info.token}` });

/** `fetch`, with the response body read to its end, so no case leaves its connection open. */
async function request(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: res.headers,
  });
}

/** Bounds a socket wait, so a hang names its step. */
async function within<T>(promise: Promise<T>, step: string): Promise<T> {
  let value: T | undefined;
  await withinHeartbeats(
    async () => {
      value = await promise;
    },
    SOCKET_TIMEOUT_MS,
    HEARTBEAT_MS,
    (error) => {
      error.message = `no ${step}: ${error.message}`;
    },
  );
  return value as T;
}

beforeAllDaemon(async () => {
  userData = mkdtempSync(join(tmpdir(), 'geniro-boot-spec-'));
  // What the UI leaves before it stops a daemon; this boot must consume it.
  writeFileSync(join(userData, DAEMON_STOP_CAUSE_NAME), 'quit');
  ({ child, info, output } = await bootDaemon(userData, {}, { apiDocs: true }));
});

afterAllDaemon(async () => {
  await stopDaemons();
  rmSync(userData, { recursive: true, force: true });
});

describe('the daemon boots and serves', () => {
  it("consumes the UI's note of why the previous daemon stopped", () => {
    // Left on disk, it would label the NEXT unannounced stop — a SIGKILL read
    // as this quit, and the autopilot continuing work a crash cut off.
    expect(existsSync(join(userData, DAEMON_STOP_CAUSE_NAME))).toBe(false);
  });

  it('records the start time the kernel holds for its pid', () => {
    // The app compares this with `ps` before it signals the pid.
    expect(info.pidStartedAtMs).toBe(
      readProcessStartTimes([info.pid]).get(info.pid),
    );
  });

  it('reports every boot step, in the order the app counts them', () => {
    // A step printed out of order renews no start deadline in the desktop app.
    const reported = output().matchAll(
      new RegExp(`${BOOTING_LINE_PREFIX} ([a-z-]+)`, 'g'),
    );
    expect([...reported].map((match) => match[1])).toEqual([...BOOT_STEPS]);
  });

  it('repeats a pasted Slack token neither in its refusal nor in its log', async () => {
    const pasted = 'xoxb-boot-spec-marker';
    const res = await request(`${base()}/v1/slack/tokens`, {
      method: 'PUT',
      headers: { ...auth(), 'content-type': 'application/json' },
      body: JSON.stringify({ appToken: [pasted], botToken: { pasted } }),
    });
    const refusal = await res.text();
    expect(refusal).toContain('VALIDATION_ERROR');
    expect(refusal).toContain('botToken');
    expect(refusal).not.toContain(pasted);
    await vi.waitFor(() => {
      expect(output()).toContain('VALIDATION_ERROR');
    });
    expect(output()).not.toContain(pasted);
  });

  it('answers its readiness probe', async () => {
    const res = await request(`${base()}/health/check`);
    expect(res.status).toBe(200);
  });

  it('gates the REST API behind the launch token', async () => {
    expect((await request(`${base()}/v1/chats`)).status).toBe(403);
    expect(
      (await request(`${base()}/v1/chats`, { headers: auth() })).status,
    ).toBe(200);
  });

  it('lends a key of a machine to main alone, never to a holder of the launch token', async () => {
    const agent = `${base()}/v1/machines/keys/agents/6d1f1c1e-3f1e-4c55-9d0e-0f8c5f4c1a11`;
    const asked = async (headers: Record<string, string>): Promise<number> =>
      (await fetch(agent, { method: 'DELETE', headers })).status;
    expect(await asked(auth())).toBe(403);
    expect(await asked({ ...auth(), 'x-geniro-main': info.token })).toBe(403);
    expect(await asked({ ...auth(), 'x-geniro-main': info.mainToken })).toBe(
      204,
    );
  });

  it('builds the chat search index at boot — a search answers', async () => {
    // A missing table would make this a 500: `ChatTextIndexService.ensure`
    // only logs its own failure.
    const res = await request(`${base()}/v1/chats/search?query=hello`, {
      headers: auth(),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      hits: [],
      partialReason: null,
      runs: [],
    });
  });

  it('runs the migrations before the schema sync', async () => {
    const beforeSync = MIGRATIONS.filter(({ kind }) => kind !== 'library');
    expect(output()).toContain(
      `${MIGRATING_LINE_PREFIX} {"id":"0001-app-migrations-journal","step":1,"of":${beforeSync.length}}`,
    );
    const orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: join(userData, 'geniro.db'),
        entities: [],
        discovery: { warnWhenNoEntities: false },
      }),
    );
    const db = orm.em.fork().getKysely<{
      sqlite_master: { name: string; type: string; rowid: number };
      app_migrations: { id: string };
    }>();
    try {
      // sqlite_master rows are appended as tables are created, so on this
      // fresh profile the journal coming first means it predates the sync.
      const tables = await db
        .selectFrom('sqlite_master')
        .select('name')
        .where('type', '=', 'table')
        .orderBy('rowid')
        .execute();
      expect(tables[0]?.name).toBe(APP_MIGRATIONS_TABLE);
      expect(tables.map((table) => table.name)).toContain('runs');
      const applied = await db
        .selectFrom('app_migrations')
        .select('id')
        .execute();
      expect(applied.map((row) => row.id).sort()).toEqual(
        MIGRATIONS.map((migration) => migration.id),
      );
    } finally {
      await orm.close(true);
    }
  });

  it('switches its database to WAL at boot', () => {
    // SQLite records the journal mode in the file's own header: bytes 18 and
    // 19 (the write and read format versions) are 2 in WAL mode, and 1 under
    // the rollback journal a new database starts in.
    const header = readFileSync(join(userData, 'geniro.db')).subarray(18, 20);
    expect([...header]).toEqual([2, 2]);
  });

  it('measures a draft team’s instruction sizes on its static route, not as a slug', async () => {
    const res = await request(`${base()}/v1/teams/instruction-sizes`, {
      method: 'POST',
      headers: { ...auth(), 'content-type': 'application/json' },
      body: JSON.stringify({
        team: {
          name: 'draft',
          mode: 'lead',
          members: [
            {
              id: 'solo',
              name: 'solo',
              agent: 'claude',
              approval: 'auto',
              instructions: 'INSTRUCTIONS',
            },
          ],
          triggers: [{ kind: 'first-message', member: 'solo' }],
          instructionBlocks: [],
        },
        customInstructions: 'MINE',
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      members: { memberId: string; parts: { source: string }[] }[];
    };
    expect(body.members.map((member) => member.memberId)).toEqual(['solo']);
    expect(body.members[0]?.parts.map((part) => part.source)).toEqual([
      'preamble',
      'backgroundWorkNote',
      'customInstructions',
      'instructions',
      'callSurface',
    ]);
  });

  it('deletes a listed team file whatever its name holds', async () => {
    for (const slug of [
      'qa-équipe (★) #100% + [é]&x=1',
      'n'.repeat(156),
      '..',
    ]) {
      const file = join(userData, 'teams', `${slug}.team.yaml`);
      writeFileSync(file, 'name: [');
      const url = `${base()}/v1/teams?${new URLSearchParams({ slug })}`;
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const answer = await fetch(url, { method: 'DELETE', headers: auth() });
        await answer.text();
        statuses.push(answer.status);
      }
      expect(statuses).toEqual([200, 404]);
      expect(existsSync(file)).toBe(false);
    }
  });

  it(
    'renders the OpenAPI document — and only for the launch token',
    withHeartbeatLimit(DOCUMENT_BUILD_TIMEOUT_MS, async () => {
      // Every mount the gate covers: the UI, both documents (siblings of the
      // UI path, not children) and the Scalar reference.
      for (const path of [
        '/swagger-api',
        '/swagger-api-json',
        '/swagger-api-yaml',
        '/swagger-api/reference',
      ]) {
        expect((await request(`${base()}${path}`)).status).toBe(403);
        const wrong = await request(`${base()}${path}`, {
          headers: { authorization: 'Bearer wrong' },
        });
        expect(wrong.status).toBe(403);
        expect(
          (await request(`${base()}${path}`, { headers: auth() })).status,
        ).toBe(200);
      }
      const res = await request(`${base()}/swagger-api-json`, {
        headers: auth(),
      });
      expect(res.status).toBe(200);
      const doc = (await res.json()) as { paths?: Record<string, unknown> };
      expect(Object.keys(doc.paths ?? {}).length).toBeGreaterThan(50);
    }),
    Infinity,
  );

  it(
    'runs a gateway message handler for an authenticated socket',
    withHeartbeatLimit(3 * SOCKET_TIMEOUT_MS, async () => {
      const socket: Socket = io(base(), {
        path: '/ws',
        auth: { token: info.token },
        transports: ['websocket'],
        reconnection: false,
      });
      const exceptions: unknown[] = [];
      socket.on('exception', (e: unknown) => exceptions.push(e));
      try {
        await within(
          new Promise<void>((resolve, reject) => {
            socket.once('connect', () => resolve());
            socket.once('connect_error', reject);
          }),
          'connect',
        );
        const echoed = await within(
          new Promise<unknown>((resolve) => {
            socket.once('echo', resolve);
            socket.emit('echo', { ping: 1 });
          }),
          'echo',
        );
        expect(echoed).toEqual({ ping: 1 });
        expect(exceptions).toEqual([]);
      } finally {
        socket.close();
      }
    }),
    Infinity,
  );

  it(
    'refuses a socket that presents the wrong token',
    withHeartbeatLimit(3 * SOCKET_TIMEOUT_MS, async () => {
      const socket: Socket = io(base(), {
        path: '/ws',
        auth: { token: 'wrong' },
        transports: ['websocket'],
        reconnection: false,
      });
      try {
        const reason = await within(
          new Promise<string>((resolve) => {
            socket.once('disconnect', (why: string) => resolve(why));
          }),
          'disconnect',
        );
        expect(reason).toBe('io server disconnect');
      } finally {
        socket.close();
      }
    }),
    Infinity,
  );

  it(
    'shuts down on SIGTERM while a request is still open, and clears its pidfile and lock',
    withHeartbeatLimit(STOP_TIMEOUT_MS + 2 * SOCKET_TIMEOUT_MS, async () => {
      // A request the daemon is still serving, the way an agent's MCP call
      // waiting on a team callee or a parked card is: its headers are in, its
      // body never ends.
      const open: NetSocket = connect(info.port, info.host);
      await within(
        new Promise<void>((resolve, reject) => {
          open.once('connect', () => resolve());
          open.once('error', reject);
        }),
        'connect',
      );
      open.on('error', () => undefined);
      open.write(
        [
          'POST /health/check HTTP/1.1',
          `Host: ${info.host}:${info.port}`,
          'Content-Type: application/json',
          'Content-Length: 100',
          '',
          '{"held":',
        ].join('\r\n'),
      );
      try {
        // A second connection's round trip, so the held request has arrived.
        const probe = await within(
          request(`${base()}/health/check`),
          'health probe',
        );
        expect(probe.status).toBe(200);

        // The held request never ends, so a daemon that waited on it would
        // never exit, and the stop fails.
        await stopDaemon(child);
      } finally {
        open.destroy();
      }
      expect(child.signalCode).toBe('SIGTERM');
      expect(existsSync(join(userData, 'daemon.json'))).toBe(false);
      expect(existsSync(join(userData, 'daemon.lock'))).toBe(false);
    }),
    Infinity,
  );

  it(
    'saves a notice told before this launch before it answers, so a clean-up cannot lose it',
    withHeartbeatLimit(BOOT_TIMEOUT_MS + STOP_TIMEOUT_MS, async () => {
      const id = 'answering-plugin-off:gitkraken-hooks@gitkraken';
      const orm = await MikroORM.init(
        defineConfig({
          ...GENIRO_ORM_RUNTIME,
          dbName: join(userData, 'geniro.db'),
          entities: [Run, Item],
          namingStrategy: UnderscoreNamingStrategy,
          discovery: { checkDuplicateFieldNames: false },
        }),
      );
      try {
        const em = orm.em.fork();
        em.persist(
          Object.assign(new Run(), {
            id: 'told-before',
            status: 'completed',
          } as Run),
        );
        em.persist(
          Object.assign(new Item(), {
            runId: 'told-before',
            seq: 1,
            kind: 'system',
            payload: JSON.stringify({ id }),
          }),
        );
        await em.flush();
      } finally {
        await orm.close(true);
      }

      const next = await bootDaemon(userData);
      const saved = readFileSync(join(userData, 'shown-notices'), 'utf8');
      await stopDaemon(next.child);

      expect(saved.split('\n')).toContain(id);
    }),
    Infinity,
  );
});
