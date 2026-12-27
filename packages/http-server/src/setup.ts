import type { IncomingMessage, ServerResponse } from 'node:http';

import compress, { type FastifyCompressOptions } from '@fastify/compress';
import multipart from '@fastify/multipart';
import {
  ClassSerializerInterceptor,
  type DynamicModule,
  type INestApplication,
  RequestMethod,
  VersioningType,
} from '@nestjs/common';
import { ContextIdFactory, NestFactory, Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import {
  DocumentBuilder,
  type SwaggerCustomOptions,
  SwaggerModule,
} from '@nestjs/swagger';
import type { BaseLogger } from '@packages/common';
import {
  AppBootstrapperConfigService,
  DefaultLogger,
  type IAppBootstrapperExtension,
  Logger,
} from '@packages/common';
import { apiReference } from '@scalar/nestjs-api-reference';
import rTracer from 'cls-rtracer';
import type { FastifyInstance } from 'fastify';
import qs from 'fastify-qs';
import helmet from 'helmet';
import { cleanupOpenApiDoc } from 'nestjs-zod';

import { RequestContextLogger } from './context';
import { ExceptionsFilter } from './exceptions.filter';
import { HttpServerModule } from './http-server.module';
import type { IHttpServerParams } from './http-server.types';
import { ZodResponseInterceptor } from './interceptors/zod-response.interceptor';
import {
  canonicalizeOpenApiSchemas,
  findDanglingSchemaRefs,
} from './utils/openapi-schemas';
import { redactSecretQueries } from './utils/redact-secret-queries';

const HTTP_VERBS = [
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
] as const;

/**
 * Throws if any two operations share the same operationId. The default
 * operationIdFactory uses only the method name, so two controllers with e.g.
 * `getAll()` produce identical IDs. openapi-generator-cli (used by
 * `pnpm generate:api` in apps/web) requires globally unique operationIds.
 */
/**
 * The slice of an OpenAPI document the operationId check reads.
 *
 * Deliberately looser than `Pick<OpenAPIObject, 'paths'>`: the scan is written
 * defensively (it re-checks every level at runtime, since a half-built
 * document is exactly what it exists to catch), so demanding a complete
 * `OperationObject` — `responses` and all — claimed a precision it never used
 * and left this unit testable only through a whole Nest app.
 */
export interface OperationIdScanTarget {
  paths?: Record<string, unknown>;
}

export const validateOperationIdUniqueness = (
  doc: OperationIdScanTarget,
): void => {
  const seen = new Map<string, string[]>();

  for (const [path, methods] of Object.entries(doc.paths ?? {})) {
    if (!methods || typeof methods !== 'object') {
      continue;
    }
    for (const verb of HTTP_VERBS) {
      const op = (
        methods as Record<string, { operationId?: string } | undefined>
      )[verb];
      if (!op || typeof op !== 'object' || typeof op.operationId !== 'string') {
        continue;
      }
      const id = op.operationId;
      const ref = `${verb.toUpperCase()} ${path}`;
      const list = seen.get(id);
      if (list) {
        list.push(ref);
      } else {
        seen.set(id, [ref]);
      }
    }
  }

  const duplicates = [...seen.entries()].filter(([, refs]) => refs.length > 1);
  if (duplicates.length === 0) {
    return;
  }

  const summary = duplicates
    .map(([id, refs]) => `  "${id}" used by: ${refs.join(', ')}`)
    .join('\n');

  throw new Error(
    `Duplicate operationIds detected in OpenAPI spec:\n${summary}\n\n` +
      `openapi-generator-cli (used by 'pnpm generate:api' in apps/web) ` +
      `requires every operationId to be globally unique. The default ` +
      `operationIdFactory in setup.ts uses only the method name, so two ` +
      `controllers with the same method name (e.g. getAll, getById) collide.\n\n` +
      `Fix: add @ApiOperation({ operationId: 'unique-name' }) to one of the ` +
      `conflicting methods. Use a descriptive verb+resource form (e.g. ` +
      `'listInstructionBlocks', 'getInstructionBlockById').`,
  );
};

export const getVersion = (v?: string) =>
  `${v ? `v${v}` : ``}`
    .replace(/\/$/, '')
    .replace(/^\//, '')
    .replace(/\/{1,}/g, '/');

/**
 * A middleware refusing what `guard` does not admit. Middleware rather than a
 * Fastify hook because the Scalar reference is itself middleware, and middie
 * runs middleware in registration order ahead of any hook added later.
 */
export const swaggerGuardMiddleware =
  (guard: (authorization: string | undefined) => boolean) =>
  (
    req: { headers: { authorization?: string } },
    res: {
      statusCode: number;
      setHeader(name: string, value: string): void;
      end(body: string): void;
    },
    next: () => void,
  ): void => {
    if (guard(req.headers.authorization)) {
      next();
      return;
    }
    res.statusCode = 403;
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Forbidden resource',
      }),
    );
  };

