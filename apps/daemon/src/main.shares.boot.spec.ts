import { type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bootDaemon,
  NO_CLOCK_LIMIT,
  stopDaemon,
} from './__tests__/boot-daemon';
import type { DaemonInfo } from './utils/handshake';

/**
 * Share links over the REAL daemon's HTTP surface, as the Mac and a paired
 * phone reach it: which routes the LAN gateway's mark lets through, with the
 * launch token and without it.
 */

const PAIRED_DEVICE_HEADERS = { 'x-geniro-via': 'remote' };

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Route {
  method: Method;
  path: string;
  body?: unknown;
}

/** What a paired device may do with one page's link (user decision). */
const PAIRED_ROUTES: Route[] = [
  {
    method: 'GET',
    path: '/v1/shares?runId=00000000-0000-4000-8000-0000000000aa',
  },
  {
    method: 'POST',
    path: '/v1/shares',
    body: {
      runId: '00000000-0000-4000-8000-0000000000aa',
      artifactId: 'no-such-page',
      title: 'Spec page',
      themeVars: {},
    },
  },
  { method: 'GET', path: '/v1/shares/no-such-share/link' },
  { method: 'DELETE', path: '/v1/shares/no-such-share' },
];

/** What stays on the Mac: the settings, a place's check and sign-in, and revoking many at once. */
const MAC_ONLY_ROUTES: Route[] = [
  {
    method: 'PUT',
    path: '/v1/shares/config',
    body: {
      destinations: [],
      defaultDestinationId: null,
      agentsMayShare: true,
      autoRevokeAfterDays: null,
    },
  },
  {
    method: 'POST',
    path: '/v1/shares/check',
    body: {
      destination: {
        kind: 'gcs',
        id: 'spec',
        name: 'Spec',
        bucket: 'spec-bucket',
        linkBase: 'https://example.invalid/s',
      },
    },
  },
  {
    method: 'POST',
    path: '/v1/shares/sign-in',
    body: { destinationId: 'spec' },
  },
  { method: 'GET', path: '/v1/shares/sign-in/no-such-sign-in' },
  { method: 'DELETE', path: '/v1/shares/sign-in/no-such-sign-in' },
  { method: 'POST', path: '/v1/shares/revoke-all', body: { shareIds: [] } },
];

interface Reply {
  status: number;
  body: unknown;
}

let child: ChildProcess | undefined;
let info: DaemonInfo;
let root: string;

async function call(
  route: Route,
  { paired = false, token = true }: { paired?: boolean; token?: boolean } = {},
): Promise<Reply> {
  const headers: Record<string, string> = {
    ...(token ? { authorization: `Bearer ${info.token}` } : {}),
    ...(paired ? PAIRED_DEVICE_HEADERS : {}),
  };
  let payload: string | undefined;
  if (route.body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(route.body);
  }
  const res = await fetch(`http://${info.host}:${info.port}${route.path}`, {
    method: route.method,
    headers,
    body: payload,
  });
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) as unknown };
  } catch {
    return { status: res.status, body: text };
  }
}

const codeOf = (reply: Reply): unknown =>
  (reply.body as { code?: unknown } | null)?.code;

const nameOf = (route: Route): string => `${route.method} ${route.path}`;

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-shares-spec-')));
  const userData = join(root, 'user-data');
  mkdirSync(userData);
  ({ child, info } = await bootDaemon(userData));
}, NO_CLOCK_LIMIT);

afterAll(async () => {
  if (child !== undefined) {
    await stopDaemon(child);
  }
  rmSync(root, { recursive: true, force: true });
}, NO_CLOCK_LIMIT);

describe('share links from a paired device', () => {
  it('lets a paired device list, share, read a link and revoke, each reaching the service', async () => {
    const replies = await Promise.all(
      PAIRED_ROUTES.map((route) => call(route, { paired: true })),
    );

    expect(
      replies.map((reply, index) => [
        nameOf(PAIRED_ROUTES[index]!),
        reply.status,
        codeOf(reply) ?? null,
      ]),
    ).toEqual([
      ['GET /v1/shares?runId=00000000-0000-4000-8000-0000000000aa', 200, null],
      ['POST /v1/shares', 400, 'SHARE_NOT_CONFIGURED'],
      ['GET /v1/shares/no-such-share/link', 404, 'SHARE_NOT_FOUND'],
      ['DELETE /v1/shares/no-such-share', 404, 'SHARE_NOT_FOUND'],
    ]);
  });

  it('refuses the settings, a place’s check and sign-in and revoke-all with 403 DESKTOP_ONLY', async () => {
    const replies = await Promise.all(
      MAC_ONLY_ROUTES.map((route) => call(route, { paired: true })),
    );

    expect(
      replies.map((reply, index) => [
        nameOf(MAC_ONLY_ROUTES[index]!),
        reply.status,
        codeOf(reply),
      ]),
    ).toEqual(
      MAC_ONLY_ROUTES.map((route) => [nameOf(route), 403, 'DESKTOP_ONLY']),
    );
  });

  it('still lets the Mac write the settings', async () => {
    const reply = await call(MAC_ONLY_ROUTES[0]!);

    expect(reply.status).toBe(200);
  });

  it('refuses every share route without the launch token, from a paired device or not', async () => {
    const routes = [...PAIRED_ROUTES, ...MAC_ONLY_ROUTES];
    const replies = await Promise.all(
      routes.flatMap((route) => [
        call(route, { token: false }),
        call(route, { token: false, paired: true }),
      ]),
    );

    expect(replies.map((reply) => reply.status)).toEqual(
      routes.flatMap(() => [403, 403]),
    );
    expect(replies.some((reply) => codeOf(reply) === 'DESKTOP_ONLY')).toBe(
      false,
    );
  });
});
