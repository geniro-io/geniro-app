import { Global, Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import {
  AppBootstrapperConfigService,
  DefaultLogger,
  Logger as AppLogger,
} from '@packages/common';
import { HttpServerModule } from '@packages/http-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { knowledgeWorld, PROJECT_A } from '../__tests__/knowledge-world';
import { KnowledgeService } from '../services/knowledge.service';
import { KnowledgeController } from './knowledge.controller';

const IN_A = `project:${PROJECT_A}`;

@Global()
@Module({
  providers: [
    { provide: DefaultLogger, useValue: new Logger() },
    { provide: AppLogger, useValue: new Logger() },
    { provide: AppBootstrapperConfigService, useValue: {} },
  ],
  exports: [DefaultLogger, AppLogger, AppBootstrapperConfigService],
})
class BootstrapModule {}

/** The approve route over a real server and the app's own validation, as a client that knows only the old route calls it. */
describe('POST /v1/knowledge/revisions/:revisionId/approve', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let app: NestFastifyApplication;

  beforeEach(async () => {
    world = await knowledgeWorld({ agentWrites: 'review' });
    @Module({
      imports: [BootstrapModule, HttpServerModule.forRoot({})],
      controllers: [KnowledgeController],
      providers: [{ provide: KnowledgeService, useValue: world.knowledge }],
    })
    class KnowledgeHttpModule {}
    app = await NestFactory.create<NestFastifyApplication>(
      KnowledgeHttpModule,
      new FastifyAdapter(),
      { logger: false, abortOnError: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
    await world.close();
  });

  /** A change an agent proposed on a document of project A, waiting on review. */
  const proposed = async () => {
    const made = await world.knowledge.create({
      place: IN_A,
      handle: 'steps',
      title: 'Steps',
      whenToRead: 'Always.',
      body: 'Old steps.',
    });
    if (made.kind !== 'applied') {
      throw new Error('not created');
    }
    await world.knowledge.save(
      {
        kind: 'agent',
        runId: 'run-1',
        memberId: 'senior',
        agentKind: 'claude',
        model: 'opus',
      },
      {
        handle: 'steps',
        rev: 1,
        edits: [{ find: 'Old', replace: 'New' }],
        reason: 'r',
      },
      { projectId: PROJECT_A, teamSlug: null },
    );
    const { id } = made.document;
    const revisionId = (await world.knowledge.revisions(id)).revisions.find(
      (revision) => revision.status === 'pending',
    )?.id;
    return { id, revisionId };
  };
  const approve = (revisionId: string | undefined, payload?: object) =>
    app.inject({
      method: 'POST',
      url: `/v1/knowledge/revisions/${revisionId}/approve`,
      ...(payload === undefined ? {} : { payload }),
    });

  it.each([
    ['no body', undefined],
    ['an empty body', {}],
    ['the place it stands in', { place: IN_A }],
  ])('approves a change with %s', async (_, payload) => {
    const { id, revisionId } = await proposed();

    const answer = await approve(revisionId, payload);

    expect(answer.statusCode).toBe(200);
    expect(await world.knowledge.get(id)).toMatchObject({
      rev: 2,
      body: 'New steps.',
    });
  });

  it.each([
    ['no body', undefined],
    ['the place it left', { place: IN_A }],
    ['something that is no place', { place: 'nowhere' }],
  ])(
    'publishes nothing for a document that moved when sent %s, and does for the place it is in',
    async (_, payload) => {
      const { id, revisionId } = await proposed();
      await world.knowledge.manage({
        action: 'move',
        documents: [{ id }],
        to: 'global',
      });

      const refused = await approve(revisionId, payload);

      expect(refused.statusCode).toBeGreaterThanOrEqual(400);
      expect((await world.knowledge.get(id))?.rev).toBe(1);
      expect((await approve(revisionId, { place: 'global' })).statusCode).toBe(
        200,
      );
      expect((await world.knowledge.get(id))?.rev).toBe(2);
    },
  );
});
