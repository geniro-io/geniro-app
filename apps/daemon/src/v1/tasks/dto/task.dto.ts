import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  AttachmentMediaTypeSchema,
  ChatApprovalModeSchema,
  hasControlCharacters,
} from '../../agents/chat.types';
import { RunPlaceSchema } from '../../machines/machines.types';
import { AgentKindSchema } from '../../runs/runs.types';
import {
  TASK_BLOCKED_BY_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_LABEL_MAX,
  TASK_LABELS_MAX,
  TASK_SOURCE_REF_MAX,
  TASK_TITLE_MAX,
  TaskAttachmentSchema,
  TaskAwaitingMergeSchema,
  TaskHandoffSchema,
  TaskPrepareCauseSchema,
  TaskPrioritySchema,
  TaskSourceSchema,
  TaskStatusSchema,
  TaskTypeSchema,
  TaskWireSchema,
  TaskWorkplaceSchema,
} from '../tasks.types';

/**
 * HTTP DTOs for the task routes.
 *
 * Inputs are validated by the global `ZodValidationPipe` the http-server
 * installs; responses are declared with `@ZodResponse` on the controller,
 * which type-checks the handler's return value, serializes it through the
 * schema, and publishes the schema to the OpenAPI document the renderer's
 * client is generated from. A response DTO's ROOT schema carries no
 * `.meta({ id })` — see `chat.dto.ts` for why.
 */

/** A task's title — non-blank after trimming, sanely bounded. */
const taskTitleSchema = z.string().trim().min(1).max(TASK_TITLE_MAX);

/**
 * A label can reach a CLI child's argv inside label instructions, where a
 * control character makes the spawn throw — so it is refused at the door.
 */
const labelsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(TASK_LABEL_MAX)
      .refine(
        (value) => !hasControlCharacters(value),
        'must not contain control characters',
      ),
  )
  .max(TASK_LABELS_MAX);

/**
 * The ids of the cards this card waits on. Whether each one exists, sits on
 * the same board and closes no loop is the service's to check — it needs the
 * board.
 */
const blockedBySchema = z
  .array(z.string().min(1).max(200))
  .max(TASK_BLOCKED_BY_MAX)
  .describe(
    'Ids of cards of the same project this card waits on; the autopilot starts it only once all are done',
  );

/**
 * Which project's board to list.
 *
 * A DTO rather than a bare `@Query('projectId')`, and the difference is not
 * stylistic: the global Zod pipe validates only when the parameter's metatype
 * is a `ZodDto`, so a raw param is passed through untouched. An absent one then
 * arrives as `undefined`, which `ignoreUndefinedInQuery` STRIPS from the filter
 * rather than matching — the existence guard resolved an arbitrary project and
 * the listing returned every task row in the database. `fastify-qs` also parses
 * `?projectId[$ne]=x` into an object, which MikroORM honours as an operator.
 * Both are refused here, before anything reaches the ORM — as a 403, not the
 * 400 the shape suggests: the vendored `ValidationException` carries that
 * status for every malformed body and query in this daemon.
 */
export const listTasksQuerySchema = z.object({
  projectId: z.string().min(1),
});
export class ListTasksQueryDto extends createZodDto(listTasksQuerySchema) {}

export const createTaskSchema = z.object({
  projectId: z.string().min(1),
  type: TaskTypeSchema.optional().describe('Absent is `task`'),
  parentId: z
    .string()
    .min(1)
    .optional()
    .describe('The epic of the same project the card belongs to'),
  title: taskTitleSchema,
  description: z.string().max(TASK_DESCRIPTION_MAX).optional(),
  /** Omitted = `backlog`, where a jotted-down task belongs until it is queued. */
  status: TaskStatusSchema.optional(),
  labels: labelsSchema.optional(),
  blockedBy: blockedBySchema.optional(),
  priority: TaskPrioritySchema.optional(),
  dueDate: z.iso.date().optional(),
  /** Omitted = run in the project's folder. See `Task.folder`. */
  folder: z.string().min(1).optional(),
  /**
   * The run configuration for THIS card, overriding the project's. Omitted
   * throughout means inherit, which is what makes the project's the default —
   * spelled exactly as `createProjectSchema` spells the same six fields.
   */
  agentKind: AgentKindSchema.optional(),
  model: z.string().min(1).optional(),
  effort: z.string().min(1).optional(),
  contextWindow: z.string().min(1).optional(),
  modelParameters: z.record(z.string(), z.string()).optional(),
  approval: ChatApprovalModeSchema.optional(),
  configDir: z.string().min(1).optional(),
  teamSlug: z.string().min(1).optional(),
  agentId: z.string().min(1).optional(),
  createWorktree: z.boolean().optional(),
  location: RunPlaceSchema.optional(),
  source: TaskSourceSchema.optional(),
  sourceRef: z.string().min(1).max(TASK_SOURCE_REF_MAX).optional(),
});
export class CreateTaskDto extends createZodDto(
  createTaskSchema.extend({
    id: z
      .uuid()
      .optional()
      .describe(
        'The id the card takes, chosen by the client; the same request sent again under it is answered with the card it made',
      ),
    earlierIds: z
      .array(z.uuid())
      .max(100)
      .optional()
      .describe(
        'Ids the same draft was sent under before it was changed; while a card one of them made stands, that card is the answer and nothing is made or written',
      ),
  }),
) {}

