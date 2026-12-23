import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  SpeechConfigSchema,
  SpeechPartialSchema,
  SpeechStatusSchema,
  SpeechTranscriptionSchema,
  TranscribeSpeechSchema,
} from '../speech.types';

/** What Electron main pushes; replaces whatever the daemon held. */
export class SpeechConfigDto extends createZodDto(SpeechConfigSchema) {}

/** The config the daemon now holds. */
export class SpeechConfigAckDto extends createZodDto(
  z.object(SpeechConfigSchema.shape),
) {}

export class SpeechStatusDto extends createZodDto(SpeechStatusSchema) {}

export class TranscribeSpeechDto extends createZodDto(TranscribeSpeechSchema) {}

export class SpeechPartialDto extends createZodDto(SpeechPartialSchema) {}

export class SpeechTranscriptionDto extends createZodDto(
  SpeechTranscriptionSchema,
) {}
