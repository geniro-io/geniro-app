import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import type { RecommendationsTextChange } from '../../agents/chat.types';
import {
  MeasureRecommendationsDto,
  RecommendationsTextChangeDto,
} from '../../agents/dto/chat.dto';
import { TeamInstructionReviewService } from '../services/team-instruction-review.service';

@Controller('v1/chats')
@ApiTags('teams')
@ApiBearerAuth()
export class RecommendationsTextController {
  constructor(private readonly reviews: TeamInstructionReviewService) {}

  /** 404 `RECOMMENDATIONS_NOT_FOUND`, 409 `RECOMMENDATIONS_UNREADABLE`. */
  @Post(':runId/recommendations/text-change')
  @ApiOperation({ operationId: 'measureRecommendationsTextChange' })
  @ZodResponse({ status: 200, type: RecommendationsTextChangeDto })
  measure(
    @Param('runId') runId: string,
    @Body() dto: MeasureRecommendationsDto,
  ): Promise<RecommendationsTextChange> {
    return this.reviews.measureSelection(runId, dto);
  }
}