/**
 * What a client may change about a card — its OWN fields, and nothing of the
 * run working it.
 *
 * `runId`, `worktreePath`, `branch` and `report` are deliberately NOT
 * here, though `UpdateTaskInput` still carries them for the services. They are
 * the two ends of the run<->task edge and the run's own record, and
 * `TaskRunsService` guards every write to them: a synchronous claim, a
 * compare-and-set on the column, and a question put to the RUN rather than to
 * the id. A patch accepting them re-opened all three at once — clearing
 * `runId` on a card whose agent was live let the start path run a second agent
 * against the same worktree. Nothing in the renderer ever sent them; the route
 * simply accepted more than any caller needed, which is the shape a bypass
 * takes.
 */
export const updateTaskSchema = z
  .object({
    type: TaskTypeSchema.optional(),
    parentId: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe(
        'The epic to move the card into; null takes it out of its epic',
      ),
    handoff: TaskHandoffSchema.optional(),
    title: taskTitleSchema.optional(),
    /** Explicit null clears the description; an omitted key leaves it alone. */
    description: z.string().max(TASK_DESCRIPTION_MAX).nullable().optional(),
    /**
     * The description the writer started from (null or empty for none). A card
     * whose description is another one by now refuses the patch
     * `409 TASK_DESCRIPTION_CHANGED` with nothing written; omitted, nothing is
     * checked.
     */
    expectedDescription: z.string().nullable().optional(),
    labels: labelsSchema.optional(),
    /** REPLACES the whole list; [] clears it. */
    blockedBy: blockedBySchema.optional(),
    priority: TaskPrioritySchema.optional(),
    dueDate: z.iso.date().nullable().optional(),
    /**
     * Explicit null hands the card back to the project's folder; an omitted key
     * leaves it alone. NULLABLE where create's is merely optional, because
     * "inherit again" is a thing a user does to a card that already names one
     * and there is no other way to say it.
     */
    folder: z.string().min(1).nullable().optional(),
    /**
     * The run configuration, on `folder`'s own contract above: explicit null
     * hands the field back to the project's default, an omitted key leaves it
     * alone. `updateProjectSchema` spells the same six identically.
     */
    agentKind: AgentKindSchema.nullable().optional(),
    model: z.string().min(1).nullable().optional(),
    effort: z.string().min(1).nullable().optional(),
    contextWindow: z.string().min(1).nullable().optional(),
    modelParameters: z.record(z.string(), z.string()).nullable().optional(),
    approval: ChatApprovalModeSchema.nullable().optional(),
    configDir: z.string().min(1).nullable().optional(),
    teamSlug: z.string().min(1).nullable().optional(),
    agentId: z.string().min(1).nullable().optional(),
    createWorktree: z.boolean().nullable().optional(),
    location: RunPlaceSchema.nullable().optional(),
  })
  .refine(
    ({ expectedDescription: _, ...fields }) =>
      Object.values(fields).some((value) => value !== undefined),
    'a task patch must change at least one field',
  );
export class UpdateTaskDto extends createZodDto(updateTaskSchema) {}

/**
 * A status move, and why it carries the status the caller is moving FROM.
 *
 * The move is conditional: `from` is the status the caller believes the task
 * is currently in, and the service refuses the move when the row disagrees.
 * Two windows can hold the same board and a task is a thing an agent may
 * already be running, so a drag computed against a card that has since moved
 * must lose rather than overwrite. Sending only `to` would make the last
 * writer win, which is the outcome this exists to prevent.
 */
export const moveTaskStatusSchema = z.object({
  from: TaskStatusSchema,
  to: TaskStatusSchema,
});
export class MoveTaskStatusDto extends createZodDto(moveTaskStatusSchema) {}

/**
 * One reorder may name at most this many cards — a deliberate bound on the
 * size of one REQUEST, not a bound on how many cards a column can hold (a
 * project holds as many as it is given). Far past any column a person drags
 * in, every-project columns of several crowded boards included; a column
 * larger than this is refused rather than renumbered in one request.
 */
export const MAX_REORDER_IDS = 10_000;

/**
 * One column's cards in the order a drag left them — the whole arrangement,
 * not a displacement of one card, so replaying it moves nothing twice.
 *
 * A card no longer in `status` is skipped rather than dragged back, and an id
 * naming nothing is ignored; see `TasksService.reorder`.
 */
export const reorderTasksSchema = z.object({
  status: TaskStatusSchema,
  ids: z.array(z.string().min(1).max(200)).min(1).max(MAX_REORDER_IDS),
});
export class ReorderTasksDto extends createZodDto(reorderTasksSchema) {}