export const setupSwagger = (
  app: INestApplication,
  {
    path = '/swagger-api',
    appName,
    version,
    description,
    securitySchemas,
    options,
    guard,
  }: {
    path?: string;
    appName: string;
    version: string;
    description?: string;
    securitySchemas?: Record<string, unknown>;
    options?: SwaggerCustomOptions;
    guard?: (authorization: string | undefined) => boolean;
  },
) => {
  // The guard is mounted on the default document paths; these options move
  // the documents elsewhere, which would leave them public without a word.
  if (
    guard &&
    (options?.jsonDocumentUrl ||
      options?.yamlDocumentUrl ||
      options?.useGlobalPrefix)
  ) {
    throw new Error(
      'swagger.guard cannot be combined with jsonDocumentUrl, yamlDocumentUrl or useGlobalPrefix — the guard would not cover the relocated routes',
    );
  }

  const builder = new DocumentBuilder().setTitle(appName).setVersion(version);

  if (!securitySchemas) {
    builder.addBearerAuth();
  } else {
    Object.entries(securitySchemas).forEach(([name, schema]) => {
      builder.addSecurity(
        name,
        schema as Parameters<typeof builder.addSecurity>[1],
      );
    });
  }

  if (description) {
    builder.setDescription(description);
  }

  const openapiDocumentBase = builder.build();

  const buildDocument = () => {
    const openapiDocument = SwaggerModule.createDocument(
      app,
      openapiDocumentBase,
      {
        operationIdFactory: (controllerKey: string, methodKey: string) =>
          methodKey,
      },
    );
    validateOperationIdUniqueness(openapiDocument);
    openapiDocument.openapi = '3.1.0';

    // One document for every consumer — the JSON endpoint, the Scalar reference,
    // and `pnpm generate:api`. `cleanupOpenApiDoc` resolves the zod DTOs into
    // real component schemas; `canonicalizeOpenApiSchemas` then collapses the
    // per-direction duplicates nestjs-zod names `<Id>_Output` and
    // `<DtoName><Property>` so a generated client gets ONE type per domain shape.
    const publicDocument = canonicalizeOpenApiSchemas(
      cleanupOpenApiDoc(openapiDocument),
    );

    // A ref that resolves to nothing degrades the corresponding client type to
    // `any` without any other symptom, so the document fails to build instead. The one
    // known producer is a DTO used as an ARRAY response whose schema carries a
    // zod `.meta({ id })`: nestjs-zod registers the component under the id but
    // leaves the response pointing at the DTO class name.
    const dangling = findDanglingSchemaRefs(publicDocument);
    if (dangling.length > 0) {
      throw new Error(
        `OpenAPI document references undefined schemas: ${dangling.join(', ')}.\n` +
          `This happens when a DTO used as an array response (@ZodResponse({ ` +
          `type: [SomeDto] })) was built from a zod schema carrying ` +
          `.meta({ id: '…' }). Move the id onto the nested/shared schemas and ` +
          `leave the DTO's ROOT schema without one.`,
      );
    }

    return publicDocument;
  };
  let built: ReturnType<typeof buildDocument> | undefined;
  // On first request, not here: building it costs half of the daemon's boot CPU.
  const documentOnDemand = () => (built ??= buildDocument());

  const swp = [path].join('/').replace(/\/{1,}/g, '/');

  if (guard) {
    // Mounted before anything below, so it runs first for every one of them.
    // `swp` covers the UI and `${swp}/reference` by prefix; the documents are
    // siblings, not children, so each needs its own mount.
    const gate = swaggerGuardMiddleware(guard);
    for (const mount of [swp, `${swp}-json`, `${swp}-yaml`]) {
      app.use(mount, gate);
    }
  }

  SwaggerModule.setup(swp, app, documentOnDemand, options);

  // With `withFastify` the handler takes node's own response; its declared
  // union also names express types this repo does not install.
  const reference = apiReference({
    content: documentOnDemand,
    layout: 'modern',
    withFastify: true,
    showSidebar: true,
    darkMode: true,
  }) as (req: IncomingMessage, res: ServerResponse) => void;
  app.use(`${swp}/reference`, (req: IncomingMessage, res: ServerResponse) => {
    // Scalar writes its 200 header before it reads the content, so a
    // document that fails to build must throw ahead of it.
    documentOnDemand();
    reference(req, res);
  });
};

