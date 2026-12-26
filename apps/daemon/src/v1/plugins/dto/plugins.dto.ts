import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  PluginAdmitsQuerySchema,
  PluginAdmitsSchema,
  PluginApproveRequestSchema,
  PluginBlockListSchema,
  PluginDetailSchema,
  PluginFileContentSchema,
  PluginFileQuerySchema,
  PluginFileSaveRequestSchema,
  PluginListSchema,
  PluginPatchRequestSchema,
  PluginPictureRequestSchema,
  PluginPictureSchema,
  PluginPressRequestSchema,
  PluginPressSchema,
  PluginPreviewSchema,
  PluginProjectBlocksSchema,
  PluginProjectQuerySchema,
  PluginProposalFileQuerySchema,
  PluginRemovedSchema,
  PluginRunRequestSchema,
  PluginRunResultSchema,
  PluginSummarySchema,
} from '../plugins.types';

export class PluginListDto extends createZodDto(PluginListSchema) {}

export class PluginBlockListDto extends createZodDto(PluginBlockListSchema) {}

export class PluginDetailDto extends createZodDto(PluginDetailSchema) {}

export class PluginSummaryDto extends createZodDto(
  z.object(PluginSummarySchema.shape),
) {}

export class PluginRunRequestDto extends createZodDto(PluginRunRequestSchema) {}

export class PluginRunResultDto extends createZodDto(
  z.object(PluginRunResultSchema.shape),
) {}

export class PluginPressRequestDto extends createZodDto(
  PluginPressRequestSchema,
) {}

export class PluginPressDto extends createZodDto(
  z.object(PluginPressSchema.shape),
) {}

export class PluginApproveRequestDto extends createZodDto(
  PluginApproveRequestSchema,
) {}

export class PluginPatchRequestDto extends createZodDto(
  PluginPatchRequestSchema,
) {}

export class PluginFileSaveRequestDto extends createZodDto(
  PluginFileSaveRequestSchema,
) {}

export class PluginRemovedDto extends createZodDto(PluginRemovedSchema) {}
export class PluginProjectBlocksDto extends createZodDto(
  PluginProjectBlocksSchema,
) {}

export class PluginProjectQueryDto extends createZodDto(
  PluginProjectQuerySchema,
) {}

export class PluginFileContentDto extends createZodDto(
  PluginFileContentSchema,
) {}

export class PluginFileQueryDto extends createZodDto(PluginFileQuerySchema) {}

export class PluginProposalFileQueryDto extends createZodDto(
  PluginProposalFileQuerySchema,
) {}

export class PluginPreviewDto extends createZodDto(PluginPreviewSchema) {}

export class PluginPictureRequestDto extends createZodDto(
  PluginPictureRequestSchema,
) {}

export class PluginPictureDto extends createZodDto(PluginPictureSchema) {}

export class PluginAdmitsQueryDto extends createZodDto(
  PluginAdmitsQuerySchema,
) {}

export class PluginAdmitsDto extends createZodDto(PluginAdmitsSchema) {}