/**
 * Which of a card's pull requests has been merged, and when.
 *
 * The URL is the whole address — and it is checked against what this card's
 * run actually captured before anything moves, so a caller cannot end a card
 * by naming a pull request belonging to somebody else's work.
 *
 * `mergedAt` is GitHub's own merge time, and it is REQUIRED even though it may
 * be null: a card that has been Done before can only be ended by a merge that
 * happened after it got there, so "the time is unknown" has to be said rather
 * than left out — and it is refused for such a card. See
 * `TaskMergeService.settleMerged`.
 *
 * TWIN PARSER: sent by `reportMerged` in
 * `apps/ui/src/main/pull-request-merge-watcher.ts`, which holds none of these
 * types. Change one and change the other.
 */
export const reportPullRequestMergedSchema = z.object({
  url: z
    .string()
    .min(1)
    .describe('The pull request, exactly as the awaiting-merge list gave it'),
  mergedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When GitHub says it merged; null when GitHub gave no time. A card that has been Done before is ended only by a merge known to have happened after that',
    ),
});
export class ReportPullRequestMergedDto extends createZodDto(
  reportPullRequestMergedSchema,
) {}

/**
 * The autopilot could not prepare this card's worktree, or its start was
 * refused for good — see `Task.prepareFailedAt` and `RefusedStartsService`.
 *
 * TWIN PARSER: sent by `reportPrepareFailure` in
 * `apps/ui/src/main/autopilot-conductor.ts`, which cuts `reason` to the same
 * `max` (`MAX_PREPARE_FAILURE_CHARS`) so a long git line is never refused —
 * a refused report would leave the card starving the queue again. Change one
 * and change the other.
 */
export const reportPrepareFailureSchema = z.object({
  reason: z
    .string()
    .min(1)
    .max(1000)
    .describe(
      "git's own line for why the worktree could not be made, what is uncommitted in the checkout, or the refusal of the start, shown on the board as the reason the card is held",
    ),
  cause: TaskPrepareCauseSchema.optional().describe(
    'What was not ready; absent is the worktree',
  ),
});
export class ReportPrepareFailureDto extends createZodDto(
  reportPrepareFailureSchema,
) {}

// ── Responses ───────────────────────────────────────────────────────────────

/** One task. */
export class TaskDto extends createZodDto(TaskWireSchema) {}

/** Where a card's next run works, and who works there now. */
export class TaskWorkplaceDto extends createZodDto(TaskWorkplaceSchema) {}

/** One card in review, with the pull requests that could end it. */
export class TaskAwaitingMergeDto extends createZodDto(
  TaskAwaitingMergeSchema,
) {}

/** Acknowledgement of a task delete. */
export const deleteTaskQuerySchema = z.object({
  stopAgent: z
    .stringbool()
    .optional()
    .describe(
      'stop the agent working the task first; without it such a delete is refused 409 TASK_AGENT_WORKING',
    ),
});
export class DeleteTaskQueryDto extends createZodDto(deleteTaskQuerySchema) {}

export class TaskDeletedDto extends createZodDto(
  z.object({
    deleted: z.boolean().describe('True when the task row was removed'),
  }),
) {}

/**
 * The bytes of one picture pasted into a card's description.
 *
 * Base64 on the wire, like the chat composer's own attachments, and bounded
 * where the DECODED size is known — see `TaskAttachmentService.save`.
 */
export const addTaskAttachmentSchema = z.object({
  mediaType: AttachmentMediaTypeSchema,
  data: z.string().min(1).describe('The image bytes, base64-encoded'),
  name: z
    .string()
    .max(200)
    .optional()
    .describe('The file’s own name, when the clipboard carried one'),
});
export class AddTaskAttachmentDto extends createZodDto(
  addTaskAttachmentSchema,
) {}
export class TaskAttachmentDto extends createZodDto(TaskAttachmentSchema) {}

/**
 * A picture the description references, read back for the panel to draw.
 *
 * A QUERY parameter and not a path segment, matching the chat route it shares
 * a reader with: the value is a filesystem path and carries slashes of its own.
 */
export const taskImageQuerySchema = z.object({
  path: z.string().min(1),
});
export class TaskImageQueryDto extends createZodDto(taskImageQuerySchema) {}

/** A file the user picked, bound to a card by PATH — geniro copies nothing. */
export const attachTaskFileSchema = z.object({
  path: z.string().min(1).describe('An absolute path on this machine'),
});
export class AttachTaskFileDto extends createZodDto(attachTaskFileSchema) {}

/**
 * A file UPLOADED onto a card by a device with no path on this machine to
 * offer — see `TaskFilesService.upload`.
 */
export const uploadTaskFileSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(200)
    .describe('The file’s own name, which is what the card lists'),
  data: z.string().min(1).describe('The file’s bytes, base64-encoded'),
});
export class UploadTaskFileDto extends createZodDto(uploadTaskFileSchema) {}