/**
 * Parse a comma-separated CORS origin string into the value accepted by enableCors().
 * '*' → '*' (allow all), empty/undefined → false (disabled), otherwise → string[].
 */
const parseCorsOrigin = (raw?: string): boolean | string | string[] => {
  if (!raw || raw.trim() === '') {
    return false;
  }
  if (raw.trim() === '*') {
    return '*';
  }
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
};

export const setupMiddlewares = (
  app: INestApplication,
  {
    helmetOptions,
    compression,
    stripResponse = true,
    corsOrigin,
  }: {
    helmetOptions?: Parameters<typeof helmet>[0];
    compression?: FastifyCompressOptions;
    stripResponse?: boolean;
    corsOrigin?: string;
  },
) => {
  const serverApp = app as NestFastifyApplication;
  const fastifyInstance: FastifyInstance = serverApp
    .getHttpAdapter()
    .getInstance();

  // if (sentryService.isSentryInit && param.logger?.sentry?.enabledHttpTracing) {
  //   app.use(Sentry.Handlers.requestHandler());
  // }

  fastifyInstance.register(
    qs as unknown as (
      instance: FastifyInstance,
      opts: { comma: boolean },
      done: (err?: Error) => void,
    ) => void,
    { comma: true },
  );

  serverApp.useGlobalFilters(new ExceptionsFilter(serverApp));

  //serverApp.useGlobalPipes(new ValidationPipe());
  serverApp.useGlobalInterceptors(
    new ClassSerializerInterceptor(app.get(Reflector)),
  );

  if (stripResponse) {
    serverApp.useGlobalInterceptors(
      new ZodResponseInterceptor(app.get(Reflector)),
    );
  }

  const resolvedOrigin = parseCorsOrigin(corsOrigin ?? '*');
  serverApp.enableCors({
    methods: '*',
    origin: resolvedOrigin,
  });
  serverApp.use(helmet(helmetOptions || { contentSecurityPolicy: false }));

  if (compression) {
    fastifyInstance.register(compress, compression);
  }

  fastifyInstance.register(multipart);
  app.use(
    rTracer.fastifyMiddleware({
      useHeader: true,
      echoHeader: true,
      headerName: 'X-Request-Id',
    }),
  );

  fastifyInstance.addHook('preHandler', async (req) => {
    const contextId = ContextIdFactory.create();
    app.registerRequestByContextId(req, contextId);
    const logger = await app.resolve<BaseLogger>(Logger, contextId);
    const { method, originalUrl } = req as {
      method: string;
      originalUrl: string;
    };

    logger.log(`Request ${method}: ${redactSecretQueries(originalUrl)}`);
  });
};

