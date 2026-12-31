import { z } from 'zod';

import {
  type ChatApprovalMode,
  ChatApprovalModeSchema,
  GoalProofCountSchema,
  RunPullRequestSchema,
  TaskStageLineSchema,
} from '../agents/chat.types';
import type { AgentOptionsSnapshot } from '../agents/utils/agent-options';
import {
  ISSUE_TRACKER_KINDS,
  IssueTrackerKindSchema,
} from '../mcp-registry/utils/issue-trackers';
import {
  type AgentKind,
  AgentKindSchema,
  RunStatusSchema,
  TaskRunPlaceSchema,
} from '../runs/runs.types';
import type { TriggerSource } from '../triggers/triggers.types';

/**
 * The board's columns, and the whole vocabulary a task's status may take.
 *
 * Fixed rather than per-project, deliberately: a provider adapter (Linear,
 * Jira) maps ONTO this set and never the reverse, so a column one user
 * invented on one board would be a mapping target that exists nowhere else.
 *
 * `failed` is a status of the TASK, not a reading of its last run. The
 * autopilot's breaker needs somewhere to park a task that keeps failing —
 * left in the intake column it would be picked up again on the next sweep,
 * and again after that.
 */
export const TASK_STATUSES = [
  'backlog',
  'todo',
  'in_progress',
  'in_review',
  'done',
  'failed',
  'canceled',
] as const;
export const TaskStatusSchema = z
  .enum(TASK_STATUSES)
  .meta({ id: 'TaskStatus' });
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

/** The columns whose cards are closed: they hold nobody back and are worked no more. */
export function isClosedStatus(status: string): boolean {
  return status === 'done' || status === 'canceled';
}

/**
 * What a card is. `epic` is a goal made of other cards: no agent works it as a
 * task, and only its plan and its final check are runs of their own.
 */
export const TASK_TYPES = [
  'feature',
  'improvement',
  'bug',
  'task',
  'research',
  'epic',
] as const;
export const TaskTypeSchema = z.enum(TASK_TYPES).meta({ id: 'TaskType' });
export type TaskType = z.infer<typeof TaskTypeSchema>;

/** The note a finished task of an epic leaves for the tasks after it. */
export const TASK_HANDOFF_FIELD_MAX = 2_000;
const handoffField = z.string().trim().max(TASK_HANDOFF_FIELD_MAX);
export const TaskHandoffSchema = z
  .object({
    changed: handoffField.min(1).describe('What this task changed'),
    follow: handoffField.describe('What the next tasks must follow'),
    leftPlan: handoffField.describe(
      'Where the work left the plan; empty when it did not',
    ),
  })
  .meta({ id: 'TaskHandoff' });
export type TaskHandoff = z.infer<typeof TaskHandoffSchema>;

/**
 * Who filed a task: this app, or a system analysis. A card taken from an issue
 * tracker is `geniro` too, and its link is `TaskWire.tracker`: an older build on
 * the same database refuses a whole board holding a value it does not know.
 */
export const TASK_SOURCES = ['geniro', 'system_analysis'] as const;

/** Who asked to start a card: the command center's manager, or a system analysis's Implement right away. */
export type TaskStartRequestKind = 'manager' | 'analysis';
export const TaskSourceSchema = z.enum(TASK_SOURCES).meta({ id: 'TaskSource' });
export type TaskSource = z.infer<typeof TaskSourceSchema>;

/**
 * One file bound to a card, as it is listed and as the agent is told about it.
 *
 * A file the USER picks is a REFERENCE to where it already is, never a copy:
 * they attach the archive or spreadsheet they are working ON, so a copy would
 * go stale the moment they edit it. Moving the file breaks the link, which is
 * visible (the row states the path) rather than silent. Removing such an entry
 * removes the reference and never the file: geniro did not put it there.
 *
 * What geniro STORES under the card — a phone's upload, a file or screenshot
 * an agent named — is a copy, because its source is reaped or unreachable;
 * those go with their reference and with the card.
 *
 * The pictures pasted INTO a description are a different thing and are
 * deliberately not listed here — those arrive as bytes with no path at all,
 * are written by geniro, and are already visible where they belong, inline in
 * the prose.
 */
export const TaskFileSchema = z
  .object({
    id: z.string().describe('Stable within this card, so a row can be removed'),
    name: z.string().describe('The file’s own name, for the list'),
    path: z.string().describe('Where it is on this machine'),
    bytes: z
      .number()
      .int()
      .nullable()
      .describe('Its size when it was attached — null if it could not be read'),
  })
  .meta({ id: 'TaskFile' });
export type TaskFileWire = z.infer<typeof TaskFileSchema>;

/**
 * How many files one card may carry. The agent's first message names at most
 * {@link TASK_PROMPT_FILES_SHOWN} of them, so the cap bounds the card, not the prompt.
 */
export const TASK_FILES_MAX = 300;

/**
 * The largest file geniro stores under a card: one a phone UPLOADS (it exists
 * nowhere the agent could open it), or one an agent's board tool COPIES onto it.
 * Decoded bytes; base64 on the wire keeps an upload well inside the daemon's
 * own request ceiling.
 */
