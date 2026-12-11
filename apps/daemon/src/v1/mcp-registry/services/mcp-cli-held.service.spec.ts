import { realpathSync } from 'node:fs';

import { BadRequestException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import type {
  AgentMcpServerHealth,
  AgentMcpServerHealthInput,
} from '../../agents/adapters/adapter.types';
import type { LoginSession } from '../../auth/auth.types';
import {
  type CliHeldFakes,
  cliHeldService,
  putServer,
  rewriteServer,
} from '../__tests__/mcp-registry-fixtures';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpServerStoreService } from './mcp-server-store.service';

const SLACK = 'https://mcp.slack.com/mcp';

function heldFile(profiles: (string | null)[]): Record<string, unknown> {
  return {
    kind: 'remote',
    url: SLACK,
    auth: 'oauth',
    heldBy: 'claude',
    movedFrom: profiles.map((profile) => ({
      cli: 'claude',
      profile,
      scope: profile === null ? 'user' : 'plugin',
      name: profile === null ? 'slack' : 'plugin:slack:slack',
      on: true,
    })),
  };
}

function session(over: Partial<LoginSession> = {}): LoginSession {
  return {
    id: 's1',
    agent: 'claude',
    status: 'waiting',
    url: 'https://slack.com/oauth/authorize?x=1',
    message: null,
    ...over,
  };
}

async function setUp(fakes: CliHeldFakes, profiles: (string | null)[]) {
  const events = new McpRegistryEventBus();
  const store = new McpServerStoreService(
    { root: tempDir('mcp-held-root-') },
    events,
  );
  await putServer(store, null, 'slack', heldFile(profiles));
  const held = cliHeldService(store, events, fakes);
  const stored = async () => await store.files(null).getOrThrow('slack');
  return { store, events, held, stored };
}

function healthBy(
  byProfile: Map<string | null, AgentMcpServerHealth>,
): (input: AgentMcpServerHealthInput) => AgentMcpServerHealth | null {
  return (input) => byProfile.get(input.configDir ?? null) ?? null;
}

