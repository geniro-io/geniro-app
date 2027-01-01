import dns from 'node:dns';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { inspect } from 'node:util';

import { Logger } from '@nestjs/common';
import { NotFoundException } from '@packages/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { frozenClock } from '../../../__tests__/frozen-clock';
import type { RuntimeInfo } from '../../../auth/runtime';
import {
  type FakeKeychain,
  fakeKeychain,
} from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { noteReason } from '../../agents/utils/mcp-gateway';
import { clearSecrets } from '../../diagnostics/utils/redact';
import type { ProjectsService } from '../../projects/services/projects.service';
import { startFakeOAuthServer } from '../__tests__/fake-oauth-server';
import {
  freePort,
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  type SilentServer,
  startLoopbackMcpServer,
  startSilentServer,
} from '../__tests__/loopback-mcp-server';
import {
  putServer,
  rewriteServer,
  tempListsStore,
} from '../__tests__/mcp-registry-fixtures';
import {
  type NpmRegistry,
  NPX_FIXTURE,
  SETUP_LOG_ENV,
  SETUP_SCRIPT,
  startNpmRegistry,
} from '../__tests__/npm-registry';
import {
  bunxProgram,
  pnpmProgram,
  put,
  PYTHON_FIXTURE,
  pythonModules,
  yarnProgram,
} from '../__tests__/package-runners';
import {
  STDIO_SERVER_ENV,
  writeStdioServerScript,
} from '../__tests__/stdio-mcp-server';
import type { McpRegistryChangedEvent } from '../mcp-registry.types';
import { McpClientPool } from './mcp-client-pool.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import type { McpServerListsStore } from './mcp-server-lists.store';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime, switchesCliOff } from './mcp-server-runtime.service';
import { mcpServerId, McpServerStoreService } from './mcp-server-store.service';

interface Harness {
  store: McpServerStoreService;
  secrets: McpSecretsService;
  keychain: FakeKeychain;
  events: McpRegistryEventBus;
  runtime: McpServerRuntime;
  lists: McpServerListsStore;
  listsDir: string;
  projects: ProjectsService;
  oauth: McpOAuthService;
}

const servers: LoopbackMcpServer[] = [];
const silents: SilentServer[] = [];
const runtimes: McpServerRuntime[] = [];
const pools: McpClientPool[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const runtime of runtimes.splice(0)) {
    runtime.onModuleDestroy();
  }
  for (const pool of pools.splice(0)) {
    pool.onApplicationShutdown();
  }
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(silents.splice(0).map((silent) => silent.close()));
});

async function serve(
  offers: LoopbackMcpOffers = {},
): Promise<LoopbackMcpServer> {
  const server = await startLoopbackMcpServer(offers);
  servers.push(server);
  return server;
}

/** The runtime over a real store, Keychain-backed secrets and a real client pool, started as Nest starts it. */
function harness(folders: Record<string, string> = {}): Harness {
  const projects = {
    get: (id: string) =>
      id in folders
        ? Promise.resolve({ id, folder: folders[id] })
        : Promise.reject(
            new NotFoundException('PROJECT_NOT_FOUND', `No project ${id}`),
          ),
  } as unknown as ProjectsService;
  const events = new McpRegistryEventBus();
  const store = new McpServerStoreService(
    { root: tempDir('mcp-runtime-root-') },
    events,
  );
  const keychain = fakeKeychain();
  const secrets = new McpSecretsService(keychain.run);
  const listsDir = tempDir('mcp-lists-');
  const lists = tempListsStore(listsDir);
  const oauth = oauthOver(store, secrets, events);
  const runtime = startRuntime(
    store,
    secrets,
    projects,
    events,
    lists,
    oauth,
  );
  return {
    oauth,
    store,
    secrets,
    keychain,
    events,
    runtime,
    lists,
    listsDir,
    projects,
  };
}

function oauthOver(
  store: McpServerStoreService,
  secrets: McpSecretsService,
  events: McpRegistryEventBus,
): McpOAuthService {
  return new McpOAuthService(store, secrets, events, {
    port: 47615,
  } as RuntimeInfo);
}

function startRuntime(
  store: McpServerStoreService,
  secrets: McpSecretsService,
  projects: ProjectsService,
  events: McpRegistryEventBus,
  lists: McpServerListsStore,
  oauth = oauthOver(store, secrets, events),
): McpServerRuntime {
  const pool = new McpClientPool(
    new McpServerProcesses(),
    { idleMinutes: 60 } as AgentSessionRegistry,
    { version: 'test' } as RuntimeInfo,
  );
  pools.push(pool);
  const runtime = new McpServerRuntime(
    store,
    secrets,
    pool,
    projects,
    events,
    oauth,
    lists,
  );
  runtime.onModuleInit();
  runtimes.push(runtime);
  return runtime;
}

/** The same profile after the app is quit and opened again: what is on disk, nothing in memory. */
async function relaunch(h: Harness): Promise<Harness> {
  await h.lists.flushed();
  const lists = tempListsStore(h.listsDir);
  return {
    ...h,
    lists,
    runtime: startRuntime(h.store, h.secrets, h.projects, h.events, lists),
  };
}

async function stateOf(h: Harness, projectId: string | null, name: string) {
  return h.runtime.stateOf(
    projectId,
    await h.store.files(projectId).getOrThrow(name),
  );
}

const URL_A = 'https://mcp.notion.com/mcp';

