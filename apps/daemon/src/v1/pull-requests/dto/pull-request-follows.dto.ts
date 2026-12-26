import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  PullRequestFixConfigSchema,
  PullRequestFollowReadingsSchema,
} from '../../agents/chat.types';
import {
  DueFollowsSchema,
  MergedPullRequestSchema,
  PullRequestOfRunSchema,
  RunFixAnswerSchema,
  RunFollowsSchema,
} from '../pull-requests.types';

export class ListPullRequestFollowsQueryDto extends createZodDto(
  z.object({ runId: z.string() }),
) {}

export class RunPullRequestFollowsDto extends createZodDto(RunFollowsSchema) {}

export class DuePullRequestFollowsDto extends createZodDto(DueFollowsSchema) {}

export class ReportPullRequestFollowsDto extends createZodDto(
  PullRequestFollowReadingsSchema,
) {}

export class PullRequestFixConfigDto extends createZodDto(
  PullRequestFixConfigSchema,
) {}

export class SetPullRequestFixDto extends createZodDto(
  PullRequestOfRunSchema.extend({ on: z.boolean() }),
) {}

export class SendPullRequestNewsDto extends createZodDto(
  PullRequestOfRunSchema,
) {}

export class ReportMergeFromGeniroDto extends createZodDto(
  MergedPullRequestSchema,
) {}

export class SetRunPullRequestFixDto extends createZodDto(
  z.object({ on: z.boolean() }),
) {}

export class RunPullRequestFixAnswerDto extends createZodDto(
  RunFixAnswerSchema,
) {}