export const TASK_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

/** The bytes geniro may store under one card, every copy and upload counted. */
export const TASK_STORED_BYTES_MAX = 500 * 1024 * 1024;

/** How many of a card's files its agent's first message lists by path. */
export const TASK_PROMPT_FILES_SHOWN = 50;

/** A path an agent asked to copy onto a card, and why it was not. */
export interface CardCopyRefusal {
  readonly path: string;
  readonly reason: string;
  /** The refusal's error code, when it carries one. */
  readonly code: string | null;
}

/** What became of the paths an agent asked to copy onto a card: each copied one's card path, and each refusal. */
export interface CardCopyOutcome {
  readonly copied: ReadonlyMap<string, string>;
  readonly refused: readonly CardCopyRefusal[];
}

/** A local file judged fit to copy onto a card, open for reading; whoever holds it closes `fd`. */
export interface OpenedCardFile {
  readonly source: string;
  readonly name: string;
  readonly fd: number;
  readonly size: number;
}

/** A task's title — non-blank after trimming, sanely bounded. */
export const TASK_TITLE_MAX = 200;

/**
 * How long a task's free text may be.
 *
 * Bounded here rather than left to Fastify's `bodyLimit`, which is ~54MB and
 * would let one description become a 54MB TEXT column. `description` is
 * heading for an agent's brief, so it is the daemon's to bound independently
 * of whatever the client allows.
 */
export const TASK_DESCRIPTION_MAX = 20_000;

/**
 * The extra words a user may add to ONE press of Run.
 *
 * The description's own bound: it is the same kind of text — a brief for the
 * agent — written in the same box, and a press that could carry more than the
 * card itself would be the odd one out.
 */
export const TASK_RUN_PROMPT_MAX = TASK_DESCRIPTION_MAX;
export const TASK_SOURCE_REF_MAX = 200;

/** How many labels one task may carry, and how long each may be. */
export const TASK_LABELS_MAX = 20;
export const TASK_LABEL_MAX = 40;

/** How many cards one card may wait on. */
export const TASK_BLOCKED_BY_MAX = 50;

/**
 * The run configuration a card inherits from its project when its own field is
 * empty (see `resolveRunTarget` for how the levels combine).
 */
export const TASK_RUN_CONFIG_FIELDS = [
  'folder',
  'agentKind',
  'model',
  'effort',
  'approval',
  'configDir',
  'teamSlug',
  'agentId',
  'createWorktree',
] as const;

/**
 * The columns the autopilot can take cards from: every one but `done` and
 * `canceled`, whose cards are closed work. A project saved with `done` keeps it
 * and starts nothing.
 */
export const AutopilotIntakeStatusSchema = TaskStatusSchema.exclude([
  'done',
  'canceled',
]).meta({ id: 'AutopilotIntakeStatus' });

/** Why the autopilot could not start a card: its worktree could not be made, the checkout it works in holds uncommitted changes, or the daemon refused the start. */
export const TaskPrepareCauseSchema = z
  .enum(['worktree', 'checkout', 'start'])
  .meta({ id: 'TaskPrepareCause' });
/** What a card's row remembers and the autopilot tries again by itself; a refused start is held in memory. */
export type TaskPrepareCause = Exclude<
  z.infer<typeof TaskPrepareCauseSchema>,
  'start'
>;

/** A thread at work in a folder a card would run in. */
export const WorkingThreadSchema = z
  .object({
    runId: z.string(),
    title: z.string().nullable(),
    taskIdentifier: z
      .string()
      .nullable()
      .describe(
        'The key of the card it works (WEB-41); null for a thread with none',
      ),
  })
  .meta({ id: 'WorkingThread' });
export type WorkingThread = z.infer<typeof WorkingThreadSchema>;

export const TaskExistingFolderSchema = z
  .object({
    folder: z.string(),
    worktreeOf: z
      .string()
      .nullable()
      .describe(
        'The repository the folder is a linked worktree of; null for any other folder',
      ),
    branch: z
      .string()
      .nullable()
      .describe(
        'What the folder has checked out now; null for a detached HEAD or a folder in no repository',
      ),
  })
  .meta({ id: 'TaskExistingFolder' });
export type TaskExistingFolder = z.infer<typeof TaskExistingFolderSchema>;

/**
 * Where a card's next run works.
 *
 * TWIN PARSER: read by `readWorkplace` in
 * `apps/ui/src/main/task-run-start.ts`. Change one and change the other.
 */
