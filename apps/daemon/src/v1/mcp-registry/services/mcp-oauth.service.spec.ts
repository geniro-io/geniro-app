import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import {
  type FakeKeychain,
  fakeKeychain,
  keychainResult,
} from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AccountConnections } from '../../agents/services/account-connections.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  McpGatewayDirectory,
  type McpGatewayTurnQuery,
} from '../../agents/services/mcp-gateway-directory';
import type { KeychainCommandRunner } from '../../agents/utils/keychain-store';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import type { RunHomes } from '../../machines/services/run-homes.registry';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectsService } from '../../projects/services/projects.service';
import {
  type FakeOAuthServer,
  startFakeOAuthServer,
} from '../__tests__/fake-oauth-server';
import {
  putServer,
  rewriteServer,
  tempListsStore,
} from '../__tests__/mcp-registry-fixtures';
import type { McpSecretBundle } from '../mcp-registry.types';
import { McpClientPool } from './mcp-client-pool.service';
import { McpDiscoveryService } from './mcp-discovery.service';
import { McpGatewayService } from './mcp-gateway.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpRegistryService } from './mcp-registry.service';
import { McpRegistryEventBus } from './mcp-registry-events.bus';
import { McpSecretsService } from './mcp-secrets.service';
import { McpServerProcesses } from './mcp-server-processes.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import { McpServerStoreService } from './mcp-server-store.service';

/** The port Geniro listens on for this launch: its return address. */
const PORT = 47615;
const CALLBACK = `http://127.0.0.1:${PORT}/v1/mcp/oauth/callback`;
const CIMD_URL =
  'https://geniro-io.github.io/geniro-app/oauth/client-metadata.json';
const SIGN_IN_TTL_MS = 10 * 60_000;
const CIMD_DOCUMENT: unknown = JSON.parse(
  readFileSync(
    join(__dirname, '../../../../../../site/oauth/client-metadata.json'),
    'utf8',
  ),
);
const realFetch = globalThis.fetch;

/** Geniro's metadata document URL is answered by the fake, published or not. */
function serveCimdFrom(fake: FakeOAuthServer): void {
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) =>
    realFetch(
      String(input) === CIMD_URL
        ? `${fake.url}/oauth/client-metadata.json`
        : input,
      init,
    ),
  );
}

interface Harness {
  store: McpServerStoreService;
  keychain: FakeKeychain;
  pool: McpClientPool;
  oauth: McpOAuthService;
  registry: McpRegistryService;
  gateway: McpGatewayService;
  events: McpRegistryEventBus;
}

function harness(
  runnerOf: (keychain: FakeKeychain) => KeychainCommandRunner = (keychain) =>
    keychain.run,
): Harness {
  const projects = {
    get: (id: string) =>
      Promise.reject(
        new NotFoundException('PROJECT_NOT_FOUND', `No project ${id}`),
      ),
    mcpRegistryDisabled: () => Promise.resolve([]),
  } as unknown as ProjectsService;
  const store = new McpServerStoreService({
    root: tempDir('mcp-oauth-root-'),
  });
  const keychain = fakeKeychain();
  const secrets = new McpSecretsService(runnerOf(keychain));
  const events = new McpRegistryEventBus();
  const oauth = new McpOAuthService(store, secrets, events, {
    port: PORT,
  } as RuntimeInfo);
  const pool = new McpClientPool(
    new McpServerProcesses(),
    { idleMinutes: 60 } as AgentSessionRegistry,
    { version: 'test' } as RuntimeInfo,
  );
  const runtime = new McpServerRuntime(
    store,
    secrets,
    pool,
    projects,
    events,
    oauth,
    tempListsStore(),
  );
  runtime.onModuleInit();
  const discovery = new McpDiscoveryService(
    { all: () => new Map() } as unknown as AgentAdapterRegistry,
    { listAll: () => Promise.resolve([]) } as unknown as ProjectDao,
    store,
    { read: () => null } as unknown as AppSettingsSnapshotService,
  );
  const registry = new McpRegistryService(
    store,
    secrets,
    discovery,
    projects,
    events,
    new ProjectEventBus(),
    runtime,
    oauth,
    { offByAgent: () => [] } as unknown as AccountConnections,
  );
  const gateway = new McpGatewayService(
    new McpGatewayDirectory(),
    store,
    runtime,
    projects,
    discovery,
    { of: () => null } as unknown as RunHomes,
  );
  gateway.onModuleInit();
  return { store, keychain, pool, oauth, registry, gateway, events };
}

/** A harness whose Keychain refuses every write while `refuse` holds, keeping what it was asked to save. */
function fragileHarness(): {
  h: Harness;
  attempted: string[];
  refuse: (on: boolean) => void;
} {
  let refusing = false;
  const attempted: string[] = [];
  const h = harness((keychain) => (call) => {
    if (!refusing || call.args[0] !== '-i') {
      return keychain.run(call);
    }
    const line = call.stdin ?? '';
    const value = line.slice(line.indexOf(' -w ') + 4).trim();
    attempted.push(value);
    return Promise.resolve(
      keychainResult({
        code: 1,
        stderr: `security: unknown command "${value.slice(0, 100)}"\n`,
      }),
    );
  });
  return {
    h,
    attempted,
    refuse: (on) => {
      refusing = on;
    },
  };
}

interface StoredTokens {
  accessToken: string;
  refreshToken?: string;
  resource: string;
}

interface StoredBundle {
  tokens?: StoredTokens;
  client?: {
    via: string;
    clientId: string;
    redirectUri: string;
    issuer: string | null;
  };
}

function bundleOf(keychain: FakeKeychain, id: string): StoredBundle {
  const stored = keychain.items.get(`geniro.mcp|${id}`) ?? '';
  return JSON.parse(
    Buffer.from(stored, 'base64').toString('utf8'),
  ) as StoredBundle;
}

function tokensOf(h: Harness, id: string): StoredTokens {
  const tokens = bundleOf(h.keychain, id).tokens;
  if (tokens === undefined) {
    throw new Error(`no tokens stored for ${id}`);
  }
  return tokens;
}

/** The tokens the Keychain holds for a server, none when it holds no item for it. */
function storedTokens(h: Harness, id: string): StoredTokens | undefined {
  return h.keychain.items.has(`geniro.mcp|${id}`)
    ? bundleOf(h.keychain, id).tokens
    : undefined;
}

/** A remote server the registry holds approved, its sign-in still unknown. */
function putRemote(
  h: Harness,
  fake: FakeOAuthServer,
  name: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  return putServer(h.store, null, name, {
    kind: 'remote',
    url: fake.mcpUrl,
    transport: 'auto',
    auth: 'unknown',
    enabled: true,
    ...extra,
  });
}

async function startSignIn(
  h: Harness,
  name: string,
): Promise<{ signInId: string; authorizeUrl: string }> {
  const started = await h.oauth.start(null, name);
  if (started.signInId === null || started.authorizeUrl === null) {
    throw new Error(`no sign-in started for ${name}`);
  }
  return { signInId: started.signInId, authorizeUrl: started.authorizeUrl };
}

/** The browser's trip to the authorization server and back to Geniro's return address. */
async function approveInBrowser(
  authorizeUrl: string,
): Promise<{ code: string; state: string }> {
  const response = await fetch(authorizeUrl, { redirect: 'manual' });
  const location = new URL(response.headers.get('location') ?? '');
  await response.text();
  return {
    code: location.searchParams.get('code') ?? '',
    state: location.searchParams.get('state') ?? '',
  };
}