describe('McpCliHeldService', () => {
  it('reads not checked until the CLI answers, then the worst copy, naming its profile', async () => {
    const work = realpathSync(tempDir('mcp-held-work-'));
    const asked: AgentMcpServerHealthInput[] = [];
    const answers = new Map<string | null, AgentMcpServerHealth>([
      [null, { status: 'connected', detail: null }],
      [work, { status: 'needs_auth', detail: null }],
    ]);
    const { held, stored } = await setUp(
      {
        health: (input) => {
          asked.push(input);
          return healthBy(answers)(input);
        },
      },
      [null, work],
    );

    expect(held.stateOf(null, await stored())).toEqual({
      status: 'not_checked',
      detail: null,
      checkedAt: null,
    });
    await held.check(null, 'slack');

    expect(asked.map((input) => [input.server, input.configDir])).toEqual([
      ['slack', null],
      ['plugin:slack:slack', work],
    ]);
    const work_ = work.split('/').at(-1) ?? '';
    expect(held.stateOf(null, await stored())).toMatchObject({
      status: 'needs_sign_in',
      detail: `Not signed in in Claude (profile ${work_})`,
      checkedAt: expect.any(String),
    });
  });

  it('reads ready when every copy is connected, and failed with the CLI’s own words when one is not', async () => {
    const answers = new Map<string | null, AgentMcpServerHealth>([
      [null, { status: 'connected', detail: null }],
    ]);
    const { held, stored } = await setUp({ health: healthBy(answers) }, [null]);
    await held.check(null, 'slack');
    expect(held.stateOf(null, await stored())).toMatchObject({
      status: 'ready',
      detail: null,
    });

    answers.set(null, { status: 'failed', detail: 'connection refused' });
    await held.check(null, 'slack');
    expect(held.stateOf(null, await stored())).toMatchObject({
      status: 'failed',
      detail: 'Claude: connection refused',
    });
  });

  it('reads a file that changed since its check as not checked, and checks it again behind the answer', async () => {
    const health = vi.fn((): AgentMcpServerHealth => ({
      status: 'connected',
      detail: null,
    }));
    const { held, store, stored } = await setUp({ health }, [null]);
    await held.check(null, 'slack');
    await rewriteServer(store, null, 'slack', {
      ...heldFile([null]),
      enabled: false,
    });

    expect(held.stateOf(null, await stored()).status).toBe('not_checked');
    await vi.waitFor(() => expect(health).toHaveBeenCalledTimes(2));
  });

  it('signs in through the CLI’s own login for the copy that needs it, and says the CLI opened the page', async () => {
    const work = realpathSync(tempDir('mcp-held-work-'));
    const startMcpLogin = vi.fn(() => Promise.resolve(session()));
    const answers = new Map<string | null, AgentMcpServerHealth>([
      [null, { status: 'connected', detail: null }],
      [work, { status: 'needs_auth', detail: null }],
    ]);
    const { held } = await setUp(
      { health: healthBy(answers), cliAuth: { startMcpLogin } },
      [null, work],
    );
    await held.check(null, 'slack');

    expect(await held.signIn(null, 'slack')).toEqual({
      signInId: 'cli-s1',
      authorizeUrl: 'https://slack.com/oauth/authorize?x=1',
      redirectUri: '',
      clientRequired: null,
      browserOpened: true,
    });
    expect(startMcpLogin).toHaveBeenCalledWith({
      agent: 'claude',
      server: 'plugin:slack:slack',
      configDir: work,
    });
  });

  it('signs in to the default profile’s copy first when none is known to need it', async () => {
    const work = realpathSync(tempDir('mcp-held-work-'));
    const startMcpLogin = vi.fn(() => Promise.resolve(session()));
    const { held } = await setUp({ cliAuth: { startMcpLogin } }, [work, null]);

    await held.signIn(null, 'slack');

    expect(startMcpLogin).toHaveBeenCalledWith({
      agent: 'claude',
      server: 'slack',
    });
  });

  it('reads the CLI’s login as a sign-in state, checking the server again once it succeeded', async () => {
    let current = session();
    const health = vi.fn((): AgentMcpServerHealth => ({
      status: 'connected',
      detail: null,
    }));
    const { held, stored } = await setUp(
      {
        health,
        cliAuth: {
          startMcpLogin: () => Promise.resolve(current),
          status: () => current,
        },
      },
      [null],
    );
    const started = async (): Promise<string> =>
      (await held.signIn(null, 'slack')).signInId ?? '';

    const waiting = await started();
    expect(await held.signInState(waiting)).toMatchObject({ state: 'waiting' });
    current = session({ status: 'failed', message: 'The CLI gave up' });
    expect(await held.signInState(waiting)).toMatchObject({
      state: 'failed',
      error: 'The CLI gave up',
    });
    current = session({ status: 'cancelled' });
    expect(await held.signInState(await started())).toMatchObject({
      state: 'expired',
    });
    current = session({ status: 'succeeded' });
    const calls = health.mock.calls.length;
    expect(await held.signInState(await started())).toMatchObject({
      state: 'done',
    });
    expect(health.mock.calls.length).toBeGreaterThan(calls);
    expect(held.stateOf(null, await stored()).status).toBe('ready');
  });

  it('answers only for sign-ins it started, and reads one its CLI forgot as expired', async () => {
    const cancelLogin = vi.fn(() => session({ status: 'cancelled' }));
    let known = true;
    const { held } = await setUp(
      {
        cliAuth: {
          startMcpLogin: () => Promise.resolve(session()),
          cancelLogin,
          status: () => {
            if (known) {
              return session();
            }
            throw new Error('gone');
          },
        },
      },
      [null],
    );

    expect(await held.signInState('cli-not-ours')).toBeNull();
    expect(held.cancel('cli-not-ours')).toBe(false);
    expect(cancelLogin).not.toHaveBeenCalled();
    const { signInId } = await held.signIn(null, 'slack');
    expect(held.cancel(signInId ?? '')).toBe(true);
    expect(cancelLogin).toHaveBeenCalledWith('s1');
    known = false;
    expect(await held.signInState(signInId ?? '')).toMatchObject({
      state: 'expired',
    });
  });

  it('refuses to start a CLI login for a server no CLI keeps', async () => {
    const { held, store } = await setUp({}, [null]);
    await putServer(store, null, 'docs', {
      kind: 'remote',
      url: 'https://mcp.example.com/mcp',
      auth: 'oauth',
    });

    await expect(held.signIn(null, 'docs')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(await held.holds(null, 'docs')).toBe(false);
    expect(await held.holds(null, 'slack')).toBe(true);
  });

  it('reads a copy whose CLI did not answer as failed, not as a check still to come', async () => {
    const { held, stored } = await setUp({ health: () => null }, [null]);

    await held.check(null, 'slack');

    expect(held.stateOf(null, await stored())).toMatchObject({
      status: 'failed',
      detail: 'Claude: it did not answer',
    });
  });

  it('spawns nothing for a kept server whose file changed since it was approved', async () => {
    const health = vi.fn(() => null);
    const startMcpLogin = vi.fn(() => Promise.resolve(session()));
    const { held, store } = await setUp(
      { health, cliAuth: { startMcpLogin } },
      [null],
    );
    await rewriteServer(
      store,
      null,
      'slack',
      { ...heldFile([null]), enabled: false },
      false,
    );

    await held.check(null, 'slack');
    await expect(held.signIn(null, 'slack')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(health).not.toHaveBeenCalled();
    expect(startMcpLogin).not.toHaveBeenCalled();
  });
});