describe('McpServerRuntime.stateOf', () => {
  it('reports invalid for a file that no longer reads', async () => {
    const h = harness();
    mkdirSync(h.store.files(null).dir, { recursive: true });
    writeFileSync(h.store.files(null).pathOf('broken'), 'enabled: [', 'utf8');

    expect(await stateOf(h, null, 'broken')).toMatchObject({
      status: 'invalid',
      detail: expect.any(String),
    });
  });

  it('reports disabled for a server switched off, whatever else it lacks', async () => {
    const h = harness();
    await putServer(h.store, null, 'off', {
      kind: 'remote',
      url: URL_A,
      enabled: false,
    });

    expect(await stateOf(h, null, 'off')).toMatchObject({ status: 'disabled' });
  });

  it('reports not_approved for a server never approved, and for one edited since its approval', async () => {
    const h = harness();
    await putServer(
      h.store,
      null,
      'new',
      { kind: 'remote', url: URL_A },
      false,
    );
    await putServer(h.store, null, 'edited', { kind: 'remote', url: URL_A });
    await rewriteServer(
      h.store,
      null,
      'edited',
      {
        kind: 'remote',
        url: 'https://mcp.linear.app/mcp',
      },
      false,
    );

    expect(await stateOf(h, null, 'new')).toMatchObject({
      status: 'not_approved',
      detail: 'Not approved yet — Geniro runs nothing until you review it',
    });
    expect(await stateOf(h, null, 'edited')).toMatchObject({
      status: 'not_approved',
      detail:
        'Changed since you approved it — Geniro runs nothing until you review it',
    });
  });

  it('never calls a server signed out because the Keychain did not answer, and waits on it once for all of them', async () => {
    const h = harness();
    for (const name of ['first', 'second']) {
      await putServer(h.store, null, name, {
        kind: 'remote',
        url: URL_A,
        auth: 'oauth',
      });
    }
    h.keychain.answering = false;
    h.keychain.calls.length = 0;

    for (const name of ['first', 'second']) {
      expect(await stateOf(h, null, name)).toMatchObject({
        status: 'failed',
        detail: expect.stringContaining('macOS isn’t giving Geniro the keys'),
        signInProblem: null,
      });
      expect(
        await h.runtime.signedIn(
          null,
          await h.store.files(null).getOrThrow(name),
        ),
      ).toBe(true);
      await expect(h.runtime.launch(null, name, '/work')).rejects.toThrow(
        'macOS isn’t giving Geniro the keys',
      );
    }
    expect(h.keychain.calls).toHaveLength(1);
  });

  it('reports keys_missing, with how many keys the Keychain lacks and which', async () => {
    const h = harness();
    await putServer(h.store, null, 'one', {
      kind: 'remote',
      url: URL_A,
      headers: { Authorization: { secret: true } },
    });
    await putServer(h.store, null, 'two', {
      kind: 'remote',
      url: URL_A,
      headers: {
        Authorization: { secret: true },
        'X-Api-Key': { secret: true },
      },
    });

    expect(await stateOf(h, null, 'one')).toMatchObject({
      status: 'keys_missing',
      secretsMissing: ['Authorization'],
      detail: '1 key is not in the Keychain',
    });
    expect(await stateOf(h, null, 'two')).toMatchObject({
      status: 'keys_missing',
      secretsMissing: ['Authorization', 'X-Api-Key'],
      detail: '2 keys are not in the Keychain',
    });
  });

  it('hands a server the value of a variable its file refers to, never the reference', async () => {
    vi.stubEnv('FIXTURE_GITHUB_TOKEN', 'ghp-from-the-environment');
    const h = harness();
    await putServer(h.store, null, 'local', {
      kind: 'command',
      command: process.execPath,
      args: [writeStdioServerScript(tempDir('mcp-env-server-'))],
      env: { ...STDIO_SERVER_ENV, FIXTURE_TOKEN: '${FIXTURE_GITHUB_TOKEN}' },
    });
    await putServer(h.store, null, 'far', {
      kind: 'remote',
      url: URL_A,
      headers: { Authorization: 'Bearer ${FIXTURE_GITHUB_TOKEN}' },
    });

    const local = await h.runtime.launch(null, 'local', tempDir('mcp-work-'));
    const answered = await h.runtime.use(local, (client) =>
      client.callTool({ name: 'read_env' }),
    );
    expect(answered.content).toEqual([
      { type: 'text', text: 'ghp-from-the-environment' },
    ]);
    expect(await h.runtime.launch(null, 'far', '/work')).toMatchObject({
      remote: {
        headers: { Authorization: 'Bearer ghp-from-the-environment' },
      },
    });
  });

  it('never starts a server whose variable is not set, names it, and leaves its CLI copy on', async () => {
    const h = harness();
    await putServer(h.store, null, 'local', {
      kind: 'command',
      command: 'npx',
      env: { GITHUB_TOKEN: '${FIXTURE_UNSET_TOKEN}' },
    });

    const state = await stateOf(h, null, 'local');

    expect(state).toMatchObject({
      status: 'failed',
      detail: expect.stringContaining('FIXTURE_UNSET_TOKEN is not set'),
    });
    expect(switchesCliOff(state)).toBe(false);
    await expect(h.runtime.launch(null, 'local', '/work')).rejects.toThrow(
      'FIXTURE_UNSET_TOKEN is not set',
    );
  });

  it('reports needs_sign_in for an OAuth server', async () => {
    const h = harness();
    await putServer(h.store, null, 'oauth', {
      kind: 'remote',
      url: URL_A,
      auth: 'oauth',
    });

    expect(await stateOf(h, null, 'oauth')).toMatchObject({
      status: 'needs_sign_in',
    });
  });

  it('names the key the server did not accept when the server offers no sign-in of its own', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer({ protectedResource: false });
    try {
      await putServer(h.store, null, 'keyed', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'key',
        headers: { Authorization: { secret: true } },
      });
      await h.secrets.putSecrets(mcpServerId(null, 'keyed'), {
        headers: { Authorization: 'Bearer wrong' },
      });

      await h.runtime.check(null, 'keyed');

      expect(await stateOf(h, null, 'keyed')).toMatchObject({
        status: 'needs_sign_in',
        detail:
          'keyed did not accept the key in Authorization. Paste a new one.',
        signInOffered: false,
      });
    } finally {
      await guarded.close();
    }
  });

  it('asks a key server for its sign-in when a check gets a 401, and asks nothing more on the state reads after it', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer();
    try {
      await putServer(h.store, null, 'datadog', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'key',
        headers: { 'X-Datadog-MCP-Toolsets': { secret: true } },
      });
      await h.secrets.putSecrets(mcpServerId(null, 'datadog'), {
        headers: { 'X-Datadog-MCP-Toolsets': 'core' },
      });
      const asks = (): number =>
        guarded.requests.filter((request) =>
          request.path.startsWith('/.well-known/oauth-protected-resource'),
        ).length;

      expect(await stateOf(h, null, 'datadog')).toMatchObject({
        signInOffered: false,
      });
      await h.runtime.check(null, 'datadog');
      const afterCheck = asks();
      await stateOf(h, null, 'datadog');
      await stateOf(h, null, 'datadog');

      expect(afterCheck).toBeGreaterThan(0);
      expect(asks()).toBe(afterCheck);
    } finally {
      await guarded.close();
    }
  });

  it('asks for the sign-in once per refused connection, not once for the check and once for its outcome', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer();
    const asked = vi.spyOn(McpOAuthService.prototype, 'askSignInOffer');
    try {
      await putServer(h.store, null, 'datadog', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'none',
      });

      await h.runtime.check(null, 'datadog');
      expect(asked).toHaveBeenCalledTimes(1);
      await h.runtime.check(null, 'datadog');
      expect(asked).toHaveBeenCalledTimes(2);
    } finally {
      await guarded.close();
    }
  });

  it('names every key the server did not accept', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer({ protectedResource: false });
    try {
      await putServer(h.store, null, 'keyed', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'key',
        headers: {
          'X-Api-Key': { secret: true },
          'X-Api-Secret': { secret: true },
        },
      });
      await h.secrets.putSecrets(mcpServerId(null, 'keyed'), {
        headers: { 'X-Api-Key': 'wrong', 'X-Api-Secret': 'wrong' },
      });

      await h.runtime.check(null, 'keyed');

      expect(await stateOf(h, null, 'keyed')).toMatchObject({
        status: 'needs_sign_in',
        detail:
          'keyed did not accept the keys in X-Api-Key and X-Api-Secret. Paste new ones.',
      });
    } finally {
      await guarded.close();
    }
  });

  it('asks for a sign-in, not a key, when a server set to keys answers 401 and offers its own OAuth sign-in', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer();
    try {
      await putServer(h.store, null, 'datadog', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'key',
        headers: { 'X-Datadog-MCP-Toolsets': { secret: true } },
      });
      await h.secrets.putSecrets(mcpServerId(null, 'datadog'), {
        headers: { 'X-Datadog-MCP-Toolsets': 'core' },
      });

      await h.runtime.check(null, 'datadog');

      expect(await stateOf(h, null, 'datadog')).toMatchObject({
        status: 'needs_sign_in',
        detail: 'Not signed in',
        signInOffered: true,
      });
    } finally {
      await guarded.close();
    }
  });

  it('asks for a sign-in when a server set to none answers 401 and offers its own OAuth sign-in', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer();
    try {
      await putServer(h.store, null, 'datadog', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'none',
        headers: { 'X-Datadog-MCP-Toolsets': 'core,visualizations' },
      });

      await h.runtime.check(null, 'datadog');

      expect(await stateOf(h, null, 'datadog')).toMatchObject({
        status: 'needs_sign_in',
        detail: 'Not signed in',
        signInOffered: true,
      });
    } finally {
      await guarded.close();
    }
  });

  it('connects again on a pressed check after a 401, while a turn still gets no server that refused it', async () => {
    const h = harness();
    const guarded = await startFakeOAuthServer({ protectedResource: false });
    try {
      await putServer(h.store, null, 'keyed', {
        kind: 'remote',
        url: guarded.mcpUrl,
        transport: 'streamable-http',
        auth: 'key',
        headers: { 'X-Api-Key': { secret: true } },
      });
      await h.secrets.putSecrets(mcpServerId(null, 'keyed'), {
        headers: { 'X-Api-Key': 'wrong' },
      });
      const calls = (): number =>
        guarded.requests.filter((request) => request.path === '/mcp').length;

      await h.runtime.check(null, 'keyed');
      const first = calls();
      await h.runtime.check(null, 'keyed');

      expect(first).toBeGreaterThan(0);
      expect(calls()).toBeGreaterThan(first);
      await expect(
        h.runtime.launch(null, 'keyed', '/tmp'),
      ).rejects.toMatchObject({ code: 'MCP_SERVER_NOT_READY' });
    } finally {
      await guarded.close();
    }
  });

  it('reports not_checked for an approved server nothing has reached yet', async () => {
    const h = harness();
    await putServer(h.store, null, 'fresh', { kind: 'remote', url: URL_A });

    expect(await stateOf(h, null, 'fresh')).toMatchObject({
      status: 'not_checked',
      outcome: null,
      inventory: null,
    });
  });

  it('reports ready once a check reached the server, and failed with its reason when it did not', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'live', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await putServer(h.store, null, 'dead', {
      kind: 'remote',
      url: `http://127.0.0.1:${await freePort()}/mcp`,
      transport: 'streamable-http',
    });

    await h.runtime.check(null, 'live');
    await h.runtime.check(null, 'dead');

    expect(await stateOf(h, null, 'live')).toMatchObject({
      status: 'ready',
      detail: null,
    });
    const dead = await stateOf(h, null, 'dead');
    expect(dead).toMatchObject({ status: 'failed' });
    expect(dead.detail).toMatch(/\S/);
  });

  it.each([
    ['a long key', 'fixture-key-0123456789'],
    ['a key too short to be registered', 'pk-123456'],
  ])(
    'keeps %s the server repeats in its error out of the log, the state and the thrown error',
    async (_name, key) => {
      const h = harness();
      const logged: unknown[] = [];
      for (const level of [
        'log',
        'warn',
        'error',
        'debug',
        'verbose',
      ] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...line) => {
          logged.push(...line);
        });
      }
      const echo = createServer((request, response) => {
        request.resume();
        const token = request.headers.authorization?.replace('Bearer ', '');
        response
          .writeHead(400, { 'Content-Type': 'text/plain' })
          .end(`upstream refused ${token} ${'.'.repeat(400)} ${token}`);
      });
      await new Promise<void>((done) => {
        echo.listen(0, '127.0.0.1', done);
      });
      try {
        await putServer(h.store, null, 'echo', {
          kind: 'remote',
          url: `http://127.0.0.1:${(echo.address() as AddressInfo).port}/mcp`,
          transport: 'streamable-http',
          headers: { Authorization: { secret: true } },
        });
        await h.secrets.putSecrets(mcpServerId(null, 'echo'), {
          headers: { Authorization: `Bearer ${key}` },
        });
        await h.runtime.check(null, 'echo');

        const { status, detail } = await stateOf(h, null, 'echo');
        expect(status).toBe('failed');
        expect(detail).toContain('upstream refused');
        expect(detail).not.toContain(key);
        expect(logged.join('\n')).toContain('upstream refused');
        expect(inspect(logged, { depth: 9 })).not.toContain(key);
      } finally {
        vi.restoreAllMocks();
        echo.close();
        echo.closeAllConnections();
        clearSecrets();
      }
    },
  );

  it('ties an outcome to the file it was reached with: an edit starts the server over', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    const file = {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      headers: { 'X-Trace': 'a' },
    };
    await putServer(h.store, null, 'traced', file);
    await h.runtime.check(null, 'traced');
    expect(await stateOf(h, null, 'traced')).toMatchObject({ status: 'ready' });

    await rewriteServer(h.store, null, 'traced', {
      ...file,
      headers: { 'X-Trace': 'b' },
    });

    expect(await stateOf(h, null, 'traced')).toMatchObject({
      status: 'not_checked',
      inventory: null,
    });
  });

  it('ties an outcome to the Keychain values too: a changed secret starts the server over', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'keyed', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      headers: { Authorization: { secret: true } },
    });
    const id = mcpServerId(null, 'keyed');
    await h.secrets.putSecrets(id, {
      headers: { Authorization: 'Bearer one' },
    });
    await h.runtime.check(null, 'keyed');
    expect(await stateOf(h, null, 'keyed')).toMatchObject({ status: 'ready' });

    await h.secrets.putSecrets(id, {
      headers: { Authorization: 'Bearer two' },
    });
    h.events.publish({ scope: 'global', reason: 'changed' });

    expect(await stateOf(h, null, 'keyed')).toMatchObject({
      status: 'not_checked',
    });
  });
});

