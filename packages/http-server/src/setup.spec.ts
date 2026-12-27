import {
  Controller,
  Get,
  type INestApplication,
  Logger,
  Module,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import { describe, expect, it, vi } from 'vitest';

import {
  runHttpApp,
  setupSwagger,
  swaggerGuardMiddleware,
  validateOperationIdUniqueness,
} from './setup';
import { redactSecretQueries } from './utils/redact-secret-queries';

describe('validateOperationIdUniqueness', () => {
  it('passes for an empty paths object', () => {
    expect(() => validateOperationIdUniqueness({ paths: {} })).not.toThrow();
  });

  it('passes when paths is undefined', () => {
    expect(() => validateOperationIdUniqueness({})).not.toThrow();
  });

  it('passes when all operationIds are unique across paths and verbs', () => {
    expect(() =>
      validateOperationIdUniqueness({
        paths: {
          '/things': {
            get: { operationId: 'listThings' },
            post: { operationId: 'createThing' },
          },
          '/things/{id}': {
            get: { operationId: 'getThingById' },
            put: { operationId: 'updateThing' },
            delete: { operationId: 'deleteThing' },
          },
        },
      }),
    ).not.toThrow();
  });

  it('throws when two GET handlers on different paths share the same operationId', () => {
    expect(() =>
      validateOperationIdUniqueness({
        paths: {
          '/widgets': {
            get: { operationId: 'getAll' },
          },
          '/gadgets': {
            get: { operationId: 'getAll' },
          },
        },
      }),
    ).toThrow(/Duplicate operationIds detected/);
  });

  it('includes both conflicting refs in the error message', () => {
    let caught: Error | undefined;
    try {
      validateOperationIdUniqueness({
        paths: {
          '/widgets': {
            get: { operationId: 'getAll' },
          },
          '/gadgets': {
            get: { operationId: 'getAll' },
          },
        },
      });
    } catch (err) {
      caught = err as Error;
    }

    expect(caught).toBeDefined();
    expect(caught?.message).toContain('GET /widgets');
    expect(caught?.message).toContain('GET /gadgets');
    expect(caught?.message).toContain('"getAll"');
  });

  it('throws and lists all three refs for a three-way collision', () => {
    let caught: Error | undefined;
    try {
      validateOperationIdUniqueness({
        paths: {
          '/a': { get: { operationId: 'getAll' } },
          '/b': { get: { operationId: 'getAll' } },
          '/c': { get: { operationId: 'getAll' } },
        },
      });
    } catch (err) {
      caught = err as Error;
    }

    expect(caught).toBeDefined();
    expect(caught?.message).toContain('GET /a');
    expect(caught?.message).toContain('GET /b');
    expect(caught?.message).toContain('GET /c');
  });

  it('includes a Fix: hint in the error message', () => {
    let caught: Error | undefined;
    try {
      validateOperationIdUniqueness({
        paths: {
          '/x': { post: { operationId: 'create' } },
          '/y': { post: { operationId: 'create' } },
        },
      });
    } catch (err) {
      caught = err as Error;
    }

    expect(caught?.message).toContain('Fix:');
    expect(caught?.message).toContain('@ApiOperation');
  });

  it('handles a path entry whose value is null without false positive', () => {
    expect(() =>
      validateOperationIdUniqueness({
        paths: {
          '/fine': {
            get: { operationId: 'getFine' },
          },
          // null value — malformed but must not crash or produce false positive
          '/bad': null as unknown as Record<string, unknown>,
        },
      }),
    ).not.toThrow();
  });

  it('handles a path entry whose value is a non-object primitive without false positive', () => {
    expect(() =>
      validateOperationIdUniqueness({
        paths: {
          '/fine': { get: { operationId: 'getFine' } },
          '/also-bad': 'not-an-object' as unknown as Record<string, unknown>,
        },
      }),
    ).not.toThrow();
  });

  it('handles operations without an operationId field gracefully', () => {
    expect(() =>
      validateOperationIdUniqueness({
        paths: {
          '/no-id': {
            get: { summary: 'no operationId here' },
          },
        },
      }),
    ).not.toThrow();
  });
});

// The port-fallback options (portFallback / onListening / host) are this
// repo's own additions to the vendored package and the daemon-boot mainline
// when the preferred port is taken: the pidfile rendezvous depends on the
// BOUND port being reported, never the preferred one.
describe('runHttpApp', () => {
  function stubApp(behavior: {
    failListens?: NodeJS.ErrnoException[];
    boundPort: number;
  }): { app: INestApplication; listens: [number, string][] } {
    const failures = [...(behavior.failListens ?? [])];
    const listens: [number, string][] = [];
    const app = {
      listen: vi.fn(async (port: number, host: string) => {
        listens.push([port, host]);
        const failure = failures.shift();
        if (failure) {
          throw failure;
        }
      }),
      getHttpAdapter: () => ({
        getInstance: () => ({
          server: { address: () => ({ port: behavior.boundPort }) },
        }),
      }),
      get: () => ({ log: vi.fn() }),
    } as unknown as INestApplication;
    return { app, listens };
  }

  function errnoError(code: string): NodeJS.ErrnoException {
    return Object.assign(new Error(code), { code });
  }

  it('falls back to listen(0) on EADDRINUSE and reports the BOUND port to onListening', async () => {
    const { app, listens } = stubApp({
      failListens: [errnoError('EADDRINUSE')],
      boundPort: 51_234,
    });
    const onListening = vi.fn();

    await runHttpApp(app, {
      port: 47_615,
      host: '127.0.0.1',
      portFallback: true,
      onListening,
    });

    expect(listens).toEqual([
      [47_615, '127.0.0.1'],
      [0, '127.0.0.1'],
    ]);
    expect(onListening).toHaveBeenCalledWith({
      host: '127.0.0.1',
      port: 51_234,
    });
  });

  it('without portFallback an EADDRINUSE propagates and onListening never fires', async () => {
    const { app, listens } = stubApp({
      failListens: [errnoError('EADDRINUSE')],
      boundPort: 47_615,
    });
    const onListening = vi.fn();

    await expect(
      runHttpApp(app, { port: 47_615, host: '127.0.0.1', onListening }),
    ).rejects.toThrow('EADDRINUSE');
    expect(listens).toHaveLength(1);
    expect(onListening).not.toHaveBeenCalled();
  });

  it('a non-EADDRINUSE listen error propagates even with portFallback', async () => {
    const { app, listens } = stubApp({
      failListens: [errnoError('EACCES')],
      boundPort: 47_615,
    });

    await expect(
      runHttpApp(app, { port: 47_615, host: '127.0.0.1', portFallback: true }),
    ).rejects.toThrow('EACCES');
    expect(listens).toHaveLength(1);
  });

  it('a clean listen reports the bound port without a fallback attempt', async () => {
    const { app, listens } = stubApp({ boundPort: 47_615 });
    const onListening = vi.fn();

    await runHttpApp(app, {
      port: 47_615,
      host: '127.0.0.1',
      portFallback: true,
      onListening,
    });

    expect(listens).toEqual([[47_615, '127.0.0.1']]);
    expect(onListening).toHaveBeenCalledWith({
      host: '127.0.0.1',
      port: 47_615,
    });
  });
});

describe('swaggerGuardMiddleware', () => {
  const response = () => {
    const headers: Record<string, string> = {};
    const res = {
      statusCode: 200,
      body: null as string | null,
      setHeader: (name: string, value: string) => {
        headers[name] = value;
      },
      end: (body: string) => {
        res.body = body;
      },
    };
    return { res, headers };
  };
  const admitsOnly = (authorization: string | undefined) =>
    authorization === 'Bearer ok';

  it('passes an admitted request on and writes nothing', () => {
    const { res } = response();
    const next = vi.fn();
    swaggerGuardMiddleware(admitsOnly)(
      { headers: { authorization: 'Bearer ok' } },
      res,
      next,
    );
    expect(next).toHaveBeenCalledOnce();
    expect(res.body).toBeNull();
  });

  it.each([undefined, 'Bearer wrong'])(
    'answers 403 to %s and never reaches what it guards',
    (authorization) => {
      const { res, headers } = response();
      const next = vi.fn();
      swaggerGuardMiddleware(admitsOnly)(
        { headers: { authorization } },
        res,
        next,
      );
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(403);
      expect(headers['content-type']).toBe('application/json');
      expect(JSON.parse(res.body ?? '')).toMatchObject({ statusCode: 403 });
    },
  );
});

describe('setupSwagger with a guard', () => {
  it.each([
    { jsonDocumentUrl: '/docs.json' },
    { yamlDocumentUrl: '/docs.yaml' },
    { useGlobalPrefix: true },
  ])('refuses %o, which would move a document outside the guard', (options) => {
    expect(() =>
      setupSwagger({} as INestApplication, {
        appName: 'app',
        version: '1',
        options,
        guard: () => false,
      }),
    ).toThrow(/swagger\.guard cannot be combined/);
  });
});

@Controller('things')
class ThingsController {
  @Get()
  list(): string[] {
    return [];
  }
}

@Controller('gadgets')
class GadgetsController {
  @Get()
  list(): string[] {
    return [];
  }
}

@Module({ controllers: [ThingsController] })
class ThingsModule {}

@Module({ controllers: [ThingsController, GadgetsController] })
class CollidingModule {}

describe('setupSwagger builds the document on the first request', () => {
  const serve = async (module: typeof ThingsModule) => {
    const app = await NestFactory.create<NestFastifyApplication>(
      module,
      new FastifyAdapter(),
      { logger: false },
    );
    setupSwagger(app, { appName: 'app', version: '1' });
    await app.listen(0, '127.0.0.1');
    return { app, base: await app.getUrl() };
  };

  it('builds nothing at setup and once for every route that serves it', async () => {
    const createDocument = vi.spyOn(SwaggerModule, 'createDocument');
    const { app, base } = await serve(ThingsModule);
    try {
      const page = await fetch(`${base}/swagger-api`);
      expect(page.status).toBe(200);
      await page.text();
      expect(createDocument).not.toHaveBeenCalled();

      const reference = await fetch(`${base}/swagger-api/reference`);
      expect(await reference.text()).toContain('/things');
      const json = await fetch(`${base}/swagger-api-json`);
      expect(await json.json()).toMatchObject({
        openapi: '3.1.0',
        paths: { '/things': {} },
      });
      const yaml = await fetch(`${base}/swagger-api-yaml`);
      expect(await yaml.text()).toContain('/things');
      expect(createDocument).toHaveBeenCalledOnce();
    } finally {
      createDocument.mockRestore();
      await app.close();
    }
  });

  it('fails the request, not the setup, for a broken document and logs why', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error');
    const { app, base } = await serve(CollidingModule);
    try {
      for (const path of ['/swagger-api-json', '/swagger-api/reference']) {
        const res = await fetch(`${base}${path}`);
        expect(res.status).toBe(500);
        await res.text();
      }
      expect(logged).toHaveBeenCalledTimes(2);
      expect(String(logged.mock.calls[0]?.[0])).toContain(
        'Duplicate operationIds',
      );
    } finally {
      logged.mockRestore();
      await app.close();
    }
  });
});

describe('redactSecretQueries', () => {
  it('masks an artifact key the way it masks an OAuth secret', () => {
    expect(redactSecretQueries('/v1/artifacts/run-1/plan?key=k3Yw9&v=2')).toBe(
      '/v1/artifacts/run-1/plan?key=[REDACTED]&v=2',
    );
  });

  it('masks each credential-bearing parameter, whatever the case of its name', () => {
    expect(redactSecretQueries('/callback?code=abc&state=xyz&Token=t1')).toBe(
      '/callback?code=[REDACTED]&state=[REDACTED]&Token=[REDACTED]',
    );
  });

  it('leaves a parameter whose name only begins with a secret name as written', () => {
    expect(redactSecretQueries('/chats?keyword=abc&v=2')).toBe(
      '/chats?keyword=abc&v=2',
    );
  });
});
