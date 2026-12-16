import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  PULL_REQUESTS_DUE_MAX,
  PullRequestStandingSchema,
} from '../chat.types';

/**
 * A pull request as Electron main asks its host about it: `kind`, `host` and
 * `path` only for a GitLab one.
 *
 * TWIN PARSER: `readRef` in `apps/ui/src/main/pull-request-refs.ts`.
 */
const PullRequestRefSchema = z.object({
  owner: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  url: z.string(),
  kind: z.enum(['github', 'gitlab']).optional(),
  host: z.string().optional(),
  path: z.string().optional(),
});

export class DuePullRequestDto extends createZodDto(PullRequestRefSchema) {}

export class ReportPullRequestStandingsDto extends createZodDto(
  z.object({
    readings: z
      .array(
        z.object({
          pullRequest: PullRequestRefSchema,
          standing: PullRequestStandingSchema.nullable(),
        }),
      )
      .max(PULL_REQUESTS_DUE_MAX),
  }),
) {}
