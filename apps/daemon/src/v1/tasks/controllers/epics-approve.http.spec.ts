import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { HttpServerModule } from '@packages/http-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpBootstrapModule } from '../../../__tests__/http-bootstrap.module';
import type { EpicWire } from '../epics.types';
import { EpicsService } from '../services/epics.service';
import { EpicsController } from './epics.controller';

const EPIC: EpicWire = {
  taskId: 'e1',
  revision: 3,
  doneWhen: [],
  proposal: null,
  lastDeclined: null,
  check: null,
};

/** The approve route over a real server and the app's own validation. */
describe('POST /v1/epics/:epicId/plans/:revision/approve', () => {
  const approve = vi.fn<EpicsService['approve']>();
  let app: NestFastifyApplication;

  beforeEach(async () => {
    approve.mockReset().mockResolvedValue(EPIC);
    @Module({
      imports: [HttpBootstrapModule, HttpServerModule.forRoot({})],
      controllers: [EpicsController],
      providers: [{ provide: EpicsService, useValue: { approve } }],
    })
    class EpicsHttpModule {}
    app = await NestFactory.create<NestFastifyApplication>(
      EpicsHttpModule,
      new FastifyAdapter(),
      { logger: false, abortOnError: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => app.close());

  it.each([
    ['no body', undefined, undefined],
    ['an empty body', {}, undefined],
    ['a start', { start: true }, true],
  ])('starts the tasks only when asked to: %s', async (_, payload, start) => {
    const answer = await app.inject({
      method: 'POST',
      url: '/v1/epics/e1/plans/3/approve',
      ...(payload === undefined ? {} : { payload }),
    });

    expect(answer.statusCode).toBeLessThan(300);
    expect(approve.mock.calls).toEqual([['e1', 3, start]]);
  });
});