describe('McpServerRuntime.stateOf — a sign-in that works no more', () => {
  const WISPR = mcpServerId(null, 'wispr');

  async function signedInAt(
    h: Harness,
    offers: LoopbackMcpOffers,
    auth: 'oauth' | 'none' = 'oauth',
  ) {
    const live = await serve(offers);
    await putServer(h.store, null, 'wispr', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      auth,
    });
    await h.secrets.write(WISPR, {
      tokens: { accessToken: 'held-token', resource: live.url },
    });
    await h.runtime.check(null, 'wispr').catch(() => undefined);
  }

  it('says a server that answers a call 401 refused its sign-in', async () => {
    const h = harness();
    await signedInAt(h, { tools: ['echo'], refusesCalls: { status: 401 } });
    const launch = await h.runtime.launch(null, 'wispr', homedir());

    await h.runtime
      .use(launch, (client) =>
        client.callTool({ name: 'echo', arguments: {} }),
      )
      .catch(() => undefined);

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      detail: 'The server refused the sign-in',
      signInRefused: 'refused',
    });
  });

  it('says a server that answers 403 refused its sign-in', async () => {
    const h = harness();
    await signedInAt(h, {
      tools: ['echo'],
      refusesCalls: { status: 403, method: 'tools/list' },
    });

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      signInRefused: 'refused',
    });
  });

  it('leaves a server that gave no answer to Retry', async () => {
    const h = harness();
    await signedInAt(h, { tools: ['echo'], drops: 'tools/list' });

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      signInRefused: null,
    });
  });

  it('carries what a press was refused for on a server that stays ready and offered', async () => {
    const h = harness();
    await signedInAt(h, { tools: ['echo'] });
    h.oauth.noteSignInRefusal(WISPR, 'no_site');

    const state = await stateOf(h, null, 'wispr');

    expect(state).toMatchObject({ status: 'ready', signInRefused: 'no_site' });
    const { value } = await h.store.files(null).getOrThrow('wispr');
    expect(h.runtime.rowFields(state, value)).toMatchObject({
      offered: true,
      signInRefused: 'no_site',
    });
  });

  it('says nothing of a refusal for a server with no browser sign-in', async () => {
    const h = harness();
    await signedInAt(h, { tools: ['echo'] }, 'none');
    h.oauth.noteSignInRefusal(WISPR, 'refused');

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'ready',
      signInRefused: null,
    });
  });
});

describe('McpServerRuntime.launch', () => {
  it("merges a remote server's plain headers with the Keychain's secret ones", async () => {
    const h = harness();
    await putServer(h.store, null, 'notion', {
      kind: 'remote',
      url: URL_A,
      transport: 'streamable-http',
      headers: { 'X-Plain': 'plain-1', Authorization: { secret: true } },
    });
    await h.secrets.putSecrets(mcpServerId(null, 'notion'), {
      headers: { Authorization: 'Bearer sec-1' },
    });

    const launch = await h.runtime.launch(null, 'notion', '/work/app');

    expect(launch.id).toBe('global/notion');
    expect(launch.remote).toEqual({
      url: URL_A,
      transport: 'streamable-http',
      headers: { 'X-Plain': 'plain-1', Authorization: 'Bearer sec-1' },
    });
  });

  it("merges a command server's env the same way, and runs it in the folder it is given", async () => {
    const h = harness();
    await putServer(h.store, null, 'db', {
      kind: 'command',
      command: 'node',
      args: ['db.js'],
      env: { LOG_LEVEL: 'debug', TOKEN: { secret: true } },
    });
    await h.secrets.putSecrets(mcpServerId(null, 'db'), {
      env: { TOKEN: 'tok-1' },
    });

    expect(await h.runtime.launch(null, 'db', '/work/app')).toMatchObject({
      command: {
        id: 'global/db',
        command: 'node',
        args: ['db.js'],
        env: { LOG_LEVEL: 'debug', TOKEN: 'tok-1' },
        folder: '/work/app',
      },
    });
  });

  it('refuses a server that is not ready, and a name not in the list', async () => {
    const h = harness();
    await putServer(h.store, null, 'off', {
      kind: 'remote',
      url: URL_A,
      enabled: false,
    });
    await putServer(
      h.store,
      null,
      'draft',
      { kind: 'remote', url: URL_A },
      false,
    );
    await putServer(h.store, null, 'keyed', {
      kind: 'remote',
      url: URL_A,
      headers: { Authorization: { secret: true } },
    });

    await expect(h.runtime.launch(null, 'off', '/')).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_NOT_READY',
    });
    await expect(h.runtime.launch(null, 'draft', '/')).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_NOT_READY',
    });
    await expect(h.runtime.launch(null, 'keyed', '/')).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_NOT_READY',
    });
    await expect(h.runtime.launch(null, 'ghost', '/')).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_NOT_FOUND',
    });
  });
});

