import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { CallTokenRegistry } from './call-token.registry';
import { RUNTIME_TOKEN, type RuntimeInfo } from './runtime';
import { safeEqual } from './safe-equal';

/**
 * Path prefixes reachable without the loopback bearer token: the readiness
 * probe the UI polls, and the artifact page below. `/metrics` and
 * `/swagger-api` are token-gated — with a deterministic default port, any web
 * page could otherwise read the daemon's Prometheus internals and full API
 * schema cross-origin (the supervisor and any local tooling already hold the
 * pidfile token).
 *
 * **`/v1/artifacts` is not ungated — it is gated somewhere this guard cannot
 * reach.** An artifact page is loaded as an `<iframe src>`, and there is no API
 * by which a frame's request can carry a bearer header, so the credential has
 * to ride the URL. What rides it is a per-ARTIFACT capability the store minted
 * (256 bits) rather than the launch token, which is the master key of the whole
 * daemon and does not belong in a URL handed to a page an agent wrote. The
 * check is enforced inside `ArtifactStoreService.read`, which takes the key as
 * a required argument and compares it in constant time — there is no path that
 * reads a document without presenting one, so nothing here can be bypassed by
 * forgetting a check at the route.
 *
 * It is listed here rather than verified in this guard because the keys live on
 * disk beside the pages and outlive a daemon restart (an old transcript row
 * still opens its page), so an in-memory registry like {@link CallTokenRegistry}
 * could not answer for them — and reaching into a `v1/` feature's file store
 * from this infrastructure guard would invert the layering.
 *
 * `/v1/plugin-pages` is the same: a plugin's page, framed under a 256-bit key of
 * its own that `PluginPagesService.document` compares. It holds no data.
 */
const PUBLIC_PREFIXES = ['/health', '/v1/artifacts', '/v1/plugin-pages'];

/**
 * Exact paths reachable without the token: where the user's browser returns
 * from the sign-in page of an MCP server or of Slack. It carries no bearer; the
 * single-use `state` an authenticated request started is checked by
 * `McpOAuthService` and `SlackCompanyService`. Exact, so it never opens the
 * `/v1/mcp/<runId>/<memberId>` namespace beside it.
 */
const PUBLIC_PATHS: ReadonlySet<string> = new Set([
  '/v1/mcp/oauth/callback',
  '/v1/slack/oauth/callback',
]);

/** The per-run MCP endpoint namespace (see McpController). */
const MCP_PREFIX = '/v1/mcp/';

/**
 * True when `path` is the prefix itself or a sub-path under it — a
 * segment-boundary match, so a sibling route like `/health-debug` does NOT
 * inherit the allowlist (a bare `startsWith` would let it bypass auth).
 */
function isPublic(path: string): boolean {
  if (PUBLIC_PATHS.has(path)) {
    return true;
  }
  return PUBLIC_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/**
 * The `(runId, memberId)` of an MCP route (`/v1/mcp/<runId>/<memberId>`, or one
 * of that member's conversation routes, `…/<memberId>/<conversationId>` — the
 * same member's process, so the same token opens it), or null off that namespace /
 * when either segment is missing. Fastify hands the path
 * percent-encoded; decode both so the registry lookup sees the same ids the
 * executor issued the token under. Binding to the memberId (not just the runId)
 * is what stops one caller's token from opening another caller's route.
 *
 * The conversation segment is deliberately NOT checked. Every conversation of
 * one member is served by that member's own processes under the one token, so they
 * share one trust level: the segment keeps two conversations' calls apart for
 * CORRECTNESS (`caller-key.ts`), and is no security boundary between them.
 */
function mcpTarget(path: string): { runId: string; memberId: string } | null {
  if (!path.startsWith(MCP_PREFIX)) {
    return null;
  }
  const segments = path.slice(MCP_PREFIX.length).split('/');
  const [rawRun, rawNode] = segments;
  if (!rawRun || !rawNode) {
    return null;
  }
  try {
    return {
      runId: decodeURIComponent(rawRun),
      memberId: decodeURIComponent(rawNode),
    };
  } catch {
    return null;
  }
}

/**
 * Global guard enforcing the loopback bearer token on every HTTP route outside
 * the public allowlist — so any data route added in M2 is gated by default
 * (the WS handshake is gated in auth/ws-auth.ts — enforceWsHandshakeAuth,
 * shared by every Socket.IO gateway — so gateway messages pass here, and any
 * other non-HTTP transport is refused). OIDC auth from @packages/http-server
 * stays dormant; this is the local single-user gate.
 *
 * The `/v1/mcp/<runId>/<memberId>` namespace additionally accepts that caller
 * member's own call token (minted when the run starts, revoked when it settles)
 * — a caller agent's credential opens exactly its own MCP route and nothing
 * else (not another member's, not another run's, not the REST API), while the
 * launch token stays the master key everywhere.
 */
@Injectable()
export class LoopbackTokenGuard implements CanActivate {
  constructor(
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
    private readonly callTokens: CallTokenRegistry,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    // Global guards also run on gateway message handlers. A socket's
    // credential is checked once, at its handshake (`enforceWsHandshakeAuth`),
    // and a message carries no URL or header for this check to read. Any other
    // transport has no such gate, so it is refused until it gets one.
    const type = context.getType();
    if (type === 'ws') {
      return true;
    }
    if (type !== 'http') {
      return false;
    }
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const path = request.url.split('?')[0] ?? request.url;
    if (isPublic(path)) {
      return true;
    }
    const header = request.headers.authorization;
    if (typeof header !== 'string') {
      return false;
    }
    if (safeEqual(header, `Bearer ${this.runtime.token}`)) {
      return true;
    }
    const target = mcpTarget(path);
    if (target === null) {
      return false;
    }
    const callToken = this.callTokens.get(target.runId, target.memberId);
    return callToken !== null && safeEqual(header, `Bearer ${callToken}`);
  }
}