export const TaskWorkplaceSchema = z.object({
  place: z
    .enum(['worktree', 'checkout', 'thread', 'machine'])
    .meta({ id: 'TaskWorkplaceKind' })
    .describe(
      "A git worktree of the card's own; the checkout its folder already is; for an attached card, the folder of its thread; or another machine, which cuts one there",
    ),
  folder: z
    .string()
    .describe("The card's own folder if it names one, else the project's"),
  repository: z.boolean().describe('Whether the folder is in a git repository'),
  cutsWorktrees: z
    .boolean()
    .describe(
      'Whether a git worktree can be cut from the folder; false for an existing folder in no repository, where createWorktree changes nothing',
    ),
  branch: z
    .string()
    .nullable()
    .describe(
      'What the folder has checked out; null for a detached HEAD or a folder in no repository',
    ),
  mainBranch: z
    .boolean()
    .describe(
      'Whether that branch is a main one, where the agent leaves its changes uncommitted',
    ),
  continues: z
    .boolean()
    .describe(
      'Whether a Run now goes on in the chat the card already has, rather than starting a new one',
    ),
  workingThreads: z
    .array(WorkingThreadSchema)
    .describe(
      "The threads at work in that checkout right now, the card's own left out; always empty when the run gets a worktree or continues a thread",
    ),
  existing: TaskExistingFolderSchema.nullable().describe(
    "The folder the card's next run already has: its standing copy, or the folder of the thread it is attached to; null where a run cuts a new copy or works in the folder itself, and for an attached thread whose folder is gone",
  ),
  location: z
    .string()
    .nullable()
    .describe(
      'The server a `machine` run goes to, as `machine:<id>`; null for this Mac',
    ),
});
export type TaskWorkplaceWire = z.infer<typeof TaskWorkplaceSchema>;

/**
 * How long, at most, before an armed autopilot starts work on a card that
 * landed in its intake column — the Electron conductor's tick.
 *
 * TWIN: `TICK_INTERVAL_MS` in `apps/ui/src/main/autopilot-conductor.ts`, which
 * the daemon cannot import. Change one and change the other.
 */
export const AUTOPILOT_PICKUP_SECONDS = 20;

/** How many cards one `list_tasks` board-tool answer holds, by default and at most. */
export const BOARD_LIST_TASKS_DEFAULT_LIMIT = 50;
export const BOARD_LIST_TASKS_MAX_LIMIT = 200;

/** How long one agent report may be — the description's own ceiling. */
export const TASK_REPORT_MAX = TASK_DESCRIPTION_MAX;

/** What an instruction is attached to: a label any card may carry, or a task type. */
export const InstructionKindSchema = z
  .enum(['label', 'type'])
  .meta({ id: 'InstructionKind' });
export type InstructionKind = z.infer<typeof InstructionKindSchema>;

/**
 * Instructions attached to one task LABEL or TYPE, on the wire.
 *
 * No `.meta({ id })` on this ROOT, on `TaskWireSchema`'s own rule: it backs an
 * array response DTO (`GET /v1/label-instructions`), and an id here would
 * register the component under that name while the array response still points
 * at the DTO class — the dangling `$ref` `setupSwagger` fails the document
 * request on.
 */
