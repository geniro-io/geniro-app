import { Logger, Module } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { HttpServerModule, setupMiddlewares } from '@packages/http-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpBootstrapModule } from '../../../__tests__/http-bootstrap.module';
import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  REMOTE_VIA_HEADER,
  REMOTE_VIA_VALUE,
} from '../../../auth/remote-marker';
import { CodeAccountsService } from '../services/code-accounts.service';
import { CodeSignInService } from '../services/code-sign-in.service';
import { CodeToolsService } from '../services/code-tools.service';
import { GithubAccountService } from '../services/github-account.service';
import { CodeAccountsController } from './code-accounts.controller';

const guardsOf = (route: keyof CodeAccountsController): unknown[] =>
  (Reflect.getMetadata(
    GUARDS_METADATA,
    CodeAccountsController.prototype[route],
  ) as unknown[] | undefined) ?? [];

describe('CodeAccountsController from a paired device', () => {
  it.each(['signOut', 'signInWithToken'] as const)('refuses %s', (route) => {
    expect(guardsOf(route)).toContain(DesktopOnlyGuard);
  });

  it.each(['list', 'start', 'status', 'cancel', 'install'] as const)(
    'allows %s',
    (route) => {
      expect(guardsOf(route)).toEqual([]);
    },
  );
});

describe('POST /v1/code-accounts/token-sign-ins', () => {
  const TOKEN = 'glpat-abcdefghij0123456789';
  const signInWithToken = vi.fn(async () => ({ ok: true, message: null }));
  let app: NestFastifyApplication;
  let logged: string[];

  @Module({
    imports: [HttpBootstrapModule, HttpServerModule.forRoot({})],
    controllers: [CodeAccountsController],
    providers: [
      { provide: CodeSignInService, useValue: { signInWithToken } },
      { provide: CodeAccountsService, useValue: {} },
      { provide: CodeToolsService, useValue: {} },
      { provide: GithubAccountService, useValue: {} },
    ],
  })
  class TokenHttpModule {}

  beforeEach(async () => {
    signInWithToken.mockClear();
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...said) => {
        logged.push(JSON.stringify(said));
      });
    }
    app = await NestFactory.create<NestFastifyApplication>(
      TokenHttpModule,
      new FastifyAdapter(),
      { logger: false, abortOnError: false },
    );
    setupMiddlewares(app, {});
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  const send = (payload: object, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: '/v1/code-accounts/token-sign-ins',
      payload,
      headers,
    });

  it.each([
    ['in the wrong shape', { server: 'gitlab.acme.com', token: { is: TOKEN } }],
    ['in the server’s place', { server: `${TOKEN}/`, token: '' }],
    ['under another name', { server: 'gitlab.acme.com', pat: TOKEN }],
  ])(
    'refuses a token sent %s without repeating it, in the answer or the log',
    async (_case, payload) => {
      const answer = await send(payload);
      expect(answer.statusCode).toBe(400);
      expect(answer.body).toContain('CODE_TOKEN_INVALID');
      expect(`${answer.body}${logged.join('')}`).not.toContain('glpat-');
      expect(signInWithToken).not.toHaveBeenCalled();
    },
  );

  it('hands a well-formed one on, and refuses it from a paired device', async () => {
    const payload = { server: 'gitlab.acme.com', token: TOKEN };
    expect((await send(payload)).json()).toEqual({ ok: true, message: null });
    expect(signInWithToken).toHaveBeenCalledWith(payload);
    const remote = await send(payload, {
      [REMOTE_VIA_HEADER]: REMOTE_VIA_VALUE,
    });
    expect(remote.statusCode).toBe(403);
    expect(signInWithToken).toHaveBeenCalledTimes(1);
  });
});