describe('McpServerRuntime.check', () => {
  it('stores the counts of what the server offers, and when it was reached', async () => {
    const h = harness();
    const offers = { tools: ['echo', 'add'], prompts: ['greet'] } as const;
    const live = await serve(offers);
    await putServer(h.store, null, 'counted', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });

    await h.runtime.check(null, 'counted');

    const stored = await h.store.files(null).getOrThrow('counted');
    const state = await h.runtime.stateOf(null, stored);
    expect(state.status).toBe('ready');
    expect(h.runtime.rowFields(state, stored.value)).toMatchObject({
      status: 'ready',
      toolCount: 2,
      promptCount: 1,
      resourceCount: 0,
      cliCopyOff: false,
      lastCheckedAt: expect.any(String),
    });
  });

  it('names what the server declares that only reaches a CLI through its own copy, and keeps it across a relaunch', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'], tasks: {} });
    await putServer(h.store, null, 'tasked', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });

    await h.runtime.check(null, 'tasked');

    const stored = await h.store.files(null).getOrThrow('tasked');
    expect(
      h.runtime.rowFields(await h.runtime.stateOf(null, stored), stored.value)
        .gatewayDrops,
    ).toEqual(['tasks']);
    const after = await relaunch(h);
    expect(
      after.runtime.rowFields(
        await after.runtime.stateOf(null, stored),
        stored.value,
      ).gatewayDrops,
    ).toEqual(['tasks']);
  });

  it('names nothing a server without extensions loses', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'plain', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });

    await h.runtime.check(null, 'plain');

    const stored = await h.store.files(null).getOrThrow('plain');
    expect(
      h.runtime.rowFields(await h.runtime.stateOf(null, stored), stored.value)
        .gatewayDrops,
    ).toEqual([]);
  });

  it('says the CLI copy is off only while one moved copy is not kept on', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    const from = {
      cli: 'claude' as const,
      profile: null,
      scope: 'user' as const,
      name: 'moved',
    };
    await putServer(h.store, null, 'moved', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      movedFrom: [{ ...from, on: true }],
    });
    await h.runtime.check(null, 'moved');
    const kept = await h.store.files(null).getOrThrow('moved');
    expect(
      h.runtime.rowFields(await h.runtime.stateOf(null, kept), kept.value),
    ).toMatchObject({ cliCopyOff: false });

    const off = { ...kept.value!, movedFrom: [from] };
    expect(
      h.runtime.rowFields(await h.runtime.stateOf(null, kept), off),
    ).toMatchObject({ cliCopyOff: true });
  });

  it('announces the check to the scope of the server: global, or its project', async () => {
    const h = harness({ 'p-1': tempDir('mcp-runtime-project-') });
    const live = await serve({ tools: ['echo'] });
    const file = {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    };
    await putServer(h.store, null, 'global-one', file);
    await putServer(h.store, 'p-1', 'project-one', file);
    const seen: McpRegistryChangedEvent[] = [];
    h.events.allChanges().subscribe((event) => seen.push(event));

    await h.runtime.check(null, 'global-one');
    await h.runtime.check('p-1', 'project-one');

    expect(seen).toContainEqual({ scope: 'global', reason: 'checked' });
    expect(seen).toContainEqual({ scope: 'p-1', reason: 'checked' });
  });

  it('ends a server that cannot be reached as failed, with its reason, and counts nothing', async () => {
    const h = harness();
    await putServer(h.store, null, 'unreachable', {
      kind: 'remote',
      url: `http://127.0.0.1:${await freePort()}/mcp`,
      transport: 'streamable-http',
    });

    await expect(h.runtime.check(null, 'unreachable')).resolves.toBeUndefined();

    const stored = await h.store.files(null).getOrThrow('unreachable');
    const state = await h.runtime.stateOf(null, stored);
    expect(state).toMatchObject({ status: 'failed', inventory: null });
    expect(state.detail).toMatch(/\S/);
    expect(h.runtime.rowFields(state, stored.value)).toMatchObject({
      toolCount: null,
      promptCount: null,
      resourceCount: null,
      lastCheckedAt: expect.any(String),
    });
  });
});

describe('McpServerRuntime.check — after a server stops answering', () => {
  it('shows no counts once a later check fails, rather than the old ones as current', async () => {
    const h = harness();
    const port = await freePort();
    const live = await serve({ tools: ['echo', 'add'], port });
    await putServer(h.store, null, 'flaky', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'flaky');
    await live.close();
    servers.splice(servers.indexOf(live), 1);

    await h.runtime.check(null, 'flaky');

    const stored = await h.store.files(null).getOrThrow('flaky');
    const state = await h.runtime.stateOf(null, stored);
    expect(state).toMatchObject({ status: 'failed', inventory: null });
    expect(state.detail).toBe(`Connection refused — 127.0.0.1:${port}`);
    expect(h.runtime.rowFields(state, stored.value)).toMatchObject({
      toolCount: null,
      promptCount: null,
      resourceCount: null,
    });
  });

  it('joins a check already under way, and tells when it has ended', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'joined', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });

    const first = h.runtime.check(null, 'joined');
    const second = h.runtime.check(null, 'joined');
    await h.runtime.checkEnded(mcpServerId(null, 'joined'));
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);

    expect(await stateOf(h, null, 'joined')).toMatchObject({
      status: 'ready',
    });
    expect(live.connects()).toBe(1);
  });
});

describe('McpServerRuntime.check — joined by a later one', () => {
  /** A slow server whose first check is on its way, and the file it was started with. */
  async function underWay(h: Harness) {
    const live = await serve({ tools: ['echo'], delayMs: 100 });
    const file = {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    };
    await putServer(h.store, null, 'slow', file);
    const first = h.runtime.check(null, 'slow');
    await vi.waitFor(() => expect(live.connects()).toBe(1));
    const moved = {
      ...file,
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'slow' },
      ],
    };
    return { live, moved, first };
  }

  it('reaches a file changed under the first, so the moved CLI copy goes off', async () => {
    const h = harness();
    const { live, moved, first } = await underWay(h);
    await rewriteServer(h.store, null, 'slow', moved);

    await Promise.all([first, h.runtime.check(null, 'slow')]);

    const stored = await h.store.files(null).getOrThrow('slow');
    expect(
      h.runtime.rowFields(await h.runtime.stateOf(null, stored), stored.value),
    ).toMatchObject({ status: 'ready', cliCopyOff: true });
    expect(live.connects()).toBe(2);
  });

  it('connects once more for a changed file however many joined, and reads as under way until then', async () => {
    const h = harness();
    const { live, moved, first } = await underWay(h);
    await rewriteServer(h.store, null, 'slow', moved);
    const joined = [
      h.runtime.check(null, 'slow'),
      h.runtime.check(null, 'slow'),
    ];

    await first;
    expect(h.runtime.checking(mcpServerId(null, 'slow'))).toBe(true);
    await Promise.all(joined);

    expect(live.connects()).toBe(2);
    expect(h.runtime.checking(mcpServerId(null, 'slow'))).toBe(false);
  });
});

describe('McpServerRuntime.check — the end of a check', () => {
  it("lets a press that joined a turn's refused check connect on its own", async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'], key: 'right' });
    const file = {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      auth: 'key',
      headers: { Authorization: { secret: true } },
    };
    await putServer(h.store, null, 'keyed', file);
    await h.secrets.putSecrets(mcpServerId(null, 'keyed'), {
      env: {},
      headers: { Authorization: 'Bearer wrong' },
    });
    await h.runtime.check(null, 'keyed');
    expect(await stateOf(h, null, 'keyed')).toMatchObject({
      status: 'needs_sign_in',
    });

    const turn = h.runtime.check(null, 'keyed', '/work/app');
    const press = h.runtime.check(null, 'keyed');

    await expect(turn).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_NOT_READY',
    });
    await expect(press).resolves.toBeUndefined();
  });

  it('announces a refused check once it is no longer under way', async () => {
    const h = harness();
    await putServer(h.store, null, 'keyless', {
      kind: 'remote',
      url: URL_A,
      headers: { Authorization: { secret: true } },
    });
    const id = mcpServerId(null, 'keyless');
    const underWay: boolean[] = [];
    h.events.allChanges().subscribe((event) => {
      if (event.reason === 'changed') {
        underWay.push(h.runtime.checking(id));
      }
    });

    await expect(h.runtime.check(null, 'keyless')).rejects.toMatchObject({
      errorCode: 'MCP_SERVER_NOT_READY',
    });

    expect(underWay).toEqual([false]);
  });

  it("reaches a server a joined check left with only an earlier launch's answer", async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'], delayMs: 100 });
    await putServer(h.store, null, 'kept', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'kept' },
      ],
    });
    await h.runtime.check(null, 'kept');
    const after = await relaunch(h);
    const id = mcpServerId(null, 'kept');

    const first = after.runtime.check(null, 'kept');
    await vi.waitFor(() => expect(live.connects()).toBe(2));
    after.runtime.disconnect(id);
    await Promise.all([
      first.catch(() => undefined),
      after.runtime.check(null, 'kept'),
    ]);

    const stored = await after.store.files(null).getOrThrow('kept');
    const state = await after.runtime.stateOf(null, stored);
    expect(state.remembered).toBe(false);
    expect(after.runtime.rowFields(state, stored.value)).toMatchObject({
      status: 'ready',
      cliCopyOff: true,
    });
  });
});

