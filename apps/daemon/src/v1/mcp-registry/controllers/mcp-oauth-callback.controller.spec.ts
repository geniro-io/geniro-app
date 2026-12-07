import type { FastifyReply } from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import type {
  McpOAuthService,
  McpSignInCompletion,
} from '../services/mcp-oauth.service';
import type { McpRegistryService } from '../services/mcp-registry.service';
import { McpOAuthCallbackController } from './mcp-oauth-callback.controller';

/** A reply that records what the controller sent. */
function replyStub(): {
  reply: FastifyReply;
  sent: { status: number; headers: Record<string, string>; body: string };
} {
  const sent = { status: 0, headers: {} as Record<string, string>, body: '' };
  const reply = {
    code(status: number) {
      sent.status = status;
      return reply;
    },
    header(name: string, value: string) {
      sent.headers[name] = value;
      return reply;
    },
    send(body: string) {
      sent.body = body;
      return reply;
    },
  };
  return { reply: reply as unknown as FastifyReply, sent };
}

function controllerFor(
  done: McpSignInCompletion,
  check: () => Promise<unknown> = () => Promise.resolve({}),
) {
  const checkAfterSignIn = vi.fn(check);
  const controller = new McpOAuthCallbackController(
    { complete: () => Promise.resolve(done) } as unknown as McpOAuthService,
    { checkAfterSignIn } as unknown as McpRegistryService,
  );
  return { controller, checkAfterSignIn };
}

describe('McpOAuthCallbackController', () => {
  it('answers a refused return with 400, its text escaped, and reaches no server', async () => {
    const { controller, checkAfterSignIn } = controllerFor({
      ok: false,
      message: 'The sign-in was not finished: <script>alert(1)</script>',
      server: null,
    });
    const { reply, sent } = replyStub();

    await controller.callback({ state: 's', error: 'x' }, reply);

    expect(sent.status).toBe(400);
    expect(sent.body).not.toContain('<script>');
    expect(sent.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(sent.headers['content-security-policy']).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    );
    expect(sent.headers['referrer-policy']).toBe('no-referrer');
    expect(sent.headers['cache-control']).toBe('no-store');
    expect(checkAfterSignIn).not.toHaveBeenCalled();
  });

  it('answers a finished sign-in with 200 and reaches the server once', async () => {
    const { controller, checkAfterSignIn } = controllerFor({
      ok: true,
      message: 'Signed in to linear. You can return to Geniro.',
      server: { projectId: null, name: 'linear' },
    });
    const { reply, sent } = replyStub();

    await controller.callback({ state: 's', code: 'c' }, reply);

    expect(sent.status).toBe(200);
    expect(sent.body).toContain('Signed in to linear.');
    expect(checkAfterSignIn).toHaveBeenCalledTimes(1);
    expect(checkAfterSignIn).toHaveBeenCalledWith(null, 'linear');
  });

  it('still answers the browser when reaching the server afterwards fails', async () => {
    const { controller } = controllerFor(
      {
        ok: true,
        message: 'Signed in to linear. You can return to Geniro.',
        server: { projectId: null, name: 'linear' },
      },
      () => Promise.reject(new Error('unreachable')),
    );
    const { reply, sent } = replyStub();

    await controller.callback({ state: 's', code: 'c' }, reply);
    await Promise.resolve();

    expect(sent.status).toBe(200);
  });
});
