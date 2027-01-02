import {
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UseFilters } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';

import { StartChatDto } from '../dto/external-api.dto';
import type { StartFolder } from '../external-api.types';
import { ExternalChatsService } from '../services/external-chats.service';
import { AccessKeyGuard, accessKeyOf } from '../utils/access-key.guard';
import { ExternalErrorFilter } from '../utils/external-error.filter';

/** For the gate alone, before it passes a start on: outside `api/v1`, which is all a key opens. */
@ApiExcludeController()
@Controller('v1/external-chats')
@UseGuards(AccessKeyGuard)
@UseFilters(ExternalErrorFilter)
export class ExternalStartsController {
  constructor(private readonly chats: ExternalChatsService) {}

  @Post('folder')
  folder(
    @Req() request: FastifyRequest,
    @Headers('idempotency-key') number: string | undefined,
    @Body() asked: StartChatDto,
  ): Promise<StartFolder> {
    return this.chats.startFolder(accessKeyOf(request), number ?? '', asked);
  }
}
