import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import {
  SpeechConfigAckDto,
  SpeechConfigDto,
  SpeechPartialDto,
  SpeechStatusDto,
  SpeechTranscriptionDto,
  TranscribeSpeechDto,
} from '../dto/speech.dto';
import { SpeechService } from '../services/speech.service';
import type {
  SpeechConfig,
  SpeechPartial,
  SpeechStatus,
  SpeechTranscription,
} from '../speech.types';

function goneAway(reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  reply.raw.once('close', () => {
    if (!reply.raw.writableFinished) {
      controller.abort();
    }
  });
  return controller.signal;
}

/**
 * Dictation. Every route is the Mac's alone: a phone dictates with its own
 * keyboard, and the gateway proxies the whole of `/v1`.
 */
@Controller('v1/speech')
@UseGuards(DesktopOnlyGuard)
@ApiTags('speech')
@ApiBearerAuth()
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Put('config')
  @ApiOperation({ operationId: 'setSpeechConfig' })
  @ZodResponse({ status: 200, type: SpeechConfigAckDto })
  setConfig(@Body() body: SpeechConfigDto): SpeechConfig {
    return this.speech.setConfig(body);
  }

  @Get('status')
  @ApiOperation({ operationId: 'getSpeechStatus' })
  @ZodResponse({ status: 200, type: SpeechStatusDto })
  status(): SpeechStatus {
    return this.speech.status();
  }

  @Post('prepare')
  @HttpCode(204)
  @ApiOperation({ operationId: 'prepareSpeech' })
  prepare(): void {
    this.speech.prepare();
  }

  /** The words so far of a recording that goes on, sent from where the last answer settled. */
  @Post('partials')
  @HttpCode(200)
  @ApiOperation({ operationId: 'transcribePartialSpeech' })
  @ZodResponse({ status: 200, type: SpeechPartialDto })
  partial(
    @Body() body: TranscribeSpeechDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SpeechPartial> {
    return this.speech.partial(body, goneAway(reply));
  }

  /** The client going away cancels the work. */
  @Post('transcriptions')
  @ApiOperation({ operationId: 'transcribeSpeech' })
  @ZodResponse({ status: 200, type: SpeechTranscriptionDto })
  transcribe(
    @Body() body: TranscribeSpeechDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SpeechTranscription> {
    return this.speech.transcribe(body, goneAway(reply));
  }
}