export const LabelInstructionWireSchema = z.object({
  id: z.string(),
  projectId: z
    .string()
    .nullable()
    .describe(
      'The project this instruction is scoped to; null means every project',
    ),
  kind: InstructionKindSchema.describe(
    'Whether `label` names a label or a task type',
  ),
  label: z.string(),
  instructions: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type LabelInstructionWire = z.infer<typeof LabelInstructionWireSchema>;

/**
 * A task's priority.
 *
 * A NAMED value rather than a number, so a row reads for itself in the database
 * and a client cannot mistake the direction of the scale — the one thing an
 * integer priority reliably gets wrong is which end is urgent.
 *
 * `none` leads the list because it is the DEFAULT: an untriaged task has to be
 * distinguishable from one somebody deliberately marked low. The renderer owns
 * display order; this array is the vocabulary, not a ranking.
 */
export const TASK_PRIORITIES = [
  'none',
  'urgent',
  'high',
  'medium',
  'low',
] as const;
export const TaskPrioritySchema = z
  .enum(TASK_PRIORITIES)
  .meta({ id: 'TaskPriority' });
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/**
 * One task on the wire.
 *
 * No `.meta({ id })` on this ROOT: it backs an array response DTO, and an id
 * here would register the component under that name while the array response
 * still points at the DTO class — the dangling `$ref` `setupSwagger` fails the
 * document request on.
 */
/** One card another card waits on, as the waiting card's wire names it. */
export const TaskBlockerSchema = z
  .object({
    id: z.string(),
    number: z
      .number()
      .int()
      .nullable()
      .describe('The blocking card’s number within the project'),
    title: z.string(),
    status: TaskStatusSchema,
  })
  .meta({ id: 'TaskBlocker' });
export type TaskBlocker = z.infer<typeof TaskBlockerSchema>;

/** The epic a card belongs to, as the card's own wire names it. */
export const TaskParentSchema = z
  .object({
    id: z.string(),
    number: z.number().int().nullable(),
    title: z.string(),
  })
  .meta({ id: 'TaskParent' });
export type TaskParent = z.infer<typeof TaskParentSchema>;

export const EPIC_PHASES = [
  'draft',
  'planning',
  'plan_ready',
  'working',
  'check_waiting',
  'checking',
  'checked',
  'done',
  'canceled',
] as const;
export const EpicPhaseSchema = z.enum(EPIC_PHASES).meta({ id: 'EpicPhase' });
export type EpicPhase = z.infer<typeof EpicPhaseSchema>;

/** What an epic waits on its user for. */
export const EpicNeedSchema = z
  .enum(['approve', 'check'])
  .meta({ id: 'EpicNeed' });
export type EpicNeed = z.infer<typeof EpicNeedSchema>;

export const EpicSummarySchema = z
  .object({
    phase: EpicPhaseSchema,
    needs: EpicNeedSchema.nullable().describe(
      'What the epic waits on the user for: a plan or a change of it to approve, or the finished whole to look at; null for nothing',
    ),
    done: z.number().int().describe('Its tasks that are done'),
    total: z.number().int().describe('Its tasks that were not canceled'),
    proposal: z
      .object({
        revision: z.number().int(),
        tasks: z.number().int().describe('The tasks it would create'),
        change: z
          .boolean()
          .describe('Whether a plan was approved before this one'),
      })
      .nullable()
      .describe('The plan or change an agent proposed and nobody answered'),
    unmet: z
      .number()
      .int()
      .nullable()
      .describe(
        'How many conditions the last whole-epic check found not met; null before one finished',
      ),
    unchecked: z
      .number()
      .int()
      .nullable()
      .describe(
        'How many conditions that check could not check; null before one finished',
      ),
    runId: z
      .string()
      .nullable()
      .describe('The thread planning or checking the epic, the newest one'),
  })
  .meta({ id: 'EpicSummary' });
export type EpicSummary = z.infer<typeof EpicSummarySchema>;

export const TaskTrackerStatusSchema = z
  .object({
    name: z.string(),
    kind: z.enum(['open', 'started', 'done', 'canceled', 'unknown']),
  })
  .meta({ id: 'TaskTrackerStatus' });
export type TaskTrackerStatus = z.infer<typeof TaskTrackerStatusSchema>;

/** The issue a linked card was taken from, as last read. */
export const TaskTrackerSchema = z
  .object({
    kind: IssueTrackerKindSchema,
    key: z.string().describe('The issue key, ENG-142'),
    url: z.string().nullable(),
    status: TaskTrackerStatusSchema.nullable().describe(
      "The issue's status in the tracker; the card's own column never follows it",
    ),
    readAt: z.iso.datetime().describe('When it was last read'),
    missing: z
      .boolean()
      .describe('The last read found no such issue, or no access to it'),
    cut: z
      .boolean()
      .describe('The description was shortened or lost its markup'),
  })
  .meta({ id: 'TaskTracker' });
export type TaskTracker = z.infer<typeof TaskTrackerSchema>;

export const TaskWireSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  type: TaskTypeSchema,
  parent: TaskParentSchema.nullable().describe(
    'The epic this card belongs to; null for a card of no epic',
  ),
  step: z
    .number()
    .int()
    .nullable()
    .describe(
      "Which step of its epic's plan the card is on, counted from what it waits for; null for a card of no epic",
    ),
  handoff: TaskHandoffSchema.nullable().describe(
    'The note the finished task leaves for the later tasks of its epic',
  ),
  epic: EpicSummarySchema.nullable().describe(
    'Where the epic stands; null for a card that is no epic',
  ),
  title: z.string(),
  number: z
    .number()
    .int()
    .nullable()
    .describe('This card’s number within its project — the 12 of GEN-12'),
  description: z.string().nullable(),
  attachments: z
    .array(TaskFileSchema)
    .describe('Files bound to this card, in the order they were attached'),
  status: TaskStatusSchema,
  labels: z.array(z.string()),
  blockedBy: z
    .array(TaskBlockerSchema)
    .describe(
      'The cards of the same project this card waits on, in the order they were set; a deleted card is left out. The autopilot does not start this card until every one is done or canceled — a Run press still does',
    ),
  source: TaskSourceSchema,
  sourceRef: z
    .string()
    .nullable()
    .describe(
      'The key of the issue a linked card was taken from, or the reference whoever filed the card gave; null for a card with neither',
    ),
  tracker: TaskTrackerSchema.nullable().describe(
    'The issue this card is linked to: its title and description come from there and are changed only there; null for an ordinary card',
  ),
  folder: z
    .string()
    .nullable()
    .describe(
      "The folder this task's agent works in; null means take the project's, which is the default rather than the law",
    ),
  agentKind: AgentKindSchema.nullable().describe(
    "The agent this card runs on; null means take the project's",
  ),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  contextWindow: z.string().nullable(),
  modelParameters: z
    .record(z.string(), z.string())
    .describe(
      "Every other model setting this card runs with, keyed by the CLI's own parameter id; {} means take the project's",
    ),
  approval: ChatApprovalModeSchema.nullable(),
  configDir: z.string().nullable(),
  teamSlug: z
    .string()
    .nullable()
    .describe(
      "A team to run this card through instead of a single agent; null means take the project's",
    ),
  agentId: z
    .string()
    .nullable()
    .describe(
      'A saved agent to run this card, with its own model, approval and account',
    ),
  createWorktree: z
    .boolean()
    .nullable()
    .describe(
      "Whether this card's run gets a git worktree of its own; false works in the folder's current checkout; null means take the project's",
    ),
  location: z
    .string()
    .nullable()
    .describe(
      "Where this card's runs work: `mac`, or a server's `machine:<id>`; null is where its agent does, else its project",
    ),
  branch: z
    .string()
    .nullable()
    .describe('The branch an agent works this task on; null until one runs'),
  worktreePath: z
    .string()
    .nullable()
    .describe(
      "The folder the agent works in: the worktree that branch is checked out in, or the task's own folder when it runs in no worktree; null until one runs",
    ),
  workplace: TaskRunPlaceSchema.nullable().describe(
    "Whether the card's run works in a worktree of its own, in the folder's current checkout or in a folder in no git repository; null until one runs, and for a card attached to a thread",
  ),
  runId: z
    .string()
    .nullable()
    .describe('The chat run currently serving this task, if any'),
  runAttached: z
    .boolean()
    .describe(
      'Whether runId is a thread attach_task linked to this card, still not archived: it works in its own folder, so a Run press continues it there and no worktree is made for the card',
    ),
  attachedRunEnding: RunStatusSchema.nullable().describe(
    "How the attached thread's last turn ended (failed or cancelled) when attach_task linked it, while the thread has not worked since: that ending is the thread's history, not the card's; null otherwise",
  ),
  startRequest: z
    .object({
      requestedAt: z.iso.datetime(),
      approvedAt: z.iso
        .datetime()
        .nullable()
        .describe('When the user pressed Start; null while the card waits'),
    })
    .nullable()
    .describe(
      "The command center manager's open request to start this card, from `start_thread`; null once it started, was declined or failed",
    ),
  report: z
    .string()
    .nullable()
    .describe(
      "The agent's report on this card, as markdown — sent by the agent through the update_task board tool; null until it sends one",
    ),
  reportedAt: z.iso
    .datetime()
    .nullable()
    .describe('When the report was last written; null while there is none'),
  /**
   * The pull requests this card's RUN opened — the result of the work, drawn on
   * the card rather than left in the conversation that produced it.
   *
   * Read from the run on every projection instead of stored on the task, and
   * that is the whole design: `PullRequestCaptureService` already keeps this
   * for every run there is, out of the transcript's own `gh pr create` calls,
   * and a second copy on the card would be a stale answer beside a live one
   * the moment a follow-up turn opened another. So a card OWNS no pull request
   * — it owns the run, and the run owns these.
   *
   * Empty when the card has never been run, when its run opened none, and when
   * the run it named has since been deleted. None of the three is worth telling
   * apart here: each of them is a card with nothing to show.
   *
   * Oldest first, as the run stores them; the renderer reverses for display,
   * where the last thing a run did is what its reader is looking for.
   */
  pullRequests: z
    .array(RunPullRequestSchema)
    .describe(
      "Pull requests the task's run opened, oldest first, as captured from the agent output",
    ),
  stage: TaskStageLineSchema.nullable().describe(
    "Where the task's team run stands in its stage graph; null when it has no run or no stages",
  ),
  proof: GoalProofCountSchema.nullable().describe(
    "How many goals of the task's run are proven, as its thread counts them; null when it has no run or none of its goals has a check",
  ),
  position: z
    .number()
    .int()
    .describe(
      'Order within the column, ascending and unique — gaps are expected, since a delete or a move leaves one and nothing renumbers',
    ),
  priority: TaskPrioritySchema.describe(
    "How urgent this task is; 'none' until someone triages it",
  ),
  dueDate: z.iso
    .date()
    .nullable()
    .describe(
      'The day this task is due, as a calendar date with no time or zone — a due date is a day in the reader\u0027s own life, and giving it an instant would move it across the date line for nobody\u0027s benefit',
    ),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type TaskWire = z.infer<typeof TaskWireSchema>;

/**
 * What a status move must send: the status the caller believes the task is
 * currently in, alongside the one it should move to.
 *
 * The `from` half is what makes the move CONDITIONAL. Two windows can hold the
 * same board, and a task is a thing an agent may already be running — so a
 * move computed against a stale card must lose rather than overwrite. See
 * `TasksService.moveStatus`.
 */
export interface TaskStatusMove {
  from: TaskStatus;
  to: TaskStatus;
}

/**
 * One card sitting in review with pull requests that could end it.
 *
 * The daemon's half of the merge watch, and the split is the same one
 * `RunPullRequestSchema` already states: this process knows WHICH pull requests
 * belong to a card (its run captured them out of the agent's own output) and
 * can never know what they currently ARE, because that is a live question for
 * GitHub. The Electron main process holds the `gh` login and asks it, then
 * reports a merge back — so neither side stores a state that goes stale.
 *
 * `pullRequests` is never empty: a card with nothing to watch is not awaiting a
 * merge, and listing it would cost the watcher a pass that can decide nothing.
 *
 * `lastDoneAt` is what lets the watcher leave a FINISHED round's merge alone.
 * A card re-opened after Done continues the same thread, whose captures only
 * grow, so the pull request that ended it once is merged still and is listed
 * again. Whether a merge can end the card is a question of when the merge
 * HAPPENED — after the card last reached Done, or not — and only GitHub knows
 * that, so the boundary travels to the process that can ask.
 *
 * TWIN PARSER: read by `readAwaitingMerge` in
 * `apps/ui/src/main/pull-request-merge-watcher.ts`. Electron main imports no
 * daemon source and not the generated client, so it reads this reply as
 * untrusted JSON. Change one and change the other.
 */
export const TaskAwaitingMergeSchema = z.object({
  taskId: z.string(),
  projectId: z.string(),
  title: z.string().describe('For the watcher’s own log lines'),
  pullRequests: z
    .array(RunPullRequestSchema)
    .describe('Every pull request this card’s run opened, oldest first'),
  lastDoneAt: z.iso
    .datetime()
    .nullable()
    .describe(
      'When this card last entered Done; null for a card that never has. Only a merge that happened after this can end the card',
    ),
});
export type TaskAwaitingMergeWire = z.infer<typeof TaskAwaitingMergeSchema>;

/**
 * How many cards one merge sweep may name.
 *
 * A bound rather than a tuning: every card handed out costs the watcher at
 * least a lookup against GitHub, so an unattended tick must not be able to
 * grow with a board somebody left in review for a year. It is applied AFTER
 * the cards with nothing to watch are dropped, and a capped sweep resumes
 * where the last one stopped (`TaskMergeService.resumeAfter`), so every card
 * is reached in turn — including behind a column of pull requests that stay
 * open, or were closed without merging, and so never leave it.
 */
export const TASKS_AWAITING_MERGE_MAX = 100;

/**
 * What starting a run for one task needs to know.
 *
 * `branch` is the caller's because the daemon runs no git: Electron main makes
 * the worktree and names the branch. The folder the run works in is the
 * daemon's own reading of the card (`taskRunFolder`). `from` is the status the caller believed the
 * card was in, on {@link TaskStatusMove}'s own terms — starting a run moves
 * the card, so a start computed against a stale one must lose.
 *
 * The run-configuration half is entirely optional and falls back to the
 * project's standing answers, so a board that sends nothing still runs the
 * setup the user chose for that project.
 */
/**
 * Who pressed it.
 *
 * The autopilot's starts are bounded by the project's cap and stopped by its
 * breaker; a person's are not, and neither are the command center
 * manager's, which the user's Start (or a manager chat in `auto`) already
 * approved. The cap protects the machine from a TIMER that
 * would otherwise fan out as fast as the queue allows, and the breaker exists
 * to stop unattended work — a user pressing Run is attending, and refusing
 * them is how they would be prevented from checking whether the thing that
 * broke is fixed before re-arming. A `schedule` start is a Run press set for
 * a time: none of the autopilot's gates apply, its approval is the
 * schedule's own, and its schedule pauses itself after failures.
 *
 * TWIN: `RunStarter` in `apps/ui/src/main/task-run-start.ts`.
 */
export const TaskRunStarterSchema = z.enum([
  'user',
  'autopilot',
  'manager',
  'schedule',
]);
export type TaskRunStarter = z.infer<typeof TaskRunStarterSchema>;

/**
 * One rung of the resolution: a request, a card, or a project.
 *
 * All three carry the same six fields, which is what lets them be read as a
 * list rather than as three hand-written `??` chains — the shape that let
 * `input.model ?? project.model` hand a cursor model to a claude run.
 */
export interface RunTargetLevel {
  agentKind?: AgentKind | null;
  model?: string | null;
  effort?: string | null;
  contextWindow?: string | null;
  /** JSON `{parameterId: value}`, as the project row stores it. */
  modelParameters?: string | null;
  approval?: ChatApprovalMode | null;
  configDir?: string | null;
  teamSlug?: string | null;
  agentId?: string | null;
}

/** A run made ready for this Mac whose agent works on another machine by now, or the other way round. */
export const RUN_PLACE_CHANGED = 'RUN_PLACE_CHANGED';

/** A thread started in a project's folder with no board card (`TaskRunsService.startProjectRun`). */
export interface ProjectRunStart extends Pick<
  StartTaskRun,
  | 'customInstructions'
  | 'replyLanguage'
  | 'agentOptions'
  | 'startSha'
  | 'startDirty'
> {
  projectId: string;
  /** The folder the caller read, the project's or {@link ownFolder}: refused once it is another. */
  folder?: string;
  /** Whether the caller made it ready for another machine: refused once it goes to the other kind of place. */
  elsewhere?: boolean;
  /** The folder the epic of this run names for itself, which stands in for the project's. */
  ownFolder?: string | null;
  /** The id main cut this run's own worktree under; absent works in the project's folder. */
  worktree?: string;
  /** The id the run takes; absent, it gets one of its own. */
  runId?: string;
  title: string;
  prompt: string;
  /** What the user's row keeps when it must not hold `prompt` itself. */
  storedPrompt?: string;
  /** The agent or team the request named and its settings, read before the project's. */
  target: RunTargetLevel;
  /** Where the request says it runs (`RunPlaceSchema`); absent is its agent's own place, else the project's. */
  location?: string | null;
  startedBy: TaskRunStarter;
  /** The messenger the prompt was written in, for a team's run. */
  startedFrom?: TriggerSource;
  /**
   * A schedule's run: it works in the fire's own worktree when main cut one
   * (`worktree`), is linked to its schedule, and opens with `firstRow`.
   */
  schedule?: {
    scheduleId: string;
    fireId: string;
    worktree: boolean;
    firstRow: string;
  };
}

/** What main hands over with a press on an epic's Plan it or Check the whole. */
export interface StartEpicRun extends Pick<
  StartTaskRun,
  | 'customInstructions'
  | 'replyLanguage'
  | 'agentOptions'
  | 'startSha'
  | 'startDirty'
> {
  kind: 'plan' | 'check';
  /** Only a check is ever started by the autopilot. */
  startedBy?: 'user' | 'autopilot';
  /** The id main cut a check's own worktree under; absent works in the project's folder. */
  worktree?: string;
  /** The folder that worktree was cut from. */
  folder?: string;
}

/** Where a card's text comes from: an issue tracker, or `geniro` for every card linked to none. */
export const TASK_VIEW_SOURCES = [...ISSUE_TRACKER_KINDS, 'geniro'] as const;

/** What a saved view of a board keeps. */
export const TaskViewFilterSchema = z
  .object({
    types: z.array(TaskTypeSchema).max(TASK_TYPES.length),
    labels: z.array(z.string().min(1).max(TASK_LABEL_MAX)).max(TASK_LABELS_MAX),
    waiting: z.boolean().describe('Only what waits for the user'),
    // A view saved before this field has none, and must still read whole.
    sources: z
      .array(z.enum(TASK_VIEW_SOURCES))
      .max(TASK_VIEW_SOURCES.length)
      .default([]),
  })
  .meta({ id: 'TaskViewFilter' });
export type TaskViewFilter = z.infer<typeof TaskViewFilterSchema>;
export const TASK_VIEW_NAME_MAX = 40;
export const TASK_VIEWS_MAX = 30;
export const TaskViewWireSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  filter: TaskViewFilterSchema,
});
export type TaskViewWire = z.infer<typeof TaskViewWireSchema>;

