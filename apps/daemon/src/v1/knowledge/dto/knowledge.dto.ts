import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { REPEATED_CREATE_SHAPE } from '../../../utils/repeated-create';
import {
  KnowledgeApproveSchema,
  KnowledgeCountsSchema,
  KnowledgeCreateSchema,
  KnowledgeDocumentSchema,
  KnowledgeExportQuerySchema,
  KnowledgeExportSchema,
  KnowledgeHeadSchema,
  KnowledgeListQuerySchema,
  KnowledgeListSchema,
  KnowledgeMovePreviewQuerySchema,
  KnowledgeMovePreviewSchema,
  KnowledgeMoveSchema,
  KnowledgePatchSchema,
  KnowledgeRemovedSchema,
  KnowledgeRevisionDetailSchema,
  KnowledgeRevisionFiguresSchema,
  KnowledgeRevisionListSchema,
  KnowledgeRevisionRestoreSchema,
  KnowledgeRunSearchQuerySchema,
  KnowledgeRunSearchSchema,
  KnowledgeShownSchema,
} from '../knowledge.types';

export class KnowledgeListQueryDto extends createZodDto(
  KnowledgeListQuerySchema,
) {}

export class KnowledgeListDto extends createZodDto(
  z.object(KnowledgeListSchema.shape),
) {}

export class KnowledgeRunSearchQueryDto extends createZodDto(
  KnowledgeRunSearchQuerySchema,
) {}

export class KnowledgeRunSearchDto extends createZodDto(
  z.object(KnowledgeRunSearchSchema.shape),
) {}

export class KnowledgeCountsDto extends createZodDto(KnowledgeCountsSchema) {}

export class CreateKnowledgeDto extends createZodDto(
  KnowledgeCreateSchema.extend(REPEATED_CREATE_SHAPE),
) {}

export class UpdateKnowledgeDto extends createZodDto(KnowledgePatchSchema) {}

export class KnowledgeDocumentDetailDto extends createZodDto(
  z.object(KnowledgeDocumentSchema.shape),
) {}

export class KnowledgeHeadDetailDto extends createZodDto(
  z.object(KnowledgeHeadSchema.shape),
) {}

export class KnowledgeRemovedDto extends createZodDto(KnowledgeRemovedSchema) {}

export class KnowledgeExportQueryDto extends createZodDto(
  KnowledgeExportQuerySchema,
) {}

export class KnowledgeExportDto extends createZodDto(KnowledgeExportSchema) {}

export class KnowledgeRevisionListDto extends createZodDto(
  KnowledgeRevisionListSchema,
) {}

export class KnowledgeRevisionFiguresDto extends createZodDto(
  KnowledgeRevisionFiguresSchema,
) {}

export class KnowledgeRevisionDetailDto extends createZodDto(
  KnowledgeRevisionDetailSchema,
) {}

export class KnowledgeMovePreviewQueryDto extends createZodDto(
  KnowledgeMovePreviewQuerySchema,
) {}

export class KnowledgeMovePreviewDto extends createZodDto(
  KnowledgeMovePreviewSchema,
) {}

export class MoveKnowledgeDto extends createZodDto(KnowledgeMoveSchema) {}

export class ArchiveAndDeleteKnowledgeDto extends createZodDto(
  KnowledgeShownSchema,
) {}

export class ApproveKnowledgeRevisionDto extends createZodDto(
  KnowledgeApproveSchema,
) {}

export class RestoreKnowledgeRevisionDto extends createZodDto(
  KnowledgeRevisionRestoreSchema,
) {}
