import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  ReportSuggestedReplySchema,
  SuggestedRepliesConfigSchema,
  SuggestedRepliesStatusSchema,
  SuggestedReplyFiguresSchema,
  SuggestedReplyReportedSchema,
  SuggestedReplySchema,
} from '../suggested-replies.types';

/** The settings Electron main pushes; replaces whatever the daemon held. */
export class SuggestedRepliesConfigDto extends createZodDto(
  SuggestedRepliesConfigSchema,
) {}

/** The settings the daemon now holds. */
export class SuggestedRepliesConfigAckDto extends createZodDto(
  z.object(SuggestedRepliesConfigSchema.shape),
) {}

export class SuggestedRepliesStatusDto extends createZodDto(
  SuggestedRepliesStatusSchema,
) {}

export class SuggestedReplyDto extends createZodDto(SuggestedReplySchema) {}

export class ReportSuggestedReplyDto extends createZodDto(
  ReportSuggestedReplySchema,
) {}

export class SuggestedReplyReportedDto extends createZodDto(
  SuggestedReplyReportedSchema,
) {}

export class SuggestedReplyFiguresDto extends createZodDto(
  SuggestedReplyFiguresSchema,
) {}
