import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { HttpServerModule } from '@packages/http-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HttpBootstrapModule } from '../../../__tests__/http-bootstrap.module';
import {
  knowledgeWorld,
  PROJECT_A,
  PROJECT_B,
} from '../__tests__/knowledge-world';
import type { KnowledgeList } from '../knowledge.types';
import { KnowledgeService } from '../services/knowledge.service';
import { KnowledgeController } from './knowledge.controller';

/** The list's filters as an address carries them, where one place is a string and several are a list. */
describe('GET /v1/knowledge', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let app: NestFastifyApplication;

  beforeEach(async () => {
    world = await knowledgeWorld();
    for (const place of [
      'global',
      `project:${PROJECT_A}`,
      `project:${PROJECT_B}`,
    ]) {
      await world.knowledge.create({
        place,
        handle: 'steps',
        title: 'Steps',
        whenToRead: 'Always.',
        body: place,
      });
    }
    @Module({
      imports: [HttpBootstrapModule, HttpServerModule.forRoot({})],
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

  const get = (query: string) =>
    app.inject({ method: 'GET', url: `/v1/knowledge?${query}` });
  const placesOf = async (query: string) =>
    (await get(query))
      .json<KnowledgeList>()
      .documents.map((row) => row.place)
      .sort();

  it('takes one place, several, and the filters with them', async () => {
    const a = `project:${PROJECT_A}`;
    expect(await placesOf(`place=${a}`)).toEqual([a]);
    expect(await placesOf(`place=${a}&place=global`)).toEqual(['global', a]);
    expect(await placesOf('place=global&read=never&listed=true')).toEqual([
      'global',
    ]);
    expect(await placesOf('read=last_7_days')).toEqual([]);
  });

  it.each(['place=nowhere', 'place=global&place=nowhere', 'read=yesterday'])(
    'refuses %s',
    async (query) => {
      expect((await get(query)).statusCode).toBeGreaterThanOrEqual(400);
    },
  );
});