export interface StartTaskRun {
  branch?: string;
  /** The folder the caller read and made this start from: refused once the card, or else its project, names another. */
  folder?: string;
  /** Started with no worktree, in the card's folder as it is checked out. */
  checkout?: boolean;
  /** The user was shown who works there and what is uncommitted, and started anyway. */
  checkoutConfirmed?: boolean;
  from: TaskStatus;
  /**
   * What the user added to THIS press, on top of the card's own brief.
   *
   * Absent for a press that said nothing, and for every autopilot start —
   * nobody is there to type it.
   */
  prompt?: string;
  /** Defaults to `user`: only a caller that says otherwise is capped. */
  startedBy?: TaskRunStarter;
  startSha?: string;
  startDirty?: boolean;
  agentKind?: AgentKind;
  model?: string;
  effort?: string;
  approval?: ChatApprovalMode;
  configDir?: string;
  teamSlug?: string;
  agentId?: string;
  customInstructions?: string;
  replyLanguage?: string;
  agentOptions?: AgentOptionsSnapshot;
}

/**
 * What a card will actually be run as, once the card's own choices and the
 * project's defaults have been read together.
 *
 * One arm, which is what makes this a resolved answer rather than a merge of
 * two rows. See `resolveRunTarget`.
 */
export type ResolvedRunTarget =
  | {
      kind: 'team';
      teamSlug: string;
    }
  | {
      kind: 'saved-agent';
      agentId: string;
    }
  | {
      kind: 'agent';
      agentKind: AgentKind;
      model: string | null;
      effort: string | null;
      contextWindow: string | null;
      modelParameters: Record<string, string>;
      approval: ChatApprovalMode | null;
      configDir: string | null;
    };

