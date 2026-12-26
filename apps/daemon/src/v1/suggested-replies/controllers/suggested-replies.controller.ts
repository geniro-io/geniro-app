import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import {
  SuggestedRepliesStatusDto,
  SuggestedReplyFiguresDto,
} from '../dto/suggested-replies.dto';
import { SuggestedRepliesService } from '../services/suggested-replies.service';
import { SuggestedReplyWriterService } from '../services/suggested-reply-writer.service';
import type {
  SuggestedRepliesStatus,
  SuggestedReplyFigures,
} from '../suggested-replies.types';

/** Whether replies can be suggested and how they did. Open to paired devices. */
@Controller('v1/suggested-replies')
@ApiTags('suggested-replies')
@ApiBearerAuth()
export class SuggestedRepliesController {
  constructor(
    private readonly writers: SuggestedReplyWriterService,
    private readonly replies: SuggestedRepliesService,
  ) {}

  @Get('status')
  @ApiOperation({ operationId: 'suggestedRepliesStatus' })
  @ZodResponse({ status: 200, type: SuggestedRepliesStatusDto })
  status(): SuggestedRepliesStatus {
    return this.writers.status();
  }

  @Get('figures')
  @ApiOperation({ operationId: 'suggestedReplyFigures' })
  @ZodResponse({ status: 200, type: SuggestedReplyFiguresDto })
  figures(): Promise<SuggestedReplyFigures> {
    return this.replies.figures();
  }
}
