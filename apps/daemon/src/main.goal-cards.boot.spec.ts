import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  afterAllDaemon,
  beforeAllDaemon,
  bootDaemon,
  seedProfile,
  stopDaemons,
} from './__tests__/boot-daemon';
import { fixtureId } from './db/seeders/ui-fixtures.seeder';
import type { DaemonInfo } from './utils/handshake';
import type { RunGoal } from './v1/agents/chat.types';

/**
 * The cards goals stand on, over the real daemon started on a profile whose
 * last launch left them up. Only a real boot shows it: they are put back
 * before the lifecycle hooks of the services that draw them run.
 */

const RUN_ID = fixtureId('stand-goals-asks');

let userData: string;
let info: DaemonInfo;

async function call(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ status: number; text: string }> {
  const res = await fetch(
    `http://${info.host}:${info.port}/v1/chats/${RUN_ID}${path}`,
    {
      method,
      headers: {
        authorization: `Bearer ${info.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  return { status: res.status, text: await res.text() };
}

async function goal(id: string): Promise<RunGoal> {
  const { text } = await call('GET', '/goals');
  const { goals } = JSON.parse(text) as { goals: RunGoal[] };
  const found = goals.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(`no goal ${id}`);
  }
  return found;
}

beforeAllDaemon(async () => {
  userData = mkdtempSync(join(tmpdir(), 'geniro-goal-cards-'));
  const work = join(userData, 'work');
  mkdirSync(work);
  await seedProfile(userData, ['goal-checks'], work);
  ({ info } = await bootDaemon(userData, {
    GENIRO_STAND: '1',
    // The answers wake the agent: no real one may start.
    GENIRO_CLI_PATHS: JSON.stringify({ claude: '/usr/bin/false' }),
  }));
});

afterAllDaemon(async () => {
  await stopDaemons();
  rmSync(userData, { recursive: true, force: true });
});

describe('goal cards a previous launch left up', () => {
  it('take the user’s No to dropping a goal', async () => {
    const requestId = (await goal('g5')).pendingChange?.requestId;

    const answered = await call('POST', `/questions/${requestId}/verdict`, {
      allow: false,
    });

    expect(answered).toMatchObject({ status: 204 });
    await vi.waitFor(async () =>
      expect((await goal('g5')).pendingChange).toBeUndefined(),
    );
    expect((await goal('g5')).status).toBe('open');
  });

  it('allow both commands of the permission card at once', async () => {
    const requestId = (await goal('g1')).check?.approvalRequestId;

    const answered = await call('POST', `/questions/${requestId}/verdict`, {
      allow: true,
    });

    expect(answered).toMatchObject({ status: 204 });
    await vi.waitFor(async () => {
      expect((await goal('g1')).check?.approved).toBe(true);
      expect((await goal('g2')).check?.approved).toBe(true);
    });
  });
});
