import { Module } from '@nestjs/common';

import { DesktopOnlyGuard } from '../../auth/desktop-only.guard';
import { SpeechController } from './controllers/speech.controller';
import { SpeechService } from './services/speech.service';
import { SpeechProcessService } from './services/speech-process.service';

/** Dictation (`v1/speech`): a recording in, its text out, on this Mac. */
@Module({
  controllers: [SpeechController],
  providers: [DesktopOnlyGuard, SpeechProcessService, SpeechService],
  exports: [SpeechProcessService],
})
export class SpeechModule {}
