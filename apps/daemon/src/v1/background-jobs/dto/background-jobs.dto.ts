import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  BackgroundAllowancesQuerySchema,
  BackgroundAllowancesSchema,
  BackgroundJobListQuerySchema,
  BackgroundJobListSchema,
  BackgroundJobsRunSchema,
  RunBackgroundJobsSchema,
} from '../background-jobs.types';

export class BackgroundJobListQueryDto extends createZodDto(
  BackgroundJobListQuerySchema,
) {}

export class BackgroundJobListDto extends createZodDto(
  z.object(BackgroundJobListSchema.shape),
) {}

export class RunBackgroundJobsDto extends createZodDto(
  RunBackgroundJobsSchema,
) {}

export class BackgroundJobsRunDto extends createZodDto(
  BackgroundJobsRunSchema,
) {}

export class BackgroundAllowancesQueryDto extends createZodDto(
  BackgroundAllowancesQuerySchema,
) {}

export class BackgroundAllowancesDto extends createZodDto(
  BackgroundAllowancesSchema,
) {}
