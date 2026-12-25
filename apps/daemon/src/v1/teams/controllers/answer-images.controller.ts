import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { cameViaRemote } from '../../../auth/remote-marker';
import { AnswerWithImagesDto } from '../../agents/dto/chat.dto';
import { AnswerImagesService } from '../services/answer-images.service';

/**
 * A question answered in words, with or without pictures, in a chat, a team run
 * or the manager's relay of either; every other verdict goes over the socket's `verdict`.
 */
@Controller('v1/chats/:runId/questions')
@ApiTags('chats')
@ApiBearerAuth()
export class AnswerImagesController {
  constructor(private readonly answers: AnswerImagesService) {}

  /** 409 `QUESTION_CLOSED` when nothing waits for this answer any more: neither the answer nor its pictures are sent. */
  @Post(':requestId/answer')
  @HttpCode(204)
  @ApiOperation({ operationId: 'answerWithImages' })
  answer(
    @Param('runId') runId: string,
    @Param('requestId') requestId: string,
    @Body() dto: AnswerWithImagesDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): void {
    this.answers.answer(
      runId,
      requestId,
      { text: dto.answer, images: dto.images, unsentText: dto.unsentAnswer },
      cameViaRemote(headers) ? 'remote' : 'desktop',
    );
  }
}
