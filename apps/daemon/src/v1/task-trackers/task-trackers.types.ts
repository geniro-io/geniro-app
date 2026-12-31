import { z } from 'zod';

import { MCP_SERVER_NAME_MAX } from '../mcp-registry/mcp-registry.types';
import {
  TRACKER_CONNECTION_STATUSES,
  type TrackerConnectionRef,
} from '../mcp-registry/services/mcp-tracker-reads.service';
import { IssueTrackerKindSchema } from '../mcp-registry/utils/issue-trackers';
import { TRACKER_READ_CODES } from '../mcp-registry/utils/tracker-read-error';
import {
  TaskPrioritySchema,
  TaskTrackerStatusSchema,
  TaskTypeSchema,
} from '../tasks/tasks.types';
import { ISSUES_PER_PRESS, TRACKER_STAGES } from './trackers/issue-tracker';

export const TrackerConnectionRefSchema = z
  .object({
    projectId: z
      .string()
      .min(1)
      .max(64)
      .nullable()
      .describe('The project it belongs to; null for a global connection'),
    name: z.string().min(1).max(MCP_SERVER_NAME_MAX),
  })
  .meta({
    id: 'TrackerConnectionRef',
  }) satisfies z.ZodType<TrackerConnectionRef>;

export const TrackerConnectionSchema = z
  .object({
    ref: TrackerConnectionRefSchema,
    kind: IssueTrackerKindSchema,
    title: z.string().describe('The tracker, as a person calls it'),
    status: z.enum(TRACKER_CONNECTION_STATUSES),
  })
  .meta({ id: 'TrackerConnection' });

export const TrackerConnectionsSchema = z.object({
  connections: z.array(TrackerConnectionSchema),
});
export type TrackerConnectionsWire = z.infer<typeof TrackerConnectionsSchema>;

export const TrackerConnectionsQuerySchema = z.object({
  projectId: z.string().min(1).max(64),
});

export const TrackerFailureCodeSchema = z
  .enum([...TRACKER_READ_CODES, 'TRACKER_OFF', 'TRACKER_ISSUE_MISSING'])
  .meta({ id: 'TrackerFailureCode' });
export type TrackerFailureCode = z.infer<typeof TrackerFailureCodeSchema>;

export const TrackerIssueCardSchema = z
  .object({
    taskId: z.string(),
    identifier: z.string().nullable().describe('WEB-12'),
    projectId: z.string(),
    projectName: z.string(),
    linked: z
      .boolean()
      .describe('False for a card somebody filed from the key by hand'),
  })
  .meta({ id: 'TrackerIssueCard' });

export const TrackerStageSchema = z
  .enum(TRACKER_STAGES)
  .meta({ id: 'TrackerStage' });

/** An optional field left out is one the tracker did not send. */
export const TrackerIssueRowSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    url: z.string().nullable(),
    title: z.string(),
    status: TaskTrackerStatusSchema.nullable(),
    stage: TrackerStageSchema.nullable().describe(
      'Where its status stands in the tracker; null when it is closed or not known',
    ),
    updatedAt: z.iso.datetime().nullable(),
    site: z
      .string()
      .nullable()
      .describe('The Jira site it is on, when the sign-in sees several'),
    description: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Its text to read before taking it, shortened; null when it has none',
      ),
    priority: TaskPrioritySchema.optional(),
    type: TaskTypeSchema.optional(),
    labels: z.array(z.string()).optional(),
    dueDate: z.string().nullable().optional().describe('YYYY-MM-DD'),
    project: z.string().nullable().optional(),
    assignee: z.string().nullable().optional(),
    cards: z
      .array(TrackerIssueCardSchema)
      .describe('The live cards of this issue, on every board'),
  })
  .meta({ id: 'TrackerIssueRow' });

export const TrackerIssuesRequestSchema = z.object({
  projectId: z.string().min(1).max(64),
  connection: TrackerConnectionRefSchema,
  query: z.string().trim().min(1).max(200).optional(),
});
export type TrackerIssuesRequest = z.infer<typeof TrackerIssuesRequestSchema>;

export const TrackerIssuesSchema = z.object({
  issues: z.array(TrackerIssueRowSchema),
  more: z.boolean().describe('The tracker holds more than was read'),
  silentSites: z
    .array(z.string())
    .describe('The Jira sites that did not answer'),
  readAt: z.iso.datetime(),
});
export type TrackerIssuesWire = z.infer<typeof TrackerIssuesSchema>;

export const TakeIssuesRequestSchema = z.object({
  projectId: z.string().min(1).max(64),
  connection: TrackerConnectionRefSchema,
  issueIds: z.array(z.string().min(1).max(200)).min(1).max(ISSUES_PER_PRESS),
});
export type TakeIssuesRequest = z.infer<typeof TakeIssuesRequestSchema>;

const TakenIssueSchema = z
  .object({ id: z.string(), taskId: z.string(), issueKey: z.string() })
  .meta({ id: 'TakenIssue' });

export const TakenIssuesSchema = z.object({
  added: z.array(TakenIssueSchema),
  already: z
    .array(TakenIssueSchema)
    .describe('Already on this board: nothing was changed'),
  failed: z.array(z.object({ id: z.string(), code: TrackerFailureCodeSchema })),
});
export type TakenIssuesWire = z.infer<typeof TakenIssuesSchema>;

export const RefreshCardsRequestSchema = z.object({
  taskIds: z.array(z.string().min(1).max(200)).min(1).max(ISSUES_PER_PRESS),
});

export const RefreshedCardsSchema = z.object({
  updated: z.array(z.string()),
  unchanged: z.array(z.string()),
  missing: z.array(z.string()),
  failed: z.array(
    z.object({ taskId: z.string(), code: TrackerFailureCodeSchema }),
  ),
});
export type RefreshedCardsWire = z.infer<typeof RefreshedCardsSchema>;

export const UnlinkCardRequestSchema = z.object({
  taskId: z.string().min(1).max(200),
});