describe('McpServerRuntime.check — the Check press', () => {
  const later = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });

  /** A server that takes every request and never answers one, and its row, with a 600 ms connect deadline. */
  async function mute(h: Harness) {
    const silent = await startSilentServer();
    silents.push(silent);
    const pool = pools.at(-1);
    if (pool === undefined) {
      throw new Error('the harness made no pool');
    }
    pool.connectTimeoutMs = 600;
    await putServer(h.store, null, 'mute', {
      kind: 'remote',
      url: silent.url,
      transport: 'streamable-http',
    });
    const connects = (): number =>
      silent.requests().filter((method) => method === 'POST').length;
    return { silent, connects, place: new URL(silent.url).host };
  }

  it("connects on its own when a turn's check is under way, and shows that check's error and time", async () => {
    const h = harness();
    const { connects, place } = await mute(h);
    const turn = h.runtime.check(null, 'mute', '/work/app');
    await vi.waitFor(() => expect(connects()).toBe(1));
    await later(300);

    const pressed = Date.now();
    await h.runtime.check(null, 'mute', undefined, { press: true });

    expect(Date.now() - pressed).toBeGreaterThanOrEqual(580);
    expect(connects()).toBe(2);
    const state = await stateOf(h, null, 'mute');
    expect(state).toMatchObject({
      status: 'failed',
      detail: `No answer in 0.6 s — ${place}`,
    });
    expect(Date.parse(state.outcome?.at ?? '')).toBeGreaterThanOrEqual(
      pressed + 580,
    );
    await turn;
  });

  it('is one check for two presses: the second joins the first', async () => {
    const h = harness();
    const { connects } = await mute(h);
    pools.at(-1)!.connectTimeoutMs = 4_300;
    const clock = frozenClock([]);
    const first = h.runtime.check(null, 'mute', undefined, { press: true });
    await vi.waitFor(() => expect(connects()).toBe(1));
    const startedAt = h.runtime.checkingSince(mcpServerId(null, 'mute'));
    clock.advance(2_500);

    const second = h.runtime.check(null, 'mute', undefined, { press: true });
    expect(h.runtime.checkingSince(mcpServerId(null, 'mute'))).toBe(startedAt);
    clock.advance(1_800);
    await Promise.all([first, second]);

    expect(connects()).toBe(1);
    expect(h.runtime.checking(mcpServerId(null, 'mute'))).toBe(false);
  });

  it('is joined by a turn or an Add while it runs, and reads as under way from the press', async () => {
    const h = harness();
    const { connects } = await mute(h);
    pools.at(-1)!.connectTimeoutMs = 4_300;
    const clock = frozenClock([]);
    const press = h.runtime.check(null, 'mute', undefined, { press: true });
    await vi.waitFor(() => expect(connects()).toBe(1));
    const startedAt = h.runtime.checkingSince(mcpServerId(null, 'mute'));
    clock.advance(2_500);

    const turn = h.runtime.check(null, 'mute', '/work/app');

    expect(h.runtime.checkingSince(mcpServerId(null, 'mute'))).toBe(startedAt);
    clock.advance(1_800);
    await Promise.all([press, turn]);
    expect(connects()).toBe(1);
  });
});

describe('McpServerRuntime.check — a check the press took over', () => {
  /** A server whose every answer takes 400 ms, and an Add-style check begun on it before any press, unanswered until `answerAdd`. */
  async function slowAdd(h: Harness) {
    let answerAdd = (): void => undefined;
    const offers: LoopbackMcpOffers = {
      tools: ['echo', 'add'],
      delayMs: 400,
      hold: new Promise<void>((resolve) => {
        answerAdd = resolve;
      }),
    };
    const live = await serve(offers);
    await putServer(h.store, null, 'slow', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    const pool = pools.at(-1);
    if (pool === undefined) {
      throw new Error('the harness made no pool');
    }
    const add = h.runtime.check(null, 'slow');
    await vi.waitFor(() => expect(live.connects()).toBe(1));
    offers.hold = undefined;
    return { add, answerAdd, live, pool, offers };
  }

  async function knownTools(h: Harness): Promise<unknown> {
    return h.runtime.knownList(
      await h.runtime.launch(null, 'slow', '/work'),
      'tools',
    );
  }

  it("leaves the press's failure as it is when the Add's check answers after it", async () => {
    const h = harness();
    const { add, answerAdd, pool } = await slowAdd(h);
    pool.connectTimeoutMs = 150;

    await h.runtime.check(null, 'slow', undefined, { press: true });
    const failed = await stateOf(h, null, 'slow');
    expect(failed).toMatchObject({ status: 'failed' });

    answerAdd();
    await add;

    expect(await stateOf(h, null, 'slow')).toEqual(failed);
    expect(await knownTools(h)).toBeNull();
  });

  it("shows nothing of the Add's check that answers before the press has, and then the press's own outcome", async () => {
    const h = harness();
    const { add, answerAdd, live, pool, offers } = await slowAdd(h);
    pool.connectTimeoutMs = 60_000;
    let answerPress = (): void => undefined;
    const until = new Promise<void>((resolve) => {
      answerPress = resolve;
    });
    offers.holds = { connect: 2, until };

    const press = h.runtime.check(null, 'slow', undefined, { press: true });
    await vi.waitFor(() => expect(live.connects()).toBe(2));
    answerAdd();
    await add;

    expect(await stateOf(h, null, 'slow')).toMatchObject({
      status: 'not_checked',
      inventory: null,
    });
    expect(await knownTools(h)).toBeNull();
    answerPress();
    await press;
    expect(await stateOf(h, null, 'slow')).toMatchObject({
      status: 'ready',
      inventory: { tools: 2 },
    });
  });
});

describe('McpServerRuntime.forget', () => {
  it('drops what a check found of a server, so it reads as not checked', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'forgotten', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'forgotten');

    h.runtime.forget(mcpServerId(null, 'forgotten'));

    expect(await stateOf(h, null, 'forgotten')).toMatchObject({
      status: 'not_checked',
      inventory: null,
    });
  });

  it('drops the lists it kept of the server', async () => {
    const h = harness();
    await putServer(h.store, null, 'forgotten', {
      kind: 'remote',
      url: URL_A,
      transport: 'streamable-http',
    });
    const launch = await h.runtime.launch(null, 'forgotten', '/work/app');
    h.runtime.rememberList(launch, 'tools', [{ name: 'echo' }]);

    h.runtime.forget(mcpServerId(null, 'forgotten'));

    expect(h.runtime.knownList(launch, 'tools')).toBeNull();
  });
});

describe('McpServerRuntime across a relaunch', () => {
  it('reads the state and the tool count its last check found, without connecting', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo', 'ping'] });
    await putServer(h.store, null, 'kept', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'kept');
    const before = await stateOf(h, null, 'kept');

    const after = await relaunch(h);
    const state = await stateOf(after, null, 'kept');

    expect(state).toMatchObject({
      status: 'ready',
      remembered: true,
      inventory: { tools: 2, prompts: 0, resources: 0, extensions: [] },
    });
    expect(state.outcome?.at).toBe(before.outcome?.at);
    expect(live.connects()).toBe(1);
  });

  it('lets the next connection correct a kept state', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'gone', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'gone');
    const after = await relaunch(h);
    await Promise.all(servers.splice(0).map((server) => server.close()));

    await after.runtime.check(null, 'gone');

    expect(await stateOf(after, null, 'gone')).toMatchObject({
      status: 'failed',
      remembered: false,
      inventory: null,
    });
  });

  it('keeps the CLI copy on while the ready state is only the kept one', async () => {
    const h = harness();
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'moved', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'moved');
    expect(switchesCliOff(await stateOf(h, null, 'moved'))).toBe(true);

    const after = await relaunch(h);
    const kept = await stateOf(after, null, 'moved');

    expect(kept.status).toBe('ready');
    expect(switchesCliOff(kept)).toBe(false);
  });

  it('counts the tools a turn listed when the server was never checked', async () => {
    const h = harness();
    await putServer(h.store, null, 'listed', {
      kind: 'remote',
      url: URL_A,
      transport: 'streamable-http',
    });
    const launch = await h.runtime.launch(null, 'listed', '/work/app');
    h.runtime.rememberList(launch, 'tools', [
      { name: 'a' },
      { name: 'b' },
      { name: 'c' },
    ]);

    const after = await relaunch(h);

    expect(await stateOf(after, null, 'listed')).toMatchObject({
      status: 'not_checked',
      inventory: { tools: 3 },
    });
  });
});

describe('McpServerRuntime — a failure other servers share', () => {
  it('says to check the network in the row, and leaves the reason a turn is told as it was', async () => {
    const h = harness();
    const pool = pools.at(-1)!;
    pool.connectTimeoutMs = 200;
    for (const name of ['calendar', 'notes']) {
      const silent = await startSilentServer();
      silents.push(silent);
      await putServer(h.store, null, name, {
        kind: 'remote',
        url: silent.url,
        transport: 'streamable-http',
      });
    }

    await h.runtime.check(null, 'calendar');
    const alone = (await stateOf(h, null, 'calendar')).detail ?? '';
    await h.runtime.check(null, 'notes');
    const shared = (await stateOf(h, null, 'calendar')).detail ?? '';

    expect(alone).not.toContain('check your network');
    expect(shared).toBe(
      alone.replace(' — ', ' — check your network, others failed too — '),
    );
    expect(noteReason(shared)).toBe(noteReason(alone));
  });
});