/** The AGENT arm of {@link ResolvedRunTarget}, which alone carries CLI fields. */
export type ResolvedAgentTarget = Extract<ResolvedRunTarget, { kind: 'agent' }>;

/** The TEAM arm of {@link ResolvedRunTarget}. */
export type ResolvedTeamTarget = Extract<ResolvedRunTarget, { kind: 'team' }>;

/** Why a card cannot be started as it stands: it names neither an agent nor a team. */
export type RunTargetProblemReason = 'no-target';

/**
 * An OBJECT rather than the bare reason string, so the arm is discriminated the
 * same way {@link ResolvedRunTarget}'s two are.
 *
 * `isRunTargetProblem` used to ask `typeof resolution === 'string'`, which is a
 * fact about the JS type rather than about the domain: it was correct only
 * while every resolved arm happened to be an object, and a future arm that was
 * itself a string would have been silently read as a refusal with no compiler
 * error anywhere. `kind` makes the question the domain's own.
 */
export type RunTargetProblem = {
  kind: 'problem';
  reason: RunTargetProblemReason;
};

/**
 * What {@link resolveRunTarget} answers: the resolved target, or the problem
 * standing in its way.
 *
 * The refusal is a VALUE rather than a null because both callers have to say
 * which problem the card has.
 */
export type RunTargetResolution = ResolvedRunTarget | RunTargetProblem;

