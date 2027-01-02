import { Readable } from 'node:stream';

import {
  All,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { BadRequestException, NotFoundException } from '@packages/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  AnswerExternalDto,
  FollowExternalChatQueryDto,
  ListExternalChatsQueryDto,
  ReadExternalChatQueryDto,
  SendExternalMessageDto,
  StartChatHereDto,
  StopExternalChatDto,
} from '../dto/external-api.dto';
import {
  type ExternalAnswered,
  type ExternalChat,
  type ExternalChatPage,
  type ExternalChatReading,
  type ExternalSent,
  type ExternalStopped,
  IDEMPOTENCY_KEY_MAX_CHARS,
} from '../external-api.types';
import { ExternalChatsService } from '../services/external-chats.service';
import { ExternalEventsService } from '../services/external-events.service';
import { AccessKeyGuard, accessKeyOf } from '../utils/access-key.guard';
import { eventStreamOf } from '../utils/event-stream';
import { ExternalErrorFilter } from '../utils/external-error.filter';

/**
 * What a program with an access key reaches, through the gate that checked the
 * key. Its promise is `packages/client/openapi.json`, never the daemon's own
 * document, whose routes change with every release.
 */
@ApiExcludeController()
@Controller('api/v1')
@UseGuards(AccessKeyGuard)
@UseFilters(ExternalErrorFilter)
export class ExternalChatsController {
  constructor(
    private readonly chats: ExternalChatsService,
    private readonly events: ExternalEventsService,
  ) {}

  @Post('chats')
  async start(
    @Req() request: FastifyRequest,
    @Headers('idempotency-key') number: string | undefined,
    @Body() { context, ...asked }: StartChatHereDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ExternalChat> {
    const { chat, created } = await this.chats.start(
      accessKeyOf(request),
      idempotencyKeyOf(number),
      asked,
      context,
    );
    void reply.status(created ? 201 : 200);
    return chat;
  }

  @Get('chats')
  list(@Query() query: ListExternalChatsQueryDto): Promise<ExternalChatPage> {
    return this.chats.list(query);
  }

  @Get('chats/:id')
  read(
    @Param('id') id: string,
    @Query() query: ReadExternalChatQueryDto,
  ): Promise<ExternalChatReading> {
    return this.chats.read(id, query);
  }

  @Get('chats/:id/events')
  async follow(
    @Param('id') id: string,
    @Query() { after }: FollowExternalChatQueryDto,
    @Headers('last-event-id') lastEventId: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    await this.chats.require(id);
    const closed = new AbortController();
    reply.raw.once('close', () => closed.abort());
    void reply
      .headers({
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
      })
      .send(
        Readable.from(
          eventStreamOf(
            this.events.follow(
              id,
              lastEventIdOf(lastEventId) ?? after ?? -1,
              closed.signal,
            ),
          ),
        ),
      );
  }

  @Post('chats/:id/messages')
  @HttpCode(202)
  send(
    @Req() request: FastifyRequest,
    @Param('id') id: string,
    @Headers('idempotency-key') number: string | undefined,
    @Body() { message }: SendExternalMessageDto,
  ): Promise<ExternalSent> {
    return this.chats.send(
      accessKeyOf(request),
      id,
      idempotencyKeyOf(number),
      message,
    );
  }

  @Post('chats/:id/answers')
  @HttpCode(202)
  answer(
    @Param('id') id: string,
    @Body() answer: AnswerExternalDto,
  ): Promise<ExternalAnswered> {
    return this.chats.answer(id, answer);
  }

  @Post('chats/:id/stop')
  @HttpCode(200)
  stop(
    @Param('id') id: string,
    @Body() _nothing: StopExternalChatDto,
  ): Promise<ExternalStopped> {
    return this.chats.stop(id);
  }

  @All('*')
  unknown(): never {
    throw new NotFoundException('NOT_FOUND', 'There is no such address');
  }
}

function idempotencyKeyOf(header: string | undefined): string {
  const key = header?.trim() ?? '';
  if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_CHARS) {
    throw new BadRequestException(
      'IDEMPOTENCY_KEY_REQUIRED',
      `Send an Idempotency-Key header of 1 to ${IDEMPOTENCY_KEY_MAX_CHARS} characters, the same one when you repeat this request`,
    );
  }
  return key;
}

/** What a browser's EventSource sends on its own when it connects again. */
function lastEventIdOf(header: string | undefined): number | undefined {
  if (header === undefined || header.trim() === '') {
    return undefined;
  }
  const parsed = z.coerce.number().int().min(-1).safeParse(header);
  if (!parsed.success) {
    throw new BadRequestException(
      'BAD_CURSOR',
      'Last-Event-ID takes the id of an event',
    );
  }
  return parsed.data;
}