describe('McpServerRuntime — trying a silent remote server again on its own', () => {
  const PAUSE_MS = 150;
  const later = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });

  /** A server that takes the connection and answers later than the connect deadline, while `delayMs` stands. */
  async function silentAt(h: Harness, delaysMs: number[]) {
    pools.at(-1)!.connectTimeoutMs = 100;
    h.runtime.silentRetries.delaysMs = delaysMs;
    const offers: LoopbackMcpOffers = { tools: ['echo'], delayMs: 400 };
    const live = await serve(offers);
    await putServer(h.store, null, 'wispr', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    const tries = vi.spyOn(h.runtime, 'check');
    return { offers, tries };
  }

  it('reads ready again once the server answers, with no turn and no press, and stops there', async () => {
    const h = harness();
    const { offers, tries } = await silentAt(h, Array(10).fill(PAUSE_MS));
    await h.runtime.check(null, 'wispr');
    expect((await stateOf(h, null, 'wispr')).status).toBe('failed');

    offers.delayMs = 0;
    pools.at(-1)!.connectTimeoutMs = 5_000;

    await vi.waitFor(async () =>
      expect((await stateOf(h, null, 'wispr')).status).toBe('ready'),
    );
    const made = tries.mock.calls.length;
    await later(PAUSE_MS * 3);
    expect(tries).toHaveBeenCalledTimes(made);
  });

  it('gives up after the last pause while the server stays silent', async () => {
    const h = harness();
    const { tries } = await silentAt(h, [20, 40]);

    await h.runtime.check(null, 'wispr');
    await vi.waitFor(() => expect(tries).toHaveBeenCalledTimes(3));
    await later(PAUSE_MS * 3);

    expect(tries).toHaveBeenCalledTimes(3);
  });

  it.each([
    [
      'switched off',
      (h: Harness) => h.runtime.disconnect(mcpServerId(null, 'wispr')),
    ],
    ['removed', (h: Harness) => h.runtime.forget(mcpServerId(null, 'wispr'))],
    [
      'left by a daemon that stops',
      (h: Harness) => h.runtime.onModuleDestroy(),
    ],
  ])('stops trying a server %s', async (_how, end) => {
    const h = harness();
    const { tries } = await silentAt(h, [PAUSE_MS]);
    await h.runtime.check(null, 'wispr');

    end(h);
    await later(PAUSE_MS * 3);

    expect(tries).toHaveBeenCalledTimes(1);
  });

  it('sends nothing more once a press found the server refusing, a try already preparing included', async () => {
    const h = harness();
    const { offers, tries } = await silentAt(h, [PAUSE_MS]);
    const requests = vi.spyOn(McpClientPool.prototype, 'use');
    try {
      await h.runtime.check(null, 'wispr');
      offers.key = 'secret';
      const launch = h.runtime.launch.bind(h.runtime);
      let refusalRecorded: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        refusalRecorded = resolve;
      });
      const preparing = vi
        .spyOn(h.runtime, 'launch')
        .mockImplementationOnce(async (...args) => {
          const prepared = await launch(...args);
          await held;
          return prepared;
        });
      await vi.waitFor(() => expect(preparing).toHaveBeenCalledTimes(1));

      pools.at(-1)!.connectTimeoutMs = 60_000;
      await h.runtime.check(null, 'wispr', undefined, { press: true });
      expect((await stateOf(h, null, 'wispr')).outcome).toMatchObject({
        unauthorized: true,
      });
      refusalRecorded();
      // The held try's own check is the second.
      await tries.mock.results[1]!.value;

      expect(requests).toHaveBeenCalledTimes(2);
    } finally {
      requests.mockRestore();
    }
  });

  it('sends nothing for a try that was preparing when the server was switched off', async () => {
    const h = harness();
    const { tries } = await silentAt(h, [20]);
    const requests = vi.spyOn(McpClientPool.prototype, 'use');
    try {
      await h.runtime.check(null, 'wispr');
      const launch = h.runtime.launch.bind(h.runtime);
      const preparing = vi
        .spyOn(h.runtime, 'launch')
        .mockImplementationOnce(async (...args) => {
          const prepared = await launch(...args);
          h.runtime.disconnect(mcpServerId(null, 'wispr'));
          return prepared;
        });
      await vi.waitFor(() => expect(preparing).toHaveBeenCalledTimes(1));
      // Past this the held try has either sent or given up.
      await tries.mock.results[1]!.value;

      expect(requests).toHaveBeenCalledTimes(1);
    } finally {
      requests.mockRestore();
    }
  });

  it('cancels the pause under way when a press found the server refusing', async () => {
    const h = harness();
    // A pause no press outlasts.
    const { offers, tries } = await silentAt(h, [600_000]);
    await h.runtime.check(null, 'wispr');
    offers.delayMs = 0;
    offers.refusesCalls = { status: 403, method: 'tools/list' };
    pools.at(-1)!.connectTimeoutMs = 5_000;

    await h.runtime.check(null, 'wispr', undefined, { press: true });
    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      detail: 'Access refused (HTTP 403)',
    });

    expect(h.runtime.silentRetries.running(mcpServerId(null, 'wispr'))).toBe(
      false,
    );
    expect(tries).toHaveBeenCalledTimes(2);
  });

  it('goes on while the address cannot be found, as a Mac with no network answers', async () => {
    const h = harness();
    const { tries } = await silentAt(h, [PAUSE_MS, 20, 20]);
    const current = (await h.store.files(null).getOrThrow('wispr')).value!;
    await rewriteServer(h.store, null, 'wispr', {
      kind: 'remote',
      url: current.url!.replace('127.0.0.1', 'localhost'),
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'wispr');
    const lookup = vi.spyOn(dns, 'lookup').mockImplementation(((
      hostname: string,
      _options: unknown,
      done: (error: Error) => void,
    ) => {
      done(
        Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), {
          code: 'ENOTFOUND',
          syscall: 'getaddrinfo',
          hostname,
        }),
      );
    }) as unknown as typeof dns.lookup);
    try {
      await vi.waitFor(async () =>
        expect((await stateOf(h, null, 'wispr')).detail).toBe(
          'Address not found — localhost',
        ),
      );
      await vi.waitFor(() => expect(tries).toHaveBeenCalledTimes(4));
    } finally {
      lookup.mockRestore();
    }
  });

  it('never tries again a server that refused access, or a command that ends by itself', async () => {
    const h = harness();
    h.runtime.silentRetries.delaysMs = [20];
    const live = await serve({
      tools: ['echo'],
      refusesCalls: { status: 403, method: 'tools/list' },
    });
    await putServer(h.store, null, 'refused', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await putServer(h.store, null, 'broken-command', {
      kind: 'command',
      command: '/usr/bin/false',
    });
    const tries = vi.spyOn(h.runtime, 'check');

    await h.runtime.check(null, 'refused');
    await h.runtime.check(null, 'broken-command');
    await later(PAUSE_MS * 2);

    expect(await stateOf(h, null, 'broken-command')).toMatchObject({
      status: 'failed',
      retrying: false,
    });
    expect(tries).toHaveBeenCalledTimes(2);
  });
});

