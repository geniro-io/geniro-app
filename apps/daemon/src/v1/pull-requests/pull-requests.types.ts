import { z } from 'zod';

import {
  PULL_REQUEST_MERGED_HOWS,
  PullRequestFollowViewSchema,
  RunPullRequestFixSchema,
} from '../agents/chat.types';
import type { Run } from '../runs/entity/run.entity';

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

/** A thread waiting for its pull requests to be merged. */
export interface MergeAsk {
  run: Run;
  prKeys: string[];
}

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

/**
 * A merge the user confirmed and the host carried out, as Electron main reports it.
 *
 * TWIN PARSER: `PullRequestMerger` in `apps/ui/src/main/pull-request-merge.ts`.
 */
export const MergedPullRequestSchema = PullRequestOfRunSchema.extend({
  how: z.enum(PULL_REQUEST_MERGED_HOWS),
  base: z.string().max(1_000),
  skippedReview: z.boolean(),
});
export type MergedPullRequest = z.infer<typeof MergedPullRequestSchema>;
