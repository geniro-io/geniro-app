import { createZodDto } from 'nestjs-zod';

import {
  StartSystemAnalysisSchema,
  SystemAnalysisListQuerySchema,
  SystemAnalysisListSchema,
  SystemAnalysisScopeAnswerSchema,
  SystemAnalysisScopeQuerySchema,
  SystemApplyResultSchema,
  SystemApplySchema,
} from '../system-analysis.types';

export class SystemAnalysisScopeQueryDto extends createZodDto(
  SystemAnalysisScopeQuerySchema,
) {}
export class SystemAnalysisScopeAnswerDto extends createZodDto(
  SystemAnalysisScopeAnswerSchema,
) {}
export class StartSystemAnalysisDto extends createZodDto(
  StartSystemAnalysisSchema,
) {}
export class SystemAnalysisListQueryDto extends createZodDto(
  SystemAnalysisListQuerySchema,
) {}
export class SystemAnalysisListDto extends createZodDto(
  SystemAnalysisListSchema,
) {}
export class SystemApplyDto extends createZodDto(SystemApplySchema) {}
export class SystemApplyResultDto extends createZodDto(
  SystemApplyResultSchema,
) {}