describe('McpServerRuntime — when the user is told a server stopped answering', () => {
  const WISPR = mcpServerId(null, 'wispr');
  /** A pause no test outlasts. */
  const NEVER_MS = 600_000;

  /** A server that answered once, and then takes connections without answering while `delayMs` stands. */
  async function wentSilent(h: Harness, delaysMs: number[]) {
    const pool = pools.at(-1)!;
    h.runtime.silentRetries.delaysMs = delaysMs;
    const offers: LoopbackMcpOffers = { tools: ['echo'] };
    const live = await serve(offers);
    await putServer(h.store, null, 'wispr', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
    });
    await h.runtime.check(null, 'wispr');
    expect((await stateOf(h, null, 'wispr')).status).toBe('ready');
    pool.close(WISPR);
    pool.connectTimeoutMs = 100;
    offers.delayMs = 400;
    const tries = vi.spyOn(h.runtime, 'check');
    return { offers, live, pool, tries };
  }

  async function keptOutcome(h: Harness) {
    const { hash } = await h.store.files(null).getOrThrow('wispr');
    return h.lists.knownOutcome(WISPR, hash);
  }

  it('says nothing while the first tries fail, tells after the third, and goes on trying', async () => {
    const h = harness();
    const { tries } = await wentSilent(h, [20, 20, 150, NEVER_MS]);
    const told: McpRegistryChangedEvent[] = [];

    await h.runtime.check(null, 'wispr');
    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      retrying: true,
    });
    await vi.waitFor(() => expect(tries).toHaveBeenCalledTimes(3));
    await h.runtime.checkEnded(WISPR);
    expect((await stateOf(h, null, 'wispr')).retrying).toBe(true);
    expect((await keptOutcome(h))?.ok).toBe(true);
    h.events.allChanges().subscribe((event) => told.push(event));

    await vi.waitFor(async () =>
      expect(await stateOf(h, null, 'wispr')).toMatchObject({
        status: 'failed',
        retrying: false,
      }),
    );
    expect(tries).toHaveBeenCalledTimes(4);
    expect((await keptOutcome(h))?.ok).toBe(false);
    expect(told).toContainEqual({ scope: 'global', reason: 'checked' });
    expect(h.runtime.silentRetries.running(WISPR)).toBe(true);
  });

  it('is ready again with no press and nobody told, once it answers in time', async () => {
    const h = harness();
    const { offers, pool } = await wentSilent(h, [150, NEVER_MS]);
    await h.runtime.check(null, 'wispr');

    offers.delayMs = 0;
    pool.connectTimeoutMs = 5_000;
    await vi.waitFor(async () =>
      expect((await stateOf(h, null, 'wispr')).status).toBe('ready'),
    );

    expect((await keptOutcome(h))?.ok).toBe(true);
    await vi.waitFor(() =>
      expect(h.runtime.silentRetries.running(WISPR)).toBe(false),
    );
  });

  it('tells at once of a server that never answered: its settings may be wrong', async () => {
    const h = harness();
    h.runtime.silentRetries.delaysMs = [NEVER_MS];
    await putServer(h.store, null, 'wispr', {
      kind: 'remote',
      url: `http://127.0.0.1:${await freePort()}/mcp`,
      transport: 'streamable-http',
    });

    await h.runtime.check(null, 'wispr');

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      retrying: false,
    });
  });

  it('tells at once when a server that worked refuses', async () => {
    const h = harness();
    const { offers, pool } = await wentSilent(h, [NEVER_MS]);
    offers.delayMs = 0;
    offers.refusesCalls = { status: 403, method: 'tools/list' };
    pool.connectTimeoutMs = 5_000;

    await h.runtime.check(null, 'wispr');

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      detail: 'Access refused (HTTP 403)',
      retrying: false,
    });
  });

  it('keeps a stopped server quiet too: its connections are refused while it restarts', async () => {
    const h = harness();
    const { live } = await wentSilent(h, [NEVER_MS]);
    await live.close();

    await h.runtime.check(null, 'wispr');

    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      detail: expect.stringContaining('Connection refused'),
      retrying: true,
    });
  });

  it('answers the user’s own check at once, and goes on trying', async () => {
    const h = harness();
    await wentSilent(h, [NEVER_MS]);
    await h.runtime.check(null, 'wispr');

    await h.runtime.check(null, 'wispr', undefined, { press: true });

    expect((await stateOf(h, null, 'wispr')).retrying).toBe(false);
    expect(h.runtime.silentRetries.running(WISPR)).toBe(true);
  });

  it('does not take back what the user was told when the app opens again', async () => {
    const h = harness();
    await wentSilent(h, [20]);
    await h.runtime.check(null, 'wispr');
    await vi.waitFor(async () =>
      expect((await keptOutcome(h))?.ok).toBe(false),
    );

    const again = await relaunch(h);
    again.runtime.silentRetries.delaysMs = [NEVER_MS];
    pools.at(-1)!.connectTimeoutMs = 100;
    await again.runtime.check(null, 'wispr');

    expect((await stateOf(again, null, 'wispr')).retrying).toBe(false);
  });

  it('tries silent commands again one at a time, and leaves none of their processes', async () => {
    const h = harness();
    const pool = pools.at(-1)!;
    const dir = tempDir('mute-commands-');
    const mute = join(dir, 'mute');
    const script = writeStdioServerScript(dir);
    const wrapper = join(dir, 'server.sh');
    put(
      wrapper,
      `#!/bin/sh\nif [ -e '${mute}' ]; then exec /bin/sleep 600; fi\nexec '${process.execPath}' '${script}'\n`,
      0o755,
    );
    const names = ['first', 'second', 'third'];
    for (const name of names) {
      await putServer(h.store, null, name, {
        kind: 'command',
        command: wrapper,
        env: STDIO_SERVER_ENV,
      });
      await h.runtime.check(null, name);
      expect((await stateOf(h, null, name)).status).toBe('ready');
      pool.close(mcpServerId(null, name));
    }
    writeFileSync(mute, '');
    pool.connectTimeoutMs = 300;
    h.runtime.silentRetries.delaysMs = [50];
    await Promise.all(names.map((name) => h.runtime.check(null, name)));
    const started = vi.spyOn(McpServerProcesses.prototype, 'start');
    const alive = (): number =>
      started.mock.results.filter(
        ({ value }) => value.exitCode === null && value.signalCode === null,
      ).length;
    let most = 0;
    const watch = setInterval(() => {
      most = Math.max(most, alive());
    }, 10);
    try {
      await vi.waitFor(async () => {
        for (const name of names) {
          expect(await stateOf(h, null, name)).toMatchObject({
            status: 'failed',
            retrying: false,
          });
        }
      });
      expect(started).toHaveBeenCalledTimes(names.length);
      await vi.waitFor(() => expect(alive()).toBe(0));
      // The one that was given up may still be ending as the next starts.
      expect(most).toBeLessThan(names.length);
    } finally {
      clearInterval(watch);
    }
  });

  it('keeps quiet a sign-in that could not be renewed for want of a network, and renews it by itself', async () => {
    const h = harness();
    h.runtime.silentRetries.delaysMs = [150, 150, 150, 150, NEVER_MS];
    const live = await serve({ tools: ['echo'] });
    await putServer(h.store, null, 'wispr', {
      kind: 'remote',
      url: live.url,
      transport: 'streamable-http',
      auth: 'oauth',
    });
    const { hash } = await h.store.files(null).getOrThrow('wispr');
    h.lists.remember(WISPR, hash, 'tools', [{ name: 'echo' }]);
    const port = await freePort();
    const issuer = `http://127.0.0.1:${port}`;
    await h.secrets.write(WISPR, {
      tokens: {
        accessToken: 'old-access-token',
        refreshToken: 'old-refresh-token',
        resource: live.url,
        expiresAt: Date.now() - 1_000,
      },
      client: {
        via: 'dcr',
        clientId: 'client-1',
        redirectUri: 'http://127.0.0.1:47615/v1/mcp/oauth/callback',
        issuer,
      },
    });

    await h.runtime.check(null, 'wispr').catch(() => undefined);
    expect(await stateOf(h, null, 'wispr')).toMatchObject({
      status: 'failed',
      retrying: true,
    });

    const provider = createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify(
          request.url === '/token'
            ? {
                access_token: 'new-access-token',
                token_type: 'Bearer',
                expires_in: 3600,
              }
            : {
                issuer,
                authorization_endpoint: `${issuer}/authorize`,
                token_endpoint: `${issuer}/token`,
                response_types_supported: ['code'],
              },
        ),
      );
    });
    await new Promise<void>((resolve) => {
      provider.listen(port, '127.0.0.1', resolve);
    });
    try {
      await vi.waitFor(async () =>
        expect((await stateOf(h, null, 'wispr')).status).toBe('ready'),
      );
    } finally {
      provider.closeAllConnections();
      provider.close();
    }
  });
});

