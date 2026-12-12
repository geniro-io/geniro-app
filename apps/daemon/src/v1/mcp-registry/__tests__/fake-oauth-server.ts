import { createHash, randomBytes } from 'node:crypto';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  request as httpRequest,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from './loopback-mcp-server';

export interface FakeOAuthOptions {
  /** Advertise dynamic client registration; POST /register answers 404 when off. */
  registration: boolean;
  /** Advertise client ID metadata documents; /authorize then fetches a URL client id as Linear does. */
  clientIdMetadata: boolean;
  /** What GET /oauth/client-metadata.json serves; null answers 404, as an unpublished document does. */
  clientMetadataDocument: unknown;
  /** Lifetime of the access tokens issued from now on, in seconds. */
  expiresIn: number;
  /** Answer invalid_grant to every refresh. */
  refreshRefused: boolean;
  /** Answer invalid_client to every code exchange, as a provider does for a wrong client secret. */
  clientRefused: boolean;
  /** The tools the protected MCP server offers. */
  tools: readonly string[];
  /** Publish the protected-resource metadata and name it in a 401; off, the endpoint takes keys only and answers its well-known paths 404. */
  protectedResource: boolean;
  /** The scopes the protected-resource metadata names; null names none. */
  resourceScopes: readonly string[] | null;
  /**
   * An OpenID provider, as Vercel's is: the authorization server lists
   * `offline_access`, issues a refresh token only for a grant that asked for
   * it, and refuses a scope a registered client was not registered for.
   */
  offlineAccess: boolean;
  /** How long /token holds an answer it has already decided, as a slow provider does. */
  tokenDelayMs: number;
  /** Advertise RFC 9207: every authorization response names its issuer in `iss`. */
  issSupported: boolean;
}

export interface FakeRequest {
  method: string;
  path: string;
  authorization: string | undefined;
  /** Query and form parameters of the request. */
  params: Record<string, string>;
  body: string;
}

export interface FakeOAuthServer {
  /** The origin of the authorization server and the protected resource. */
  url: string;
  /** The protected MCP endpoint, the resource a token is bound to. */
  mcpUrl: string;
  /** Read and changed by a test between its steps. */
  options: FakeOAuthOptions;
  /** Every request received, in order. */
  requests: FakeRequest[];
  seen(path: string): FakeRequest[];
  /** Refresh tokens issued and neither spent nor revoked. */
  liveRefreshTokens(): number;
  forgetRequests(): void;
  close(): Promise<void>;
}

interface Grant {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
}

interface Answer {
  status: number;
  body: unknown;
}

interface Issued {
  clientId: string;
  expiresAt: number | null;
  revoked: boolean;
}

const DEFAULT_OPTIONS: FakeOAuthOptions = {
  registration: true,
  clientIdMetadata: false,
  clientMetadataDocument: null,
  expiresIn: 3600,
  refreshRefused: false,
  clientRefused: false,
  tools: ['echo', 'add', 'ping'],
  protectedResource: true,
  resourceScopes: null,
  offlineAccess: false,
  tokenDelayMs: 0,
  issSupported: false,
};

/**
 * One node:http server on 127.0.0.1 that is both the protected MCP endpoint
 * (/mcp, proxied to a loopback MCP server for a bearer token it issued and has
 * not revoked or let expire) and the authorization server that issued the
 * token: discovery metadata, /authorize with PKCE S256, /token with rotation,
 * /register, /revoke. Every request is recorded, so a test can see where a
 * token was sent.
 */
