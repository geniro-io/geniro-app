import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import {
  ReportSuggestedReplyDto,
  SuggestedReplyDto,
  SuggestedReplyReportedDto,
} from '../dto/suggested-replies.dto';
import { SuggestedRepliesService } from '../services/suggested-replies.service';
import type {
  SuggestedReplyReported,
  SuggestedReplyWire,
} from '../suggested-replies.types';

/**
 * One thread's suggested reply. Asked for by a client that shows the thread, so
 * a thread nobody looks at spends nothing. Open to paired devices.
 */
@Controller('v1/chats')
@ApiTags('suggested-replies')
@ApiBearerAuth()
export class ThreadSuggestedReplyController {
  constructor(private readonly replies: SuggestedRepliesService) {}

  /** The likely next message, or why there is none. 404 `RUN_NOT_FOUND`. */
  @Post(':runId/suggested-reply')
  @ApiOperation({ operationId: 'suggestReply' })
  @ZodResponse({ status: 201, type: SuggestedReplyDto })
  suggest(@Param('runId') runId: string): Promise<SuggestedReplyWire> {
    return this.replies.suggest(runId);
  }

  @Post(':runId/suggested-reply/:id/outcome')
  @ApiOperation({ operationId: 'reportSuggestedReply' })
  @ZodResponse({ status: 201, type: SuggestedReplyReportedDto })
  report(
    @Param('runId') runId: string,
    @Param('id') id: string,
    @Body() { outcome }: ReportSuggestedReplyDto,
  ): Promise<SuggestedReplyReported> {
    return this.replies.report(runId, id, outcome);
  }
}