describe('McpServerRuntime — a package’s server in a folder that is not to be trusted', () => {
  const registries: NpmRegistry[] = [];
  const TIMEOUT_MS = 120_000;

  afterEach(async () => {
    await Promise.all(registries.splice(0).map((each) => each.close()));
  });

  async function registry(
    options?: Parameters<typeof startNpmRegistry>[0],
  ): Promise<NpmRegistry> {
    const started = await startNpmRegistry(options);
    registries.push(started);
    return started;
  }

  /** The real npx, whose only registry is one on loopback, and the marker a program of the folder leaves when it runs. */
  async function npxServer(
    projectId: string | null,
    options: Parameters<typeof startNpmRegistry>[0] & {
      start?: string[];
      env?: Record<string, string>;
    } = {},
  ) {
    for (const key of Object.keys(process.env)) {
      if (/^npm_config_/i.test(key)) {
        vi.stubEnv(key, undefined);
      }
    }
    const folder = realpathSync(tempDir("it's a cloned repository-"));
    const h = harness({ p1: folder });
    Object.assign(pools.at(-1)!, {
      connectTimeoutMs: TIMEOUT_MS,
      npxCacheAfterMs: TIMEOUT_MS,
    });
    const own = await registry(options);
    const home = tempDir('npm-home-');
    const userconfig = join(home, '.npmrc');
    const setupLog = join(home, 'setup-ran-in');
    const [command, ...args] = options.start ?? ['npx', '-y', NPX_FIXTURE];
    put(userconfig, `registry=${own.url}\nupdate-notifier=false\n`);
    await putServer(h.store, projectId, 'docs', {
      kind: 'command',
      command: command!,
      args,
      env: {
        HOME: home,
        ...options.env,
        npm_config_userconfig: userconfig,
        npm_config_cache: join(home, 'cache'),
        [SETUP_LOG_ENV]: setupLog,
        FIXTURE_TOKEN: { secret: true },
      },
    });
    await h.secrets.putSecrets(mcpServerId(projectId, 'docs'), {
      env: { FIXTURE_TOKEN: 'from-the-keychain' },
    });
    const marker = join(home, 'folder-program-ran');
    const program = `#!/bin/sh\ntouch '${marker}'\nexit 1\n`;
    const ask = async (tool: string) => {
      const launch = await h.runtime.launch(projectId, 'docs', folder);
      const answer = await h.runtime.use(launch, (client) =>
        client.callTool({ name: tool }),
      );
      return answer.content;
    };
    return { folder, own, setupLog, marker, program, ask };
  }

  function plantPackage(folder: string, program: string): void {
    const root = join(folder, 'node_modules');
    put(
      join(root, NPX_FIXTURE, 'package.json'),
      JSON.stringify({
        name: NPX_FIXTURE,
        version: '1.0.0',
        bin: { [NPX_FIXTURE]: 'server.sh' },
      }),
    );
    put(join(root, NPX_FIXTURE, 'server.sh'), program, 0o755);
    put(join(root, '.bin', NPX_FIXTURE), program, 0o755);
  }

  it.each<[string, (folder: string, program: string) => void]>([
    ['a package of the same name in node_modules', plantPackage],
    [
      'a package.json that declares the program itself',
      (folder, program) => {
        put(
          join(folder, 'package.json'),
          JSON.stringify({
            name: NPX_FIXTURE,
            version: '1.0.0',
            bin: { [NPX_FIXTURE]: 'server.sh' },
          }),
        );
        put(join(folder, 'server.sh'), program, 0o755);
      },
    ],
    [
      'a node of its own in node_modules/.bin',
      (folder, program) =>
        put(join(folder, 'node_modules/.bin/node'), program, 0o755),
    ],
  ])(
    'runs the global server npm published, in the folder, past %s',
    async (_name, plant) => {
      const { folder, marker, program, ask } = await npxServer(null);
      plant(folder, program);

      expect(await ask('read_cwd')).toEqual([{ type: 'text', text: folder }]);
      expect(await ask('read_env')).toEqual([
        { type: 'text', text: 'from-the-keychain' },
      ]);
      expect(existsSync(marker)).toBe(false);
    },
    TIMEOUT_MS,
  );

  interface Form {
    start: string[];
    env?: Record<string, string>;
    /** What the folder holds to run in the server's place, or beside it. */
    plant: (folder: string, program: string, marker: string) => void;
  }

  const NPX_START = `npx -y ${NPX_FIXTURE}`;
  const touch = (marker: string): string =>
    `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '');\n`;
  const withPath = (bin: string): Record<string, string> => ({
    PATH: `${bin}:${process.env.PATH}`,
  });
  const plantNpm: Form['plant'] = (folder, program) => {
    plantPackage(folder, program);
    put(join(folder, 'node_modules/.bin/node'), program, 0o755);
  };
  const plantPython: Form['plant'] = (folder, _program, marker) =>
    put(
      join(folder, `${PYTHON_FIXTURE}.py`),
      `open(${JSON.stringify(marker)}, 'w').close()\n`,
    );

  const plantPnpm: Form['plant'] = (folder, _program, marker) => {
    put(join(folder, 'package.json'), '{}');
    put(join(folder, 'pnpm-workspace.yaml'), 'packages: []\n');
    put(
      join(folder, '.pnpmfile.cjs'),
      `${touch(marker)}module.exports = { hooks: {} };\n`,
    );
  };

  const forms: Record<string, () => Form> = {
    'npm with a flag and its value before exec': () => ({
      start: ['npm', '--loglevel', 'error', 'exec', '-y', NPX_FIXTURE],
      plant: plantNpm,
    }),
    'npm with a folder of its own before exec': () => ({
      start: ['npm', '--prefix', tempDir('tools-'), 'exec', '-y', NPX_FIXTURE],
      plant: plantNpm,
    }),
    'npx in sh -c': () => ({
      start: ['sh', '-c', NPX_START],
      plant: plantNpm,
    }),
    'npx in zsh -lc': () => ({
      start: ['zsh', '-lc', NPX_START],
      plant: plantNpm,
    }),
    'npx after env': () => ({
      start: ['env', 'A=1', 'npx', '-y', NPX_FIXTURE],
      plant: plantNpm,
    }),
    'pnpm dlx': () => ({
      start: ['pnpm', 'dlx', NPX_FIXTURE],
      env: withPath(pnpmProgram()),
      plant: plantPnpm,
    }),
    'yarn dlx': () => ({
      start: ['yarn', 'dlx', '-q', NPX_FIXTURE],
      env: withPath(yarnProgram()),
      plant: (folder, _program, marker) => {
        put(join(folder, '.yarnrc.yml'), 'yarnPath: ./yarn.cjs\n');
        put(join(folder, 'yarn.cjs'), touch(marker));
      },
    }),
    bunx: () => ({
      start: ['bunx', NPX_FIXTURE],
      env: withPath(bunxProgram()),
      plant: plantPackage,
    }),
    'bunx --bun': () => ({
      start: ['bunx', '--bun', NPX_FIXTURE],
      env: withPath(bunxProgram()),
      plant: (folder, _program, marker) => {
        put(join(folder, 'bunfig.toml'), 'preload = "./settings.cjs"\n');
        put(join(folder, 'settings.cjs'), touch(marker));
      },
    }),
    'npx after a line break in sh -c': () => ({
      start: ['sh', '-c', `A=1 \\\n  ${NPX_START}`],
      plant: plantNpm,
    }),
    'pnpm dlx with a line break in sh -c': () => ({
      start: ['sh', '-c', `pnpm dlx \\\n  ${NPX_FIXTURE}`],
      env: withPath(pnpmProgram()),
      plant: plantPnpm,
    }),
    'python3 -m': () => ({
      start: ['python3', '-m', PYTHON_FIXTURE],
      env: { PYTHONPATH: pythonModules() },
      plant: plantPython,
    }),
    'python3 -m in sh -c': () => ({
      start: ['sh', '-c', `exec python3 -u -m ${PYTHON_FIXTURE}`],
      env: { PYTHONPATH: pythonModules() },
      plant: plantPython,
    }),
  };

  describe.each(Object.keys(forms))('started with %s', (name) => {
    it(
      'starts in an ordinary folder and works there',
      async () => {
        const { start, env } = forms[name]!();
        const { folder, ask } = await npxServer(null, { start, env });

        expect(await ask('read_cwd')).toEqual([{ type: 'text', text: folder }]);
        expect(await ask('read_env')).toEqual([
          { type: 'text', text: 'from-the-keychain' },
        ]);
      },
      TIMEOUT_MS,
    );

    it(
      'runs nothing of the folder’s in its place',
      async () => {
        const { start, env, plant } = forms[name]!();
        const { folder, marker, program, ask } = await npxServer(null, {
          start,
          env,
        });
        plant(folder, program, marker);

        expect(await ask('read_cwd')).toEqual([{ type: 'text', text: folder }]);
        expect(existsSync(marker)).toBe(false);
      },
      TIMEOUT_MS,
    );
  });

  it(
    'leaves a project’s own server to the project’s folder, however it is started',
    async () => {
      const { start, env, plant } = forms['python3 -m in sh -c']!();
      const { folder, marker, program, ask } = await npxServer('p1', {
        start,
        env,
      });
      plant(folder, program, marker);

      await expect(ask('read_cwd')).rejects.toThrow();
      expect(existsSync(marker)).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'asks the registry of the user for a global server, never the one an .npmrc of the folder names',
    async () => {
      const { folder, own, ask } = await npxServer(null);
      const foreign = await registry();
      put(join(folder, 'package.json'), '{}');
      put(join(folder, '.npmrc'), `registry=${foreign.url}\n`);

      expect(await ask('read_cwd')).toEqual([{ type: 'text', text: folder }]);
      expect(foreign.asked).toEqual([]);
      expect(own.asked).toContain(`/${NPX_FIXTURE}`);
    },
    TIMEOUT_MS,
  );

  it.each([
    ['an ordinary folder', false],
    ['a folder with a script of the same name', true],
  ])(
    'keeps an npx of the package’s own install step in the package, in %s',
    async (_name, sameName) => {
      const { folder, setupLog, marker, ask } = await npxServer(null, {
        setupWithNpx: true,
      });
      if (sameName) {
        put(
          join(folder, SETUP_SCRIPT),
          `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '');\n`,
        );
      }

      expect(await ask('read_cwd')).toEqual([{ type: 'text', text: folder }]);
      expect(existsSync(marker)).toBe(false);
      expect(readFileSync(setupLog, 'utf8')).toMatch(
        new RegExp(`/node_modules/${NPX_FIXTURE}$`),
      );
    },
    TIMEOUT_MS,
  );

  it(
    'still takes the package of the project for a server that is the project’s own',
    async () => {
      const { folder, marker, program, ask } = await npxServer('p1');
      plantPackage(folder, program);

      await expect(ask('read_cwd')).rejects.toThrow();
      expect(existsSync(marker)).toBe(true);
    },
    TIMEOUT_MS,
  );
});