export async function startFakeOAuthServer(
  overrides: Partial<FakeOAuthOptions> = {},
): Promise<FakeOAuthServer> {
  const options: FakeOAuthOptions = { ...DEFAULT_OPTIONS, ...overrides };
  const mcp: LoopbackMcpServer = await startLoopbackMcpServer({
    tools: options.tools,
  });
  const mcpPort = Number(new URL(mcp.url).port);
  const grants = new Map<string, Grant>();
  const accessTokens = new Map<string, Issued>();
  const refreshTokens = new Map<string, Issued>();
  const clients = new Map<string, string[]>();
  const clientScopes = new Map<string, string>();
  const requests: FakeRequest[] = [];
  let base = '';

  const http = createServer((request, response) => {
    void route(request, response).catch((error: unknown) => {
      response.writeHead(500).end(String(error));
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;

  async function route(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const url = new URL(request.url ?? '/', base);
    const method = request.method ?? 'GET';
    const authorization = request.headers.authorization;
    if (url.pathname === '/mcp') {
      requests.push({
        method,
        path: '/mcp',
        authorization,
        params: {},
        body: '',
      });
      proxyMcp(request, response, authorization);
      return;
    }
    const body = method === 'POST' ? await bodyText(request) : '';
    const form = isForm(request.headers) ? new URLSearchParams(body) : null;
    const params = {
      ...Object.fromEntries(url.searchParams),
      ...(form === null ? {} : Object.fromEntries(form)),
    };
    requests.push({ method, path: url.pathname, authorization, params, body });

    if (
      options.protectedResource &&
      (url.pathname === '/.well-known/oauth-protected-resource' ||
        url.pathname === '/.well-known/oauth-protected-resource/mcp')
    ) {
      return sendJson(response, 200, {
        resource: `${base}/mcp`,
        authorization_servers: [base],
        ...(options.resourceScopes === null
          ? {}
          : { scopes_supported: options.resourceScopes }),
      });
    }
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return sendJson(response, 200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        ...(options.registration
          ? { registration_endpoint: `${base}/register` }
          : {}),
        revocation_endpoint: `${base}/revoke`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        client_id_metadata_document_supported: options.clientIdMetadata,
        ...(options.issSupported
          ? { authorization_response_iss_parameter_supported: true }
          : {}),
        ...(options.offlineAccess
          ? { scopes_supported: ['openid', 'offline_access'] }
          : {}),
      });
    }
    if (url.pathname === '/oauth/client-metadata.json' && method === 'GET') {
      return options.clientMetadataDocument === null
        ? sendJson(response, 404, { error: 'not_found' })
        : sendJson(response, 200, options.clientMetadataDocument);
    }
    if (url.pathname === '/authorize' && method === 'GET') {
      return authorize(url, response);
    }
    if (url.pathname === '/register' && method === 'POST') {
      return register(body, response);
    }
    if (url.pathname === '/token' && method === 'POST') {
      const answered = token(form ?? new URLSearchParams());
      if (options.tokenDelayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, options.tokenDelayMs);
        });
      }
      return sendJson(response, answered.status, answered.body);
    }
    if (url.pathname === '/revoke' && method === 'POST') {
      return revoke(form ?? new URLSearchParams(), response);
    }
    sendJson(response, 404, { error: 'not_found' });
  }

  async function authorize(url: URL, response: ServerResponse): Promise<void> {
    const clientId = url.searchParams.get('client_id');
    const redirectUri = url.searchParams.get('redirect_uri');
    const codeChallenge = url.searchParams.get('code_challenge');
    if (
      url.searchParams.get('response_type') !== 'code' ||
      url.searchParams.get('code_challenge_method') !== 'S256' ||
      clientId === null ||
      redirectUri === null ||
      codeChallenge === null
    ) {
      return sendJson(response, 400, { error: 'invalid_request' });
    }
    const registeredUris =
      clients.get(clientId) ?? (await metadataDocumentUris(clientId));
    if (typeof registeredUris === 'string') {
      return sendJson(response, 400, {
        error: 'invalid_client',
        error_description: registeredUris,
      });
    }
    if (
      registeredUris !== undefined &&
      !registeredUris.includes(redirectUri) &&
      !registeredUris.includes(withoutPort(redirectUri))
    ) {
      return sendJson(response, 400, { error: 'invalid_request' });
    }
    const scope = url.searchParams.get('scope') ?? '';
    const registeredScope = clientScopes.get(clientId);
    if (
      options.offlineAccess &&
      registeredScope !== undefined &&
      !scopeWords(scope).every((word) =>
        scopeWords(registeredScope).includes(word),
      )
    ) {
      return sendJson(response, 400, { error: 'invalid_scope' });
    }
    const code = randomHex(16);
    grants.set(code, { clientId, redirectUri, codeChallenge, scope });
    const location = new URL(redirectUri);
    location.searchParams.set('code', code);
    const state = url.searchParams.get('state');
    if (state !== null) {
      location.searchParams.set('state', state);
    }
    response.writeHead(302, { location: location.toString() }).end();
  }

  /**
   * A URL client id is a metadata document, fetched as the real servers do:
   * its redirect URIs, or why it could not be used.
   */
  async function metadataDocumentUris(
    clientId: string,
  ): Promise<string[] | string | undefined> {
    if (!options.clientIdMetadata || !/^https?:\/\//.test(clientId)) {
      return undefined;
    }
    const fetched = await fetch(clientId).catch((error: unknown) => error);
    if (!(fetched instanceof Response)) {
      return `CIMD fetch failed for ${clientId}: ${String(fetched)}`;
    }
    if (!fetched.ok) {
      await fetched.body?.cancel();
      return `CIMD fetch failed for ${clientId}: Failed to fetch client metadata: HTTP ${fetched.status}`;
    }
    const document = (await fetched.json()) as {
      client_id?: string;
      redirect_uris?: string[];
    };
    if (document.client_id !== clientId) {
      return `CIMD document for ${clientId} names another client id`;
    }
    return document.redirect_uris ?? [];
  }

  function register(body: string, response: ServerResponse): void {
    if (!options.registration) {
      return sendJson(response, 404, { error: 'not_found' });
    }
    const metadata = JSON.parse(body) as {
      redirect_uris?: string[];
      scope?: string;
    };
    const clientId = `dcr-${randomHex(6)}`;
    clients.set(clientId, metadata.redirect_uris ?? []);
    clientScopes.set(clientId, metadata.scope ?? '');
    sendJson(response, 201, {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: metadata.redirect_uris ?? [],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
  }

  function token(form: URLSearchParams): Answer {
    const grantType = form.get('grant_type');
    if (grantType === 'authorization_code') {
      if (options.clientRefused) {
        return answer(401, {
          error: 'invalid_client',
          error_description: 'Client authentication failed',
        });
      }
      const code = form.get('code') ?? '';
      const grant = grants.get(code);
      grants.delete(code);
      if (
        grant === undefined ||
        (form.get('client_id') ?? grant.clientId) !== grant.clientId ||
        form.get('redirect_uri') !== grant.redirectUri ||
        createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url') !== grant.codeChallenge
      ) {
        return answer(400, { error: 'invalid_grant' });
      }
      return issue(
        grant.clientId,
        !options.offlineAccess ||
          scopeWords(grant.scope).includes('offline_access'),
      );
    }
    if (grantType === 'refresh_token') {
      const previous = refreshTokens.get(form.get('refresh_token') ?? '');
      if (
        options.refreshRefused ||
        previous === undefined ||
        previous.revoked
      ) {
        return answer(400, { error: 'invalid_grant' });
      }
      previous.revoked = true;
      return issue(previous.clientId, true);
    }
    return answer(400, { error: 'unsupported_grant_type' });
  }

  function issue(clientId: string, withRefresh: boolean): Answer {
    const accessToken = `at-${randomHex(16)}`;
    const refreshToken = `rt-${randomHex(16)}`;
    accessTokens.set(accessToken, {
      clientId,
      expiresAt: Date.now() + options.expiresIn * 1000,
      revoked: false,
    });
    if (withRefresh) {
      refreshTokens.set(refreshToken, {
        clientId,
        expiresAt: null,
        revoked: false,
      });
    }
    return answer(200, {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: options.expiresIn,
      ...(withRefresh ? { refresh_token: refreshToken } : {}),
      scope: 'mcp',
    });
  }

  function revoke(form: URLSearchParams, response: ServerResponse): void {
    const value = form.get('token') ?? '';
    for (const table of [accessTokens, refreshTokens]) {
      const issued = table.get(value);
      if (issued !== undefined) {
        issued.revoked = true;
      }
    }
    response.writeHead(200).end();
  }

  function proxyMcp(
    request: IncomingMessage,
    response: ServerResponse,
    authorization: string | undefined,
  ): void {
    const issued = accessTokenOf(authorization);
    if (
      issued === undefined ||
      issued.revoked ||
      (issued.expiresAt !== null && Date.now() >= issued.expiresAt)
    ) {
      request.resume();
      response
        .writeHead(401, {
          'content-type': 'application/json',
          'www-authenticate': options.protectedResource
            ? `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`
            : 'Bearer',
        })
        .end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    const headers: IncomingHttpHeaders = { ...request.headers };
    delete headers.authorization;
    delete headers.host;
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: mcpPort,
        path: '/mcp',
        method: request.method ?? 'GET',
        headers,
      },
      (upstreamResponse) => {
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          upstreamResponse.headers as OutgoingHttpHeaders,
        );
        upstreamResponse.pipe(response);
      },
    );
    upstream.on('error', () => {
      if (!response.headersSent) {
        response.writeHead(502);
      }
      response.end();
    });
    request.pipe(upstream);
  }

  function accessTokenOf(
    authorization: string | undefined,
  ): Issued | undefined {
    const match = /^Bearer (\S+)$/.exec(authorization ?? '');
    return match?.[1] === undefined ? undefined : accessTokens.get(match[1]);
  }

  return {
    url: base,
    mcpUrl: `${base}/mcp`,
    options,
    requests,
    seen: (path) => requests.filter((request) => request.path === path),
    liveRefreshTokens: () =>
      [...refreshTokens.values()].filter((issued) => !issued.revoked).length,
    forgetRequests: () => {
      requests.splice(0);
    },
    close: async () => {
      http.closeAllConnections();
      await new Promise<void>((resolve) => {
        http.close(() => resolve());
      });
      await mcp.close();
    },
  };
}

/** A loopback return address with its port taken off (RFC 8252 §7.3). */
function withoutPort(uri: string): string {
  const parsed = new URL(uri);
  parsed.port = '';
  return parsed.toString();
}

function scopeWords(scope: string): string[] {
  return scope.split(' ').filter((word) => word !== '');
}

function isForm(headers: IncomingHttpHeaders): boolean {
  return (headers['content-type'] ?? '').startsWith(
    'application/x-www-form-urlencoded',
  );
}

function answer(status: number, body: unknown): Answer {
  return { status, body };
}

function sendJson(
  response: ServerResponse,
  status: number,
  value: unknown,
): void {
  response
    .writeHead(status, { 'content-type': 'application/json' })
    .end(JSON.stringify(value));
}

async function bodyText(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}
