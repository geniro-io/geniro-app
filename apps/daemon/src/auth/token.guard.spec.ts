import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { CallTokenRegistry } from './call-token.registry';
import { LoopbackTokenGuard } from './token.guard';

const TOKEN = 'per-launch-token';

function guard(callTokens = new CallTokenRegistry()): LoopbackTokenGuard {
  return new LoopbackTokenGuard(
    {
      token: TOKEN,
      version: '0.0.0-test',
      startedAt: Date.now(),
      port: 47615,
    },
    callTokens,
  );
}

function httpContext(url: string, authorization?: string): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({ url, headers: { authorization } }),
    }),
  } as unknown as ExecutionContext;
}

/** A gateway message: `switchToHttp().getRequest()` hands back the Socket. */
function wsContext(): ExecutionContext {
  return {
    getType: () => 'ws',
    switchToHttp: () => ({
      getRequest: () => ({ id: 'socket-1', handshake: { auth: {} } }),
    }),
  } as unknown as ExecutionContext;
}

describe('LoopbackTokenGuard', () => {
  it('lets a gateway message through — the socket was authenticated at its handshake', () => {
    expect(guard().canActivate(wsContext())).toBe(true);
  });

  it('refuses a transport with no handshake gate of its own', () => {
    const rpc = { getType: () => 'rpc' } as unknown as ExecutionContext;
    expect(guard().canActivate(rpc)).toBe(false);
  });

  describe('public allowlist (segment-boundary match)', () => {
    it.each(['/health', '/health/check'])(
      'lets %s through without a token',
      (url) => {
        expect(guard().canActivate(httpContext(url))).toBe(true);
      },
    );

    it('ignores the query string when matching the allowlist', () => {
      expect(guard().canActivate(httpContext('/health/check?verbose=1'))).toBe(
        true,
      );
    });

    it.each(['/metrics', '/swagger-api/reference'])(
      'gates %s behind the token — any web page could otherwise read it cross-origin',
      (url) => {
        expect(guard().canActivate(httpContext(url))).toBe(false);
        expect(guard().canActivate(httpContext(url, `Bearer ${TOKEN}`))).toBe(
          true,
        );
      },
    );

    it.each(['/health-debug', '/metricsdump', '/swagger-apix/spec'])(
      'does NOT let the sibling route %s inherit the allowlist',
      (url) => {
        expect(guard().canActivate(httpContext(url))).toBe(false);
      },
    );

    it('lets an artifact page through, because an iframe cannot send a header', () => {
      // Not ungated: the key in the query IS the credential, checked inside
      // `ArtifactStoreService.read`, which takes it as a required argument. See
      // the PUBLIC_PREFIXES doc block for why it cannot be verified here.
      expect(
        guard().canActivate(
          httpContext('/v1/artifacts/run-1/plan?key=abc&v=1'),
        ),
      ).toBe(true);
    });

    it('lets a plugin page through under its own key, and no other plugin route nor a sibling', () => {
      const allowed = (url: string): boolean =>
        guard().canActivate(httpContext(url));

      expect(allowed(`/v1/plugin-pages/some-id?key=${'a'.repeat(64)}`)).toBe(
        true,
      );
      for (const url of [
        '/v1/plugins',
        '/v1/plugins/deploys/run',
        '/v1/plugins/sites/admits?host=a.b&port=443',
        '/v1/plugins/previews/some-id/picture',
        '/v1/plugin-pagesx/some-id',
      ]) {
        expect(allowed(url)).toBe(false);
      }
    });

    it('does NOT let a sibling of the artifact route inherit the allowlist', () => {
      // `/v1/artifactsomething` must not ride in on a bare startsWith — the
      // whole point of the segment-boundary match.
      expect(
        guard().canActivate(httpContext('/v1/artifactsomething/secret')),
      ).toBe(false);
    });
  });

  describe('OAuth return address', () => {
    it.each(['/v1/mcp/oauth/callback', '/v1/slack/oauth/callback'])(
      'lets the sign-in return to %s through without a token, query string included',
      (path) => {
        expect(guard().canActivate(httpContext(path))).toBe(true);
        expect(
          guard().canActivate(httpContext(`${path}?state=s-1&code=c-1`)),
        ).toBe(true);
      },
    );

    it.each([
      '/v1/mcp/oauth/callbackx',
      '/v1/mcp/oauth',
      '/v1/mcp/oauth/callback/x',
      '/v1/slack/oauth/callbackx',
      '/v1/slack/oauth',
      '/v1/slack',
      '/v1/slack/company/join',
    ])(
      'gates %s behind the token: only the exact callback path is public',
      (url) => {
        expect(guard().canActivate(httpContext(url))).toBe(false);
        expect(
          guard().canActivate(httpContext(url, 'Bearer wrong-token')),
        ).toBe(false);
        expect(guard().canActivate(httpContext(url, `Bearer ${TOKEN}`))).toBe(
          true,
        );
      },
    );
  });

  describe('bearer token gate', () => {
    it('accepts the exact per-launch bearer token', () => {
      expect(
        guard().canActivate(httpContext('/v1/chats', `Bearer ${TOKEN}`)),
      ).toBe(true);
    });

    it('rejects a missing authorization header', () => {
      expect(guard().canActivate(httpContext('/v1/chats'))).toBe(false);
    });

    it('rejects a wrong token', () => {
      expect(
        guard().canActivate(httpContext('/v1/chats', 'Bearer wrong-token')),
      ).toBe(false);
    });

    it('rejects a bare token without the Bearer scheme', () => {
      expect(guard().canActivate(httpContext('/v1/chats', TOKEN))).toBe(false);
    });

    it('rejects a lowercase scheme (exact prefix, no normalization)', () => {
      expect(
        guard().canActivate(httpContext('/v1/chats', `bearer ${TOKEN}`)),
      ).toBe(false);
    });

    it('gates a public-looking path that only shares a prefix', () => {
      expect(
        guard().canActivate(httpContext('/healthz', `Bearer ${TOKEN}`)),
      ).toBe(true);
      expect(guard().canActivate(httpContext('/healthz'))).toBe(false);
    });
  });

  describe('per-member call token (MCP namespace)', () => {
    const CALL = 'orch-call-token';

    function registryWith(
      runId: string,
      memberId: string,
      token: string,
    ): CallTokenRegistry {
      const registry = new CallTokenRegistry();
      registry.issue(runId, memberId, token);
      return registry;
    }

    it("opens exactly the issuing member's MCP route", () => {
      const g = guard(registryWith('run-1', 'orch', CALL));
      expect(
        g.canActivate(httpContext('/v1/mcp/run-1/orch', `Bearer ${CALL}`)),
      ).toBe(true);
    });

    it("opens the issuing member's CONVERSATION routes, and no other member's", () => {
      // A turn answering a call is handed `/v1/mcp/<run>/<member>/<conversation>`
      // — the member's own process, on the member's own token.
      const g = guard(registryWith('run-1', 'orch', CALL));
      expect(
        g.canActivate(
          httpContext('/v1/mcp/run-1/orch/call-4', `Bearer ${CALL}`),
        ),
      ).toBe(true);
      expect(
        g.canActivate(
          httpContext('/v1/mcp/run-1/helper/call-4', `Bearer ${CALL}`),
        ),
      ).toBe(false);
    });

    it("rejects the token on ANOTHER member's route in the same run (no memberId spoof)", () => {
      const g = guard(registryWith('run-1', 'orch', CALL));
      expect(
        g.canActivate(httpContext('/v1/mcp/run-1/helper', `Bearer ${CALL}`)),
      ).toBe(false);
    });

    it("rejects the call token on another run's MCP route", () => {
      const g = guard(registryWith('run-1', 'orch', CALL));
      expect(
        g.canActivate(httpContext('/v1/mcp/run-2/orch', `Bearer ${CALL}`)),
      ).toBe(false);
    });

    it('rejects the call token everywhere off the MCP namespace', () => {
      const g = guard(registryWith('run-1', 'orch', CALL));
      expect(g.canActivate(httpContext('/v1/chats', `Bearer ${CALL}`))).toBe(
        false,
      );
      // Prefix look-alike must not inherit the call-token acceptance.
      expect(
        g.canActivate(httpContext('/v1/mcpx/run-1/orch', `Bearer ${CALL}`)),
      ).toBe(false);
    });

    it('still accepts the launch token on an MCP route', () => {
      const g = guard(registryWith('run-1', 'orch', CALL));
      expect(
        g.canActivate(httpContext('/v1/mcp/run-1/orch', `Bearer ${TOKEN}`)),
      ).toBe(true);
    });

    it('rejects a revoked call token', () => {
      const registry = registryWith('run-1', 'orch', CALL);
      const g = guard(registry);
      registry.revokeRun('run-1');
      expect(
        g.canActivate(httpContext('/v1/mcp/run-1/orch', `Bearer ${CALL}`)),
      ).toBe(false);
    });

    it('decodes percent-encoded run/member segments before the lookup', () => {
      const g = guard(registryWith('run 1', 'node/x', CALL));
      expect(
        g.canActivate(
          httpContext('/v1/mcp/run%201/node%2Fx', `Bearer ${CALL}`),
        ),
      ).toBe(true);
    });

    it('rejects a missing member segment and malformed encoding without throwing', () => {
      const g = guard(registryWith('run-1', 'orch', CALL));
      // runId present, memberId missing.
      expect(
        g.canActivate(httpContext('/v1/mcp/run-1', `Bearer ${CALL}`)),
      ).toBe(false);
      expect(g.canActivate(httpContext('/v1/mcp/', `Bearer ${CALL}`))).toBe(
        false,
      );
      expect(
        g.canActivate(httpContext('/v1/mcp/%E0%A4%A/orch', `Bearer ${CALL}`)),
      ).toBe(false);
    });
  });
});
