import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BadRequestException, NotFoundException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import {
  type FakeKeychain,
  fakeKeychain,
} from '../../agents/__tests__/fake-keychain';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  McpGatewayDirectory,
  type McpGatewayTurnQuery,
} from '../../agents/services/mcp-gateway-directory';
import type { AppSettingsSnapshotService } from '../../app-settings/services/app-settings-snapshot.service';
import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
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
}

function harness(): Harness {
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
  const secrets = new McpSecretsService(keychain.run);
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
  );
  const gateway = new McpGatewayService(
    new McpGatewayDirectory(),
    store,
    runtime,
    projects,
    discovery,
  );
  gateway.onModuleInit();
  return { store, keychain, pool, oauth, registry, gateway };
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

  it('registers where the server offers both registration and the metadata document, so an unpublished document never blocks the sign-in', async () => {
    await fake.close();
    fake = await startFakeOAuthServer({ clientIdMetadata: true });
    serveCimdFrom(fake);
    await putRemote(h, fake, 'remote-tools');

    const started = await h.oauth.start(null, 'remote-tools');

    expect(fake.seen('/register')).toHaveLength(1);
    expect(
      new URL(started.authorizeUrl ?? '').searchParams.get('client_id'),
    ).toMatch(/^dcr-/);
    const { code, state } = await approveInBrowser(started.authorizeUrl ?? '');
    expect(await h.oauth.complete({ state, code })).toMatchObject({ ok: true });
    expect(fake.seen('/oauth/client-metadata.json')).toHaveLength(0);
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
    const { authorizeUrl } = await startSignIn(h, 'remote-tools');
    const { code, state } = await approveInBrowser(authorizeUrl);
    fake.options.clientRefused = true;

    expect(await h.oauth.complete({ state, code })).toMatchObject({
      ok: false,
    });
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      status: 'needs_sign_in',
      detail:
        'The provider refused the client ID or secret — correct them and sign in again',
    });

    await h.oauth.setManualClient(
      null,
      'remote-tools',
      'my-client',
      'new-secret',
    );
    expect(await h.registry.get(null, 'remote-tools')).toMatchObject({
      detail: 'Not signed in yet',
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
    expect(bundleOf(h.keychain, 'global/remote-tools').tokens).toBeUndefined();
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

    expect(h.oauth.status(signInId).state).toBe('done');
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