/**
 * Where a picture pasted into a description was written, and what to call it.
 *
 * The PATH is the point: it goes into the markdown as `![name](path)`, which
 * both readers of a description can act on — the renderer resolves it through
 * the task image route, and the agent, whose brief this is, simply opens it. An
 * inline `data:` URL would be readable by neither.
 */
export const TaskAttachmentSchema = z
  .object({
    path: z.string().describe('The absolute path this file is referenced by'),
    name: z.string().describe('What to call it — the file’s own name'),
  })
  .meta({ id: 'TaskAttachment' });
export type TaskAttachmentWire = z.infer<typeof TaskAttachmentSchema>;

/**
 * A task write the board needs to hear about, over the WS `task_changed`
 * broadcast — see {@link TaskEventBus}.
 *
 * Deliberately thin: `status` (rather than the whole {@link TaskWire}) is what
 * a board draws a card by, and the renderer already holds the rest from its
 * own fetch — a wider payload would be a second, driftable copy of the row.
 *
 * TWIN PARSER: mirrored by the renderer's `parseTaskChanged`
 * (`apps/ui/src/renderer/daemon-client.ts`). Change one and change the other.
 */
export interface TaskChangedEvent {
  taskId: string;
  projectId: string;
  status: TaskStatus;
  /**
   * `deleted` marks the announce of a card's deletion (`TasksService.remove`,
   * the app's Delete and the `delete_task` tool alike): the board prunes the
   * card's worktree off it, so a delete no window made still collects a clean
   * checkout. A card deleted while a thread works in its worktree is announced
   * without it, and once more with it when that work ends.
   *
   * `work-finished` marks the DAEMON's decision that this card's work is
   * FINISHED — the card is Done and no run is working in it (`isWorkFinished`).
   * `TasksService` sets it on a move to Done whose run has already stopped,
   * `TaskSettleService` when a run settles under a card already in Done, and
   * nothing else does.
   *
   * It exists because neither half can be read by a client on its own. The
   * COLUMN cannot say the agent has stopped: the board writes a status
   * optimistically the moment a card is dragged, so keying a destructive act
   * on it removes a live agent's checkout — which an earlier cut of the
   * worktree collection did. And the run SETTLING cannot say the work is over:
   * the run is a chat the user continues after review — the mistake of the
   * `run-settled` reason this replaced, which collected a conversation's cwd
   * the moment its first answer ended.
   */
  reason?: TaskChangeReason;
}