export const setupPrefix = (
  app: INestApplication,
  {
    apiDefaultVersion,
    globalPrefix,
    globalPrefixIgnore,
  }: Pick<
    IHttpServerParams,
    'apiDefaultVersion' | 'globalPrefix' | 'globalPrefixIgnore'
  >,
) => {
  const resultVersion = getVersion(apiDefaultVersion);

  if (resultVersion) {
    app.enableVersioning({
      defaultVersion: resultVersion,
      prefix: false,
      type: VersioningType.URI,
    });
  }

  if (globalPrefix) {
    app.setGlobalPrefix(globalPrefix, {
      exclude: [
        {
          path: '/health/check',
          method: RequestMethod.ALL,
        },
        {
          path: '/metrics/',
          method: RequestMethod.ALL,
        },
        ...(globalPrefixIgnore || []).map((c) => ({
          path: c,
          method: RequestMethod.ALL,
        })),
      ],
    });
  }
};

export const buildHttpNestApp = async (
  appBootstrapperModule: DynamicModule,
  params: IHttpServerParams,
) => {
  const adapter = new FastifyAdapter(params.fastifyOptions);
  const app = await NestFactory.create(
    appBootstrapperModule,
    adapter as unknown as FastifyAdapter,
    {
      rawBody: true,
      // Without it a request still open at shutdown (an agent's MCP call
      // waiting on a team callee) holds the server's close, and with it every
      // shutdown hook, until that request ends on its own.
      forceCloseConnections: true,
    },
  );

  app.enableShutdownHooks();

  const cfg = app.get(AppBootstrapperConfigService);

  setupMiddlewares(app, {
    helmetOptions: params.helmetOptions,
    compression: params.compression,
    stripResponse: params.stripResponse,
    corsOrigin: params.corsOrigin,
  });

  setupPrefix(app, {
    apiDefaultVersion: params.apiDefaultVersion,
    globalPrefix: params.globalPrefix,
    globalPrefixIgnore: params.globalPrefixIgnore,
  });

  if (params.swagger) {
    setupSwagger(app, {
      ...params.swagger,
      appName: cfg.appName,
      version: cfg.appVersion,
    });
  }

  return app;
};

/** Read the actually-bound TCP port off the underlying Fastify server. */
const resolveBoundPort = (app: INestApplication, fallback: number): number => {
  const fastify = app
    .getHttpAdapter()
    .getInstance() as unknown as FastifyInstance;
  const address = fastify.server.address();
  return address && typeof address !== 'string' ? address.port : fallback;
};

export const runHttpApp = async (
  app: INestApplication,
  params: IHttpServerParams,
) => {
  const port = params.port || 3000;
  const host = params.host ?? '0.0.0.0';

  try {
    await app.listen(port, host);
  } catch (err) {
    // With portFallback, a busy preferred port is recoverable: let the OS
    // assign a free one rather than crashing. Any other error still propagates.
    if (
      !params.portFallback ||
      (err as NodeJS.ErrnoException).code !== 'EADDRINUSE'
    ) {
      throw err;
    }
    await app.listen(0, host);
  }

  const boundPort = resolveBoundPort(app, port);

  const logger = app.get(DefaultLogger);

  logger.log(`HTTP server init with port ${boundPort}`);

  await params.onListening?.({ host, port: boundPort });
};

export const buildHttpServerExtension = (
  params: IHttpServerParams,
  appChangeCb?: (
    app: INestApplication,
  ) => INestApplication | Promise<INestApplication>,
): IAppBootstrapperExtension => {
  return {
    modules: [HttpServerModule.forRoot(params)],
    defaultLogger: RequestContextLogger,
    customBootstrapper: async (module) => {
      let app = await buildHttpNestApp(module, params);

      if (appChangeCb) {
        app = await appChangeCb(app);
      }

      await runHttpApp(app, params);
    },
  };
};