/**
 * A check of a server that cannot sign in refuses with the reason; the status
 * it leaves is read with get.
 */
async function checkMayRefuse(h: Harness, name: string): Promise<void> {
  const refusal = await h.registry.check(null, name).then(
    () => null,
    (error: unknown) => error,
  );
  if (refusal !== null) {
    expect(refusal).toBeInstanceOf(BadRequestException);
  }
}

async function signIn(h: Harness, name: string) {
  const { authorizeUrl } = await startSignIn(h, name);
  const { code, state } = await approveInBrowser(authorizeUrl);
  return h.oauth.complete({ state, code });
}

function turnOf(
  options: Partial<McpGatewayTurnQuery> = {},
): McpGatewayTurnQuery {
  return {
    runId: 'run-1',
    memberId: 'member-1',
    projectId: null,
    agent: 'claude',
    configDir: null,
    cwd: '/work/app',
    memberDisabled: [],
    readOnly: false,
    ...options,
  };
}

describe('McpOAuthService sign-in', () => {
  let fake: FakeOAuthServer;
  let h: Harness;

  beforeEach(async () => {
    fake = await startFakeOAuthServer();
    h = harness();
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    clearSecrets();
    h.pool.onApplicationShutdown();
    await fake.close();
  });

  it('signs in by dynamic registration: the tokens land in the Keychain and the server is ready', async () => {
    await putRemote(h, fake, 'remote-tools');

    const started = await h.oauth.start(null, 'remote-tools');

    expect(started.clientRequired).toBeNull();
    expect(started.redirectUri).toBe(CALLBACK);
    const authorize = new URL(started.authorizeUrl ?? '');
    expect(`${authorize.origin}${authorize.pathname}`).toBe(
      `${fake.url}/authorize`,
    );
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('resource')).toBe(fake.mcpUrl);
    expect(authorize.searchParams.get('redirect_uri')).toBe(CALLBACK);
    expect(
      authorize.searchParams.get('state')?.length ?? 0,
    ).toBeGreaterThanOrEqual(43);
    expect(fake.seen('/register')).toHaveLength(1);

    const { code, state } = await approveInBrowser(started.authorizeUrl ?? '');
    expect(await h.oauth.complete({ state, code })).toMatchObject({ ok: true });

    const bundle = bundleOf(h.keychain, 'global/remote-tools');
    expect(bundle.tokens?.resource).toBe(fake.mcpUrl);
    expect(bundle.client?.via).toBe('dcr');
    const tokens = tokensOf(h, 'global/remote-tools');
    const yaml = readFileSync(
      join(h.store.root, 'global', 'remote-tools.mcp.yaml'),
      'utf8',
    );
    expect(yaml).toContain('auth: oauth');
    expect(yaml).not.toContain(tokens.accessToken);
    expect(await h.store.files(null).get('remote-tools')).toMatchObject({
      state: 'approved',
    });

    const ready = await h.registry.check(null, 'remote-tools');
    expect(ready).toMatchObject({
      status: 'ready',
      signedIn: true,
      approval: 'approved',
    });
    expect(ready.toolCount ?? 0).toBeGreaterThan(0);
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'ready',
      signedIn: true,
    });
  });

  it("signs in with Geniro's metadata document before registering, where the server offers both and the document answers", async () => {
    await fake.close();
    fake = await startFakeOAuthServer({
      clientIdMetadata: true,
      clientMetadataDocument: CIMD_DOCUMENT,
    });
    serveCimdFrom(fake);
    await putRemote(h, fake, 'remote-tools');

    const started = await h.oauth.start(null, 'remote-tools');

    expect(fake.seen('/register')).toHaveLength(0);
    expect(
      new URL(started.authorizeUrl ?? '').searchParams.get('client_id'),
    ).toBe(CIMD_URL);
    const { code, state } = await approveInBrowser(started.authorizeUrl ?? '');
    expect(await h.oauth.complete({ state, code })).toMatchObject({ ok: true });
    expect(bundleOf(h.keychain, 'global/remote-tools').client?.via).toBe(
      'cimd',
    );
  });

  it('registers where the server offers both and the metadata document does not answer, so an unpublished document never blocks the sign-in', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({ clientIdMetadata: true });
    serveCimdFrom(fake);
    await putRemote(h, fake, 'remote-tools');

    const started = await h.oauth.start(null, 'remote-tools');

    expect(fake.seen('/oauth/client-metadata.json')).toHaveLength(1);
    expect(fake.seen('/register')).toHaveLength(1);
    expect(
      new URL(started.authorizeUrl ?? '').searchParams.get('client_id'),
    ).toMatch(/^dcr-/);
    const { code, state } = await approveInBrowser(started.authorizeUrl ?? '');
    expect(await h.oauth.complete({ state, code })).toMatchObject({ ok: true });
  });

  it('a server that fetches the metadata document refuses it while it is unpublished', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({
      registration: false,
      clientIdMetadata: true,
    });
    serveCimdFrom(fake);
    const authorize = new URL(`${fake.url}/authorize`);
    for (const [key, value] of Object.entries({
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: 'x'.repeat(43),
      client_id: CIMD_URL,
      redirect_uri: CALLBACK,
    })) {
      authorize.searchParams.set(key, value);
    }

    const response = await fetch(authorize, { redirect: 'manual' });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: 'invalid_client',
      error_description: expect.stringContaining('HTTP 404') as unknown,
    });
  });

  it('asks for a client id in the app, with no browser trip, when the server has no registration and the metadata document does not answer', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({
      registration: false,
      clientIdMetadata: true,
    });
    serveCimdFrom(fake);
    await putRemote(h, fake, 'remote-tools');

    const refused = await h.oauth.start(null, 'remote-tools');

    expect(refused).toMatchObject({
      signInId: null,
      authorizeUrl: null,
      redirectUri: CALLBACK,
    });
    expect(refused.clientRequired?.length ?? 0).toBeGreaterThan(0);
    expect(fake.seen('/oauth/client-metadata.json')).toHaveLength(1);
    expect(fake.seen('/authorize')).toHaveLength(0);
  });

  it("signs in with Geniro's metadata document where the server has no registration and the document answers, and chooses the client again on the next sign-in", async () => {
    await fake.close();
    fake = await startFakeOAuthServer({
      registration: false,
      clientIdMetadata: true,
      clientMetadataDocument: CIMD_DOCUMENT,
    });
    serveCimdFrom(fake);
    await putRemote(h, fake, 'remote-tools');

    const started = await h.oauth.start(null, 'remote-tools');

    expect(
      new URL(started.authorizeUrl ?? '').searchParams.get('client_id'),
    ).toBe(CIMD_URL);
    const { code, state } = await approveInBrowser(started.authorizeUrl ?? '');
    expect(code).not.toBe('');
    expect(await h.oauth.complete({ state, code })).toMatchObject({ ok: true });
    expect(bundleOf(h.keychain, 'global/remote-tools').client?.via).toBe(
      'cimd',
    );

    fake.options.clientMetadataDocument = null;
    expect(
      (await h.oauth.start(null, 'remote-tools')).clientRequired,
    ).not.toBeNull();

    fake.options.registration = true;
    const again = await h.oauth.start(null, 'remote-tools');
    expect(
      new URL(again.authorizeUrl ?? '').searchParams.get('client_id'),
    ).toMatch(/^dcr-/);
  });

  it('asks for a client id by hand when the server offers neither registration nor metadata, and uses the one entered', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({ registration: false });
    await putRemote(h, fake, 'remote-tools');

    const refused = await h.oauth.start(null, 'remote-tools');

    expect(refused.signInId).toBeNull();
    expect(refused.authorizeUrl).toBeNull();
    expect(refused.clientRequired?.length ?? 0).toBeGreaterThan(0);
    expect(refused.redirectUri).toBe(CALLBACK);

    await h.oauth.setManualClient(null, 'remote-tools', 'my-client', null);
    const started = await h.oauth.start(null, 'remote-tools');

    expect(started.signInId).not.toBeNull();
    expect(
      new URL(started.authorizeUrl ?? '').searchParams.get('client_id'),
    ).toBe('my-client');
    expect(fake.seen('/register')).toHaveLength(0);
  });

  it('keeps the authorization server a hand-entered client signed in with, and keeps that client after a sign-out', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({ registration: false });
    await putRemote(h, fake, 'remote-tools');
    await h.oauth.setManualClient(null, 'remote-tools', 'my-client', null);

    expect(await signIn(h, 'remote-tools')).toMatchObject({ ok: true });
    expect(bundleOf(h.keychain, 'global/remote-tools').client).toMatchObject({
      via: 'manual',
      clientId: 'my-client',
      issuer: fake.url,
    });

    await h.oauth.signOut(null, 'remote-tools');

    const after = bundleOf(h.keychain, 'global/remote-tools');
    expect(after.tokens).toBeUndefined();
    expect(after.client).toMatchObject({
      via: 'manual',
      clientId: 'my-client',
    });
  });

  it('never sends a hand-entered client or its secret to the server of a changed address: it registers there instead, and drops the old tokens', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({ registration: false });
    await putRemote(h, fake, 'remote-tools');
    await h.oauth.setManualClient(
      null,
      'remote-tools',
      'my-client',
      'my-client-secret',
    );
    expect(await signIn(h, 'remote-tools')).toMatchObject({ ok: true });
    const other = await startFakeOAuthServer();
    try {
      await rewriteServer(
        h.store,
        null,
        'remote-tools',
        {
          kind: 'remote',
          url: other.mcpUrl,
          transport: 'auto',
          auth: 'oauth',
          enabled: true,
        },
        true,
      );

      const started = await h.oauth.start(null, 'remote-tools');

      expect(other.seen('/register')).toHaveLength(1);
      expect(
        new URL(started.authorizeUrl ?? '').searchParams.get('client_id'),
      ).not.toBe('my-client');
      expect(
        other.requests.some(
          (request) =>
            request.body.includes('my-client') ||
            Object.values(request.params).includes('my-client') ||
            (request.authorization ?? '').startsWith('Basic '),
        ),
      ).toBe(false);
      expect(fake.seen('/revoke').length).toBeGreaterThan(0);
      expect(
        bundleOf(h.keychain, 'global/remote-tools').tokens,
      ).toBeUndefined();
    } finally {
      await other.close();
    }
  });

  it('an edit to the address revokes and drops the old sign-in at once', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const { hash } = await h.registry.get(null, 'remote-tools');

    await h.registry.edit(null, 'remote-tools', hash, {
      kind: 'remote',
      url: `${fake.url}/moved/mcp`,
      transport: 'auto',
      auth: 'oauth',
      enabled: true,
    });

    expect(fake.seen('/revoke').length).toBeGreaterThan(0);
    expect(bundleOf(h.keychain, 'global/remote-tools').tokens).toBeUndefined();
    expect(bundleOf(h.keychain, 'global/remote-tools').client).toBeDefined();
  });

  it('registers again when the stored client was registered for another return address', async () => {
    await putRemote(h, fake, 'remote-tools');
    expect(await signIn(h, 'remote-tools')).toMatchObject({ ok: true });
    const otherPort = new McpOAuthService(
      h.store,
      new McpSecretsService(h.keychain.run),
      new McpRegistryEventBus(),
      { port: PORT + 1 } as RuntimeInfo,
    );

    const started = await otherPort.start(null, 'remote-tools');

    expect(fake.seen('/register')).toHaveLength(2);
    expect(
      new URL(started.authorizeUrl ?? '').searchParams.get('redirect_uri'),
    ).toBe(`http://127.0.0.1:${PORT + 1}/v1/mcp/oauth/callback`);
  });

  it('refuses a second return with a state already spent', async () => {
    await putRemote(h, fake, 'remote-tools');
    const { authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);

    expect(await h.oauth.complete({ state, code })).toMatchObject({ ok: true });
    expect(await h.oauth.complete({ state, code })).toMatchObject({
      ok: false,
    });
  });

  it('says the provider refused the client secret after a sign-in it refused, until the client changes', async () => {
    await putRemote(h, fake, 'remote-tools', { auth: 'oauth' });
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    fake.options.clientRefused = true;

    expect(await h.oauth.complete({ state, code })).toEqual({
      ok: false,
      message:
        'remote-tools did not accept the sign-in. Return to Geniro to see why and try again.',
      server: { projectId: null, name: 'remote-tools' },
    });
    expect(h.oauth.status(signInId)).toMatchObject({
      state: 'failed',
      problem: 'client',
    });
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail:
        'The provider refused the client ID or secret — correct them and sign in again',
      signInProblem: 'client',
    });

    await h.oauth.setManualClient(
      null,
      'remote-tools',
      'my-client',
      'new-secret',
    );
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      detail: 'Not signed in',
      signInProblem: null,
    });
  });

  it('keeps the code and the client secret a provider repeats out of the reason it shows', async () => {
    await putRemote(h, fake, 'remote-tools', { auth: 'oauth' });
    await h.oauth.setManualClient(null, 'remote-tools', 'my-client', 'sec-12');
    vi.stubGlobal(
      'fetch',
      async (input: string | URL | Request, init?: RequestInit) => {
        if (!String(input).endsWith('/token')) {
          return realFetch(input, init);
        }
        const sent = String(init?.body);
        return Response.json(
          {
            error: 'invalid_grant',
            error_description: `refused sec-12, sent ${sent}`,
          },
          { status: 400 },
        );
      },
    );
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');

    await h.oauth.complete({
      state: new URL(authorizeUrl).searchParams.get('state') ?? '',
      code: 'code-77',
    });

    const { error } = h.oauth.status(signInId);
    expect(error).toContain('refused ‹MCP server secret redacted›, sent');
    expect(error).not.toContain('sec-12');
    expect(error).not.toContain('code-77');
  });

  it('a sign-in the Keychain cannot keep says so in plain words, quotes nothing security printed, and asks for no client ID', async () => {
    const { h: fragile, attempted, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools');
    const { signInId, authorizeUrl } = await startSignIn(
      fragile,
      'remote-tools',
    );
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    const warned = vi.spyOn(Logger.prototype, 'warn');

    const done = await fragile.oauth.complete({ state, code });

    expect(done).toEqual({
      ok: false,
      message:
        'Geniro could not save the sign-in to the macOS Keychain. Return to Geniro and sign in again.',
      server: { projectId: null, name: 'remote-tools' },
    });
    expect(fragile.oauth.status(signInId)).toEqual({
      signInId,
      state: 'failed',
      error: 'Geniro could not save the sign-in to the macOS Keychain.',
      problem: 'keychain',
    });
    expect(attempted).toHaveLength(1);
    const written = attempted[0] ?? '';
    const logged = warned.mock.calls
      .map((args) => String(args[0]))
      .find((line) => line.includes('could not save the sign-in'));
    warned.mockRestore();
    expect(logged).toBeDefined();
    expect(logged).toMatch(/could not save the sign-in of MCP server/);
    for (let start = 0; start + 8 <= written.length; start++) {
      const fragment = written.slice(start, start + 8);
      expect(done.message).not.toContain(fragment);
      expect(logged).not.toContain(fragment);
    }
    fragile.pool.onApplicationShutdown();
  });

  it('the server itself keeps saying the Keychain could not keep its sign-in, after the sign-in record is gone', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools', { auth: 'oauth' });
    const { signInId, authorizeUrl } = await startSignIn(
      fragile,
      'remote-tools',
    );
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    const published: unknown[] = [];
    const watching = fragile.events
      .allChanges()
      .subscribe((event) => published.push(event));
    await fragile.oauth.complete({ state, code });
    watching.unsubscribe();
    expect(published).toContainEqual({ scope: 'global', reason: 'changed' });
    vi.useFakeTimers({ toFake: ['Date'] });

    vi.setSystemTime(Date.now() + 2 * SIGN_IN_TTL_MS);

    expect(fragile.oauth.status(signInId).state).toBe('expired');
    expect(await fragile.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail: 'Geniro could not save the sign-in to the macOS Keychain.',
      signInProblem: 'keychain',
      signedIn: false,
    });
    fragile.pool.onApplicationShutdown();
  });

  it('forgets a Keychain failure once the server is signed out, forgotten or signed in, and never says it of a sign-in that still works', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools', { auth: 'oauth' });
    const failSignIn = async (): Promise<void> => {
      const { authorizeUrl } = await startSignIn(fragile, 'remote-tools');
      const { code, state } = await approveInBrowser(authorizeUrl);
      refuse(true);
      await fragile.oauth.complete({ state, code });
      refuse(false);
    };
    const row = () => fragile.registry.get(null, 'remote-tools');

    await failSignIn();
    expect(await row()).toMatchObject({ signInProblem: 'keychain' });
    await fragile.oauth.signOut(null, 'remote-tools');
    expect(await row()).toMatchObject({
      detail: 'Not signed in',
      signInProblem: null,
    });

    await failSignIn();
    expect(await row()).toMatchObject({ signInProblem: 'keychain' });
    fragile.oauth.forget('global/remote-tools');
    expect(await row()).toMatchObject({
      detail: 'Not signed in',
      signInProblem: null,
    });

    await failSignIn();
    expect(await row()).toMatchObject({ signInProblem: 'keychain' });
    expect(await signIn(fragile, 'remote-tools')).toMatchObject({ ok: true });
    expect(await row()).toMatchObject({ signedIn: true, signInProblem: null });

    await failSignIn();
    expect(await row()).toMatchObject({ signedIn: true, signInProblem: null });
    expect((await row()).status).not.toBe('needs_sign_in');
    fragile.pool.onApplicationShutdown();
  });

  it('says why a held sign-in stopped working, not a Keychain failure from while it still worked', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools', { auth: 'oauth' });
    fake.options.expiresIn = 1;
    expect(await signIn(fragile, 'remote-tools')).toMatchObject({ ok: true });
    fake.options.expiresIn = 3600;
    const { authorizeUrl } = await startSignIn(fragile, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    await fragile.oauth.complete({ state, code });
    refuse(false);
    fake.options.refreshRefused = true;

    await checkMayRefuse(fragile, 'remote-tools');

    const row = await fragile.registry.get(null, 'remote-tools');
    expect(row.status).toBe('needs_sign_in');
    expect(row.signInProblem).toBeNull();
    expect(row.detail).not.toBe(
      'Geniro could not save the sign-in to the macOS Keychain.',
    );
    fragile.pool.onApplicationShutdown();
  });

  it('drops a Keychain failure from while it was signed in once a changed address drops its tokens', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools', { auth: 'oauth' });
    expect(await signIn(fragile, 'remote-tools')).toMatchObject({ ok: true });
    const { authorizeUrl } = await startSignIn(fragile, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    await fragile.oauth.complete({ state, code });
    refuse(false);
    await rewriteServer(
      fragile.store,
      null,
      'remote-tools',
      {
        kind: 'remote',
        url: `${fake.url}/moved/mcp`,
        transport: 'auto',
        auth: 'oauth',
        enabled: true,
      },
      true,
    );

    await fragile.oauth.dropStaleTokens(null, 'remote-tools');

    expect(await fragile.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail: 'Not signed in',
      signInProblem: null,
    });
    fragile.pool.onApplicationShutdown();
  });

  it('says the Keychain could not keep a new sign-in of a server whose old one had already expired', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools', { auth: 'oauth' });
    fake.options.expiresIn = 1;
    expect(await signIn(fragile, 'remote-tools')).toMatchObject({ ok: true });
    fake.options.expiresIn = 3600;
    fake.options.refreshRefused = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 5_000);
    await checkMayRefuse(fragile, 'remote-tools');
    expect(await fragile.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail: 'The sign-in expired — sign in again',
    });
    vi.setSystemTime(Date.now() + 1_000);
    const { authorizeUrl } = await startSignIn(fragile, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    await fragile.oauth.complete({ state, code });
    refuse(false);
    vi.setSystemTime(Date.now() + 2 * SIGN_IN_TTL_MS);

    expect(await fragile.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail: 'Geniro could not save the sign-in to the macOS Keychain.',
      signInProblem: 'keychain',
    });
    fragile.pool.onApplicationShutdown();
  });

  it('a changed address forgets a Keychain failure from the old one, though no tokens were held', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools', { auth: 'oauth' });
    const { authorizeUrl } = await startSignIn(fragile, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    await fragile.oauth.complete({ state, code });
    refuse(false);
    const row = () => fragile.registry.get(null, 'remote-tools');
    const moveTo = (url: string) =>
      rewriteServer(
        fragile.store,
        null,
        'remote-tools',
        {
          kind: 'remote',
          url,
          transport: 'auto',
          auth: 'oauth',
          enabled: true,
        },
        true,
      );
    expect(await row()).toMatchObject({ signInProblem: 'keychain' });

    await moveTo(`${fake.url}/moved/mcp`);
    expect(await row()).toMatchObject({
      status: 'needs_sign_in',
      detail: 'Not signed in',
      signInProblem: null,
    });
    await fragile.oauth.dropStaleTokens(null, 'remote-tools');
    await moveTo(fake.mcpUrl);

    expect(await row()).toMatchObject({
      status: 'needs_sign_in',
      detail: 'Not signed in',
      signInProblem: null,
    });
    fragile.pool.onApplicationShutdown();
  });

  it('a renewal the Keychain cannot keep is said without any part of the tokens it tried to save', async () => {
    const { h: fragile, attempted, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(fragile, 'remote-tools');
    fake.options.expiresIn = 3600;
    refuse(true);

    await checkMayRefuse(fragile, 'remote-tools');
    const detail = (await fragile.registry.get(null, 'remote-tools')).detail;

    expect(attempted.length).toBeGreaterThan(0);
    expect(detail).toBe(
      'The sign-in could not be renewed: the MCP server secrets could not be saved to the Keychain (security exited with code 1)',
    );
    fragile.pool.onApplicationShutdown();
  });

  it('keeps the browser page plain when the sign-in was not finished there, and asks for a client ID only when the provider refused the client', async () => {
    await putRemote(h, fake, 'remote-tools');
    const denied = await startSignIn(h, 'remote-tools');
    const deniedState =
      new URL(denied.authorizeUrl).searchParams.get('state') ?? '';

    expect(
      await h.oauth.complete({
        state: deniedState,
        error: 'access_denied',
        error_description: 'The user said no',
      }),
    ).toMatchObject({
      ok: false,
      message:
        'The sign-in to remote-tools was not finished. Return to Geniro to see why and try again.',
    });
    expect(h.oauth.status(denied.signInId)).toEqual({
      signInId: denied.signInId,
      state: 'failed',
      error: 'The sign-in was not finished: The user said no',
      problem: null,
    });

    const refused = await startSignIn(h, 'remote-tools');
    await h.oauth.complete({
      state: new URL(refused.authorizeUrl).searchParams.get('state') ?? '',
      error: 'unauthorized_client',
    });
    expect(h.oauth.status(refused.signInId)).toMatchObject({
      state: 'failed',
      problem: 'client',
    });
  });

  it('keeps on the server row why a return with an error, or with no code, failed', async () => {
    await putRemote(h, fake, 'remote-tools', { auth: 'oauth' });
    const denied = await startSignIn(h, 'remote-tools');
    await h.oauth.complete({
      state: new URL(denied.authorizeUrl).searchParams.get('state') ?? '',
      error: 'access_denied',
      error_description: 'The user said no',
    });
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail: 'The sign-in was not finished: The user said no',
    });

    const empty = await startSignIn(h, 'remote-tools');
    await h.oauth.complete({
      state: new URL(empty.authorizeUrl).searchParams.get('state') ?? '',
    });
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail: 'The sign-in was not finished: no code came back',
    });
  });

  it('stops a return whose iss names another provider before the code is exchanged, and shows none of its text', async () => {
    await putRemote(h, fake, 'remote-tools', { auth: 'oauth' });
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    fake.forgetRequests();

    const done = await h.oauth.complete({
      state,
      code,
      iss: 'https://elsewhere.example',
      error: 'access_denied',
      error_description: 'Open https://elsewhere.example to continue',
    });

    expect(done).toMatchObject({ ok: false });
    expect(done.message).not.toContain('elsewhere');
    expect(h.oauth.status(signInId)).toMatchObject({
      state: 'failed',
      error:
        'The sign-in came back from a different provider than the one Geniro opened',
    });
    expect(fake.seen('/token')).toEqual([]);
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail:
        'The sign-in came back from a different provider than the one Geniro opened',
    });
  });

  it('stops a return with no iss from a provider that says it always sends one', async () => {
    fake.options.issSupported = true;
    await putRemote(h, fake, 'remote-tools');
    const { authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    fake.forgetRequests();

    expect(await h.oauth.complete({ state, code })).toMatchObject({
      ok: false,
    });
    expect(fake.seen('/token')).toEqual([]);
  });

  it('signs in when iss names the provider the sign-in began at', async () => {
    fake.options.issSupported = true;
    await putRemote(h, fake, 'remote-tools');
    const { authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);

    expect(
      await h.oauth.complete({ state, code, iss: fake.url }),
    ).toMatchObject({ ok: true });
  });

  it('registers itself as a native app, as its loopback return address makes it', async () => {
    await putRemote(h, fake, 'remote-tools');
    await startSignIn(h, 'remote-tools');

    const registration = fake.seen('/register')[0];
    expect(registration).toBeDefined();
    expect(JSON.parse(registration!.body)).toMatchObject({
      application_type: 'native',
      redirect_uris: [CALLBACK],
    });
  });

  it('refuses a return whose state was never issued', async () => {
    await putRemote(h, fake, 'remote-tools');
    await startSignIn(h, 'remote-tools');

    expect(
      await h.oauth.complete({ state: 'never-issued', code: 'some-code' }),
    ).toMatchObject({ ok: false });
  });

  it('expires a sign-in not finished within ten minutes, and refuses its state after that', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await putRemote(h, fake, 'remote-tools');
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');
    const state = new URL(authorizeUrl).searchParams.get('state') ?? '';
    expect(h.oauth.status(signInId).state).toBe('waiting');

    vi.setSystemTime(Date.now() + SIGN_IN_TTL_MS + 1_000);

    expect(h.oauth.status(signInId).state).toBe('expired');
    expect(await h.oauth.complete({ state, code: 'late-code' })).toMatchObject({
      ok: false,
    });
  });

  it('refuses the late return of a cancelled sign-in, so nothing is signed in', async () => {
    await putRemote(h, fake, 'remote-tools');
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);

    h.oauth.cancel(signInId);

    expect(h.oauth.status(signInId).state).toBe('expired');
    expect(await h.oauth.complete({ state, code })).toMatchObject({
      ok: false,
    });
    expect(fake.seen('/token')).toEqual([]);
    expect(h.keychain.items.has('geniro.mcp|global/remote-tools')).toBe(false);
  });

  it('renews a sign-in the provider revoked and checks again with the new token', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const first = tokensOf(h, 'global/remote-tools');
    await fetch(`${fake.url}/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: first.accessToken }).toString(),
    });

    expect(await h.registry.check(null, 'remote-tools')).toMatchObject({
      status: 'ready',
    });
    expect(tokensOf(h, 'global/remote-tools').accessToken).not.toBe(
      first.accessToken,
    );
  });

  it('says to sign in again, in plain words, when a revoked sign-in cannot be renewed', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const first = tokensOf(h, 'global/remote-tools');
    await fetch(`${fake.url}/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: first.accessToken }).toString(),
    });
    fake.options.refreshRefused = true;

    await checkMayRefuse(h, 'remote-tools');

    const server = await h.registry.get(null, 'remote-tools');
    expect(server).toMatchObject({ status: 'needs_sign_in' });
    expect(server.detail).toMatch(/sign in again/);
    expect(server.detail).not.toContain('{');
  });

  it('reports a sign-in as done once its return was accepted', async () => {
    await putRemote(h, fake, 'remote-tools');
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);

    await h.oauth.complete({ state, code });

    expect(h.oauth.status(signInId)).toEqual({
      signInId,
      state: 'done',
      error: null,
      problem: null,
    });
  });

  it('refreshes an access token that has run out before its next use, and keeps the rotated refresh token', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    const first = tokensOf(h, 'global/remote-tools');
    fake.options.expiresIn = 3600;
    fake.forgetRequests();

    expect(await h.registry.check(null, 'remote-tools')).toMatchObject({
      status: 'ready',
    });

    const refreshes = fake
      .seen('/token')
      .filter((request) => request.params.grant_type === 'refresh_token');
    expect(refreshes.length).toBeGreaterThan(0);
    expect(refreshes[0]?.params.refresh_token).toBe(first.refreshToken);
    const second = tokensOf(h, 'global/remote-tools');
    expect(second.accessToken).not.toBe(first.accessToken);
    expect(second.refreshToken).toEqual(expect.any(String));
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(
      fake
        .seen('/mcp')
        .some(
          (request) => request.authorization === `Bearer ${first.accessToken}`,
        ),
    ).toBe(false);
    expect(
      fake
        .seen('/mcp')
        .some(
          (request) => request.authorization === `Bearer ${second.accessToken}`,
        ),
    ).toBe(true);
  });

  it('keeps a token renewed after a 401 for the next use when the list is read before the server answers it', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    await h.registry.check(null, 'remote-tools');
    await fetch(`${fake.url}/revoke`, {
      method: 'POST',
      body: new URLSearchParams({
        token: tokensOf(h, 'global/remote-tools').accessToken,
      }),
    });
    const use = h.pool.use.bind(h.pool);
    const reads: string[] = [];
    vi.spyOn(h.pool, 'use').mockImplementation(async (...args) => {
      reads.push((await h.registry.get(null, 'remote-tools')).status);
      return use(...args);
    });

    expect(await h.registry.check(null, 'remote-tools')).toMatchObject({
      status: 'ready',
    });
    expect(reads).toEqual(['ready', 'failed']);
    const renewed = tokensOf(h, 'global/remote-tools').accessToken;
    fake.forgetRequests();
    await h.registry.check(null, 'remote-tools');

    expect(fake.seen('/token')).toHaveLength(0);
    expect(tokensOf(h, 'global/remote-tools').accessToken).toBe(renewed);
  });

  it('asks an OpenID provider for offline_access beside the scopes the server names, so the sign-in renews by itself after its access token ends', async () => {
    fake.options.resourceScopes = ['openid'];
    fake.options.offlineAccess = true;
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    const { authorizeUrl } = await startSignIn(h, 'remote-tools');

    expect(new URL(authorizeUrl).searchParams.get('scope')).toBe(
      'openid offline_access',
    );
    const registration = JSON.parse(
      fake.seen('/register')[0]?.body ?? '{}',
    ) as {
      scope?: string;
    };
    expect(registration.scope).toBe('openid offline_access');

    const { code, state } = await approveInBrowser(authorizeUrl);
    await h.oauth.complete({ state, code });
    const first = tokensOf(h, 'global/remote-tools');
    expect(first.refreshToken).toEqual(expect.any(String));
    fake.options.expiresIn = 3600;
    fake.forgetRequests();

    expect(await h.registry.check(null, 'remote-tools')).toMatchObject({
      status: 'ready',
    });
    expect(
      fake
        .seen('/token')
        .filter((request) => request.params.grant_type === 'refresh_token'),
    ).toHaveLength(1);
    expect(tokensOf(h, 'global/remote-tools').accessToken).not.toBe(
      first.accessToken,
    );
  });

  it('adds no offline_access where the authorization server does not list it, or where no scope is asked for', async () => {
    fake.options.resourceScopes = ['openid'];
    await putRemote(h, fake, 'listed-none');
    const plain = await startSignIn(h, 'listed-none');
    expect(new URL(plain.authorizeUrl).searchParams.get('scope')).toBe(
      'openid',
    );

    fake.options.resourceScopes = null;
    fake.options.offlineAccess = true;
    await putRemote(h, fake, 'asks-none');
    const bare = await startSignIn(h, 'asks-none');
    expect(new URL(bare.authorizeUrl).searchParams.has('scope')).toBe(false);
  });

  it('registers again once when the stored client was registered for other scopes, then reuses it', async () => {
    fake.options.resourceScopes = ['openid'];
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const before = bundleOf(h.keychain, 'global/remote-tools').client;

    fake.options.offlineAccess = true;
    const again = await signIn(h, 'remote-tools');
    expect(again.ok).toBe(true);
    const after = bundleOf(h.keychain, 'global/remote-tools').client;
    expect(after?.clientId).not.toBe(before?.clientId);
    expect(tokensOf(h, 'global/remote-tools').refreshToken).toEqual(
      expect.any(String),
    );

    fake.forgetRequests();
    await signIn(h, 'remote-tools');
    expect(fake.seen('/register')).toHaveLength(0);
    expect(bundleOf(h.keychain, 'global/remote-tools').client?.clientId).toBe(
      after?.clientId,
    );
  });

  it('a caller holding the bundle read before a renewal gets the renewed token, and the rotated-out refresh token is never sent again', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    fake.options.expiresIn = 3600;
    const stale = bundleOf(
      h.keychain,
      'global/remote-tools',
    ) as McpSecretBundle;
    const server = (await h.store.files(null).get('remote-tools'))?.value;
    if (server === null || server === undefined) {
      throw new Error('remote-tools is not stored');
    }
    fake.forgetRequests();

    const renewed = await h.oauth.accessToken(
      'global/remote-tools',
      server,
      stale,
    );
    const late = await h.oauth.accessToken(
      'global/remote-tools',
      server,
      stale,
    );

    expect(late).toBe(renewed);
    expect(
      fake
        .seen('/token')
        .filter((request) => request.params.grant_type === 'refresh_token'),
    ).toHaveLength(1);
    expect(await h.registry.check(null, 'remote-tools')).toMatchObject({
      status: 'ready',
    });
  });

  it('a sign-in started and not finished leaves the stored client and tokens as they were', async () => {
    fake.options.resourceScopes = ['openid'];
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const before = bundleOf(h.keychain, 'global/remote-tools');

    fake.options.offlineAccess = true;
    await startSignIn(h, 'remote-tools');

    expect(fake.seen('/register')).toHaveLength(2);
    expect(bundleOf(h.keychain, 'global/remote-tools')).toEqual(before);
  });

  it('a sign-out while a check renews the sign-in leaves nothing stored and revokes the late token', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    fake.options.expiresIn = 3600;
    fake.options.tokenDelayMs = 300;
    fake.forgetRequests();
    const check = checkMayRefuse(h, 'remote-tools');
    await vi.waitFor(() => {
      expect(fake.seen('/token')).toHaveLength(1);
    });

    await h.oauth.signOut(null, 'remote-tools');
    await check;

    expect(storedTokens(h, 'global/remote-tools')).toBeUndefined();
    expect(fake.liveRefreshTokens()).toBe(0);
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      signedIn: false,
    });
  });

  it('a sign-out while the code is exchanged stores nothing and revokes what the exchange got', async () => {
    await putRemote(h, fake, 'remote-tools');
    const { signInId, authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    fake.options.tokenDelayMs = 300;
    const completion = h.oauth.complete({ state, code });
    await vi.waitFor(() => {
      expect(fake.seen('/token')).toHaveLength(1);
    });

    await h.oauth.signOut(null, 'remote-tools');

    expect((await completion).ok).toBe(false);
    expect(h.oauth.status(signInId)).toMatchObject({ state: 'failed' });
    expect(storedTokens(h, 'global/remote-tools')).toBeUndefined();
    expect(fake.liveRefreshTokens()).toBe(0);
  });

  it('a sign-in begun before a sign-out exchanges no code when the browser comes back', async () => {
    await putRemote(h, fake, 'remote-tools');
    const { authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    await h.oauth.signOut(null, 'remote-tools');
    fake.forgetRequests();

    expect((await h.oauth.complete({ state, code })).ok).toBe(false);
    expect(fake.seen('/token')).toEqual([]);
    expect(storedTokens(h, 'global/remote-tools')).toBeUndefined();
  });

  it('a renewal that returns after a new sign-in keeps the new sign-in and revokes its own token', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    fake.options.expiresIn = 3600;
    const held = bundleOf(h.keychain, 'global/remote-tools') as McpSecretBundle;
    const server = (await h.store.files(null).get('remote-tools'))?.value;
    if (server === null || server === undefined) {
      throw new Error('remote-tools is not stored');
    }
    fake.options.tokenDelayMs = 500;
    fake.forgetRequests();
    const renewal = h.oauth.accessToken('global/remote-tools', server, held);
    await vi.waitFor(() => {
      expect(fake.seen('/token')).toHaveLength(1);
    });
    fake.options.tokenDelayMs = 0;
    await signIn(h, 'remote-tools');
    const signedIn = tokensOf(h, 'global/remote-tools');

    expect(await renewal).toBe(signedIn.accessToken);
    expect(tokensOf(h, 'global/remote-tools')).toEqual(signedIn);
    expect(fake.liveRefreshTokens()).toBe(1);
  });

  it.each([
    ['at once, nobody else waits for it', false, false, 0],
    ['at once, a turn waits for it too', false, true, 1],
    ['while the metadata was read, nobody else waits for it', true, false, 0],
    ['while the metadata was read, a turn waits for it too', true, true, 1],
  ])(
    'a press that ended before its renewal went out: %s',
    async (_, atMetadata, joined, refreshes) => {
      await putRemote(h, fake, 'remote-tools');
      fake.options.expiresIn = 1;
      await signIn(h, 'remote-tools');
      fake.options.expiresIn = 3600;
      const held = bundleOf(
        h.keychain,
        'global/remote-tools',
      ) as McpSecretBundle;
      const server = (await h.store.files(null).get('remote-tools'))?.value;
      if (server === null || server === undefined) {
        throw new Error('remote-tools is not stored');
      }
      fake.forgetRequests();
      const press = new AbortController();
      const metadata = Promise.withResolvers<void>();
      const asked = Promise.withResolvers<void>();
      const served = globalThis.fetch;
      vi.stubGlobal(
        'fetch',
        async (input: string | URL | Request, init?: RequestInit) => {
          const answer = await served(input, init);
          if (String(input).includes('/.well-known/')) {
            asked.resolve();
            await metadata.promise;
          }
          return answer;
        },
      );
      const reading = h.oauth.accessToken('global/remote-tools', server, held, {
        signal: press.signal,
      });
      if (atMetadata) {
        await asked.promise;
      }
      press.abort();
      const turn = joined
        ? h.oauth.accessToken('global/remote-tools', server, held)
        : null;
      metadata.resolve();

      await (joined
        ? expect(turn).resolves.toEqual(expect.any(String))
        : expect(reading).rejects.toMatchObject({ name: 'AbortError' }));
      await reading.catch(() => undefined);
      expect(fake.seen('/token')).toHaveLength(refreshes);
    },
  );

  it('a renewal from a bundle read before the tokens were dropped writes no tokens back', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    fake.options.expiresIn = 3600;
    const stale = bundleOf(
      h.keychain,
      'global/remote-tools',
    ) as McpSecretBundle;
    const server = (await h.store.files(null).get('remote-tools'))?.value;
    if (server === null || server === undefined) {
      throw new Error('remote-tools is not stored');
    }
    h.keychain.items.set(
      'geniro.mcp|global/remote-tools',
      Buffer.from(JSON.stringify({ client: stale.client }), 'utf8').toString(
        'base64',
      ),
    );
    fake.forgetRequests();

    await expect(
      h.oauth.accessToken('global/remote-tools', server, stale),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fake.seen('/token')).toEqual([]);
    expect(bundleOf(h.keychain, 'global/remote-tools').tokens).toBeUndefined();
  });

  it('a caller holding an older bundle sends no refresh once the newer sign-in could not be renewed', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    const oldest = bundleOf(
      h.keychain,
      'global/remote-tools',
    ) as McpSecretBundle;
    const server = (await h.store.files(null).get('remote-tools'))?.value;
    if (server === null || server === undefined) {
      throw new Error('remote-tools is not stored');
    }
    await h.oauth.accessToken('global/remote-tools', server, oldest);
    const renewed = bundleOf(
      h.keychain,
      'global/remote-tools',
    ) as McpSecretBundle;
    fake.options.refreshRefused = true;
    await expect(
      h.oauth.accessToken('global/remote-tools', server, renewed),
    ).rejects.toBeInstanceOf(BadRequestException);
    fake.forgetRequests();

    await expect(
      h.oauth.accessToken('global/remote-tools', server, oldest),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fake.seen('/token')).toEqual([]);
  });

  it('renews from the refresh token the Keychain holds when a caller holds one an earlier renewal already spent', async () => {
    await putRemote(h, fake, 'remote-tools');
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    const oldest = bundleOf(
      h.keychain,
      'global/remote-tools',
    ) as McpSecretBundle;
    const server = (await h.store.files(null).get('remote-tools'))?.value;
    if (server === null || server === undefined) {
      throw new Error('remote-tools is not stored');
    }
    await h.oauth.accessToken('global/remote-tools', server, oldest);
    const stored = tokensOf(h, 'global/remote-tools');
    fake.options.expiresIn = 3600;
    fake.forgetRequests();

    const token = await h.oauth.accessToken(
      'global/remote-tools',
      server,
      oldest,
    );

    const refreshes = fake
      .seen('/token')
      .filter((request) => request.params.grant_type === 'refresh_token');
    expect(refreshes.map((request) => request.params.refresh_token)).toEqual([
      stored.refreshToken,
    ]);
    expect(token).toBe(tokensOf(h, 'global/remote-tools').accessToken);
  });

  it('registers again a client stored before its scope was recorded', async () => {
    fake.options.resourceScopes = ['openid'];
    fake.options.offlineAccess = true;
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const bundle = bundleOf(h.keychain, 'global/remote-tools');
    const legacy = { ...bundle.client };
    delete (legacy as { scope?: string }).scope;
    h.keychain.items.set(
      'geniro.mcp|global/remote-tools',
      Buffer.from(
        JSON.stringify({ ...bundle, client: legacy }),
        'utf8',
      ).toString('base64'),
    );
    fake.forgetRequests();

    await signIn(h, 'remote-tools');

    expect(fake.seen('/register')).toHaveLength(1);
    expect(
      bundleOf(h.keychain, 'global/remote-tools').client?.clientId,
    ).not.toBe(legacy.clientId);
  });

  it('asks for offline_access once when the server file already names it', async () => {
    fake.options.offlineAccess = true;
    await putRemote(h, fake, 'remote-tools', {
      oauth: { scopes: ['openid', 'offline_access'] },
    });

    const { authorizeUrl } = await startSignIn(h, 'remote-tools');

    expect(new URL(authorizeUrl).searchParams.get('scope')).toBe(
      'openid offline_access',
    );
  });

  it('keeps a hand-entered client when offline_access is added to the scope', async () => {
    fake.options.registration = false;
    fake.options.resourceScopes = ['openid'];
    fake.options.offlineAccess = true;
    await putRemote(h, fake, 'remote-tools');
    await h.oauth.setManualClient(null, 'remote-tools', 'manual-client', null);

    await signIn(h, 'remote-tools');
    await signIn(h, 'remote-tools');

    expect(fake.seen('/register')).toHaveLength(0);
    expect(bundleOf(h.keychain, 'global/remote-tools').client?.clientId).toBe(
      'manual-client',
    );
  });

  it('a refused refresh leaves the server needs_sign_in, and the CLI copy it was moved from stays on', async () => {
    await putRemote(h, fake, 'remote-tools', {
      movedFrom: [
        { cli: 'claude', profile: null, scope: 'user', name: 'remote-tools' },
      ],
    });
    fake.options.expiresIn = 1;
    await signIn(h, 'remote-tools');
    fake.options.expiresIn = 3600;
    fake.options.refreshRefused = true;

    await checkMayRefuse(h, 'remote-tools');
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
    });
    expect(
      (await h.gateway.forTurn(turnOf({ agent: 'claude', configDir: null })))
        .cliOff,
    ).not.toContain('remote-tools');
  });

  it('signs out: the server is asked to revoke, the Keychain item is gone, and the server needs sign-in again', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');

    await h.oauth.signOut(null, 'remote-tools');

    expect(fake.seen('/revoke').length).toBeGreaterThan(0);
    expect(h.keychain.items.has('geniro.mcp|global/remote-tools')).toBe(false);
    await checkMayRefuse(h, 'remote-tools');
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      signedIn: false,
    });
  });

  it('forgets what a press was refused for at a new sign-in, a sign-out, a removal, a changed address and a client set by hand', async () => {
    await putRemote(h, fake, 'remote-tools');
    const id = 'global/remote-tools';
    const clears = async (work: () => unknown): Promise<void> => {
      h.oauth.noteSignInRefusal(id, 'refused');
      expect(h.oauth.signInRefusal(id)).toBe('refused');
      await work();
      expect(h.oauth.signInRefusal(id)).toBeNull();
    };

    await clears(() => signIn(h, 'remote-tools'));
    await clears(() => h.oauth.signOut(null, 'remote-tools'));
    await clears(() => h.oauth.forget(id));
    await signIn(h, 'remote-tools');
    await rewriteServer(
      h.store,
      null,
      'remote-tools',
      {
        kind: 'remote',
        url: `${fake.url}/moved/mcp`,
        transport: 'auto',
        auth: 'oauth',
        enabled: true,
      },
      true,
    );
    await clears(() => h.oauth.dropStaleTokens(null, 'remote-tools'));
    await clears(() =>
      h.oauth.setManualClient(null, 'remote-tools', 'client-by-hand', null),
    );
  });

  it('tells the open pages when a refusal is marked or cleared, and only then', () => {
    const told: string[] = [];
    const heard = h.events
      .allChanges()
      .subscribe(({ reason }) => told.push(reason));

    h.oauth.noteSignInRefusal('global/remote-tools', 'refused');
    h.oauth.noteSignInRefusal('global/remote-tools', 'refused');
    h.oauth.noteSignInRefusal('global/remote-tools', null);
    h.oauth.noteSignInRefusal('global/remote-tools', null);

    expect(told).toEqual(['checked', 'checked']);
    heard.unsubscribe();
  });

  it('a changed server address needs a new sign-in, and no request carries the old token to it', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const oldAccess = tokensOf(h, 'global/remote-tools').accessToken;
    await rewriteServer(
      h.store,
      null,
      'remote-tools',
      {
        kind: 'remote',
        url: `${fake.url}/moved/mcp`,
        transport: 'auto',
        auth: 'oauth',
        enabled: true,
      },
      true,
    );
    fake.forgetRequests();

    await checkMayRefuse(h, 'remote-tools');
    const row = await h.registry.get(null, 'remote-tools');

    expect(row.status).toBe('needs_sign_in');
    expect(row.detail).toMatch(/address|url/i);
    expect(
      fake.requests.some(
        (request) => request.authorization === `Bearer ${oldAccess}`,
      ),
    ).toBe(false);
  });

  it('a server of unknown sign-in that answers 401 is rewritten as OAuth and stays approved', async () => {
    await putRemote(h, fake, 'probe');

    expect(await h.registry.check(null, 'probe')).toMatchObject({
      status: 'needs_sign_in',
      approval: 'approved',
    });
    expect(await h.store.files(null).get('probe')).toMatchObject({
      state: 'approved',
      value: { auth: 'oauth' },
    });
  });

  it('offers a sign-in for a server set to keys whose 401 names its own OAuth sign-in, and keeps it on OAuth once signed in', async () => {
    await putRemote(h, fake, 'datadog', {
      auth: 'key',
      headers: { 'X-Datadog-MCP-Toolsets': { secret: true } },
    });
    await new McpSecretsService(h.keychain.run).putSecrets('global/datadog', {
      headers: { 'X-Datadog-MCP-Toolsets': 'core' },
    });
    await checkMayRefuse(h, 'datadog');

    expect(await h.registry.get(null, 'datadog')).toMatchObject({
      status: 'needs_sign_in',
      signIn: 'oauth',
      detail: 'Not signed in',
    });

    expect(await signIn(h, 'datadog')).toMatchObject({ ok: true });

    expect(await h.store.files(null).get('datadog')).toMatchObject({
      state: 'approved',
      value: { auth: 'oauth' },
    });
    expect(await h.registry.check(null, 'datadog')).toMatchObject({
      status: 'ready',
    });
  });

  it('keeps saying the Keychain could not keep the sign-in of a server set to keys that offers its own', async () => {
    const { h: fragile, refuse } = fragileHarness();
    await putRemote(fragile, fake, 'datadog', {
      auth: 'key',
      headers: { 'X-Datadog-MCP-Toolsets': { secret: true } },
    });
    await new McpSecretsService(fragile.keychain.run).putSecrets(
      'global/datadog',
      { headers: { 'X-Datadog-MCP-Toolsets': 'core' } },
    );
    await checkMayRefuse(fragile, 'datadog');
    const { authorizeUrl } = await startSignIn(fragile, 'datadog');
    const { code, state } = await approveInBrowser(authorizeUrl);
    refuse(true);
    await fragile.oauth.complete({ state, code });
    refuse(false);

    expect(await fragile.registry.get(null, 'datadog')).toMatchObject({
      status: 'needs_sign_in',
      signIn: 'oauth',
      detail: 'Geniro could not save the sign-in to the macOS Keychain.',
      signInProblem: 'keychain',
    });
    fragile.pool.onApplicationShutdown();
  });

  it('refuses to start a sign-in for a server set to keys that offers no OAuth sign-in', async () => {
    const keysOnly = await startFakeOAuthServer({ protectedResource: false });
    try {
      await putRemote(h, keysOnly, 'keyed', {
        auth: 'key',
        headers: { 'X-Api-Key': { secret: true } },
      });

      await expect(h.oauth.start(null, 'keyed')).rejects.toMatchObject({
        message: 'keyed does not sign in with OAuth',
      });
    } finally {
      await keysOnly.close();
    }
  });

  it('registers the access and refresh tokens it stores for redaction', async () => {
    await putRemote(h, fake, 'remote-tools');
    await signIn(h, 'remote-tools');
    const tokens = tokensOf(h, 'global/remote-tools');
    expect(tokens.refreshToken).toEqual(expect.any(String));
    const line = `request Authorization: Bearer ${tokens.accessToken} refresh ${tokens.refreshToken}`;

    const masked = redactSecrets(line);

    expect(masked).not.toContain(tokens.accessToken);
    expect(masked).not.toContain(tokens.refreshToken ?? '');
  });
});