/**
 * What the `board_vocabulary` tool answers: every value a card field can take
 * that belongs to this machine rather than to the schema.
 */
export interface BoardVocabulary {
  labels: {
    label: string;
    /** Live cards carrying it. */
    cards: number;
    /** Keys (or names, for a keyless project) of the projects using it. */
    projects: string[];
    /** Where instructions attached to it apply: `every project`, or keys. */
    instructionsFor: string[];
  }[];
  types: {
    type: TaskType;
    name: string;
    meaning: string;
    endsWith: string;
    /** Where instructions of the type apply, as a label's. */
    instructionsFor: string[];
  }[];
  teams: { slug: string; name: string; description: string | null }[];
  savedAgents: {
    /** The handle a card's `agentId` takes. */
    id: string;
    name: string;
    role: string | null;
    /** The project it belongs to, or null for every project. */
    project: string | null;
  }[];
  agents: {
    agentKind: AgentKind;
    name: string;
    /** The CLI's `--version`, or null when it did not answer (not installed). */
    version: string | null;
    approvalModes: ChatApprovalMode[];
  }[];
  configDirs: string[];
  /** The CLI profiles an agent may name for another agent (`run_team`), each folder as its token. */
  profiles: { agentKind: AgentKind; configDir: string; name: string }[];
  /** Present only when `agentKind` was asked for. */
  models?: {
    agentKind: AgentKind;
    /** What the CLI offers on its default profile. */
    models: { id: string; label: string }[];
    /** What each profile of that CLI offers; `models` is left out where it is the default profile's list. */
    profiles: {
      configDir: string;
      name: string;
      models?: { id: string; label: string }[];
      efforts: { id: string; label: string }[];
    }[];
    efforts: { id: string; label: string }[];
    effortsFor: string | null;
    /** Why there are no efforts, when there are none. */
    effortsUnavailableReason: string | null;
  };
}

/** Why a card changed, where the reason is one a client has to act on. */
export type TaskChangeReason = 'work-finished' | 'deleted';
