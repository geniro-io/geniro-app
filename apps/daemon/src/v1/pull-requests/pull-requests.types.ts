import { z } from 'zod';

import {
  PullRequestFollowViewSchema,
  RunPullRequestFixSchema,
} from '../agents/chat.types';

/**
 * A pull request as Electron main asks its host about it: `kind`, `host` and
 * `path` only for a GitLab one.
 *
 * TWIN PARSER: `readRef` in `apps/ui/src/main/pull-request-refs.ts`.
 */
const FollowedRefSchema = z.object({
  owner: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  url: z.string(),
  kind: z.enum(['github', 'gitlab']).optional(),
  host: z.string().optional(),
  path: z.string().optional(),
});

export const DueFollowsSchema = z.object({
  follows: z.array(
    z.object({ followId: z.string(), pullRequest: FollowedRefSchema }),
  ),
  anyOpen: z
    .boolean()
    .describe(
      'some pull request is still followed for a thread on the desk, so the daemon is held open between readings',
    ),
});
export type DueFollows = z.infer<typeof DueFollowsSchema>;

export const RunFollowsSchema = z.object({
  follows: z.array(PullRequestFollowViewSchema),
});
export type RunFollows = z.infer<typeof RunFollowsSchema>;

export const RunFixAnswerSchema = RunFollowsSchema.extend({
  fix: RunPullRequestFixSchema,
});
export type RunFixAnswer = z.infer<typeof RunFixAnswerSchema>;

export const PullRequestOfRunSchema = z.object({
  runId: z.string(),
  url: z.string().max(2_000),
});
