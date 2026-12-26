import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';

import { DesktopOnlyGuard } from '../../../auth/desktop-only.guard';
import type { LocalFileWire, LocalImageWire } from '../../agents/chat.types';
import {
  LocalFileDto,
  LocalFileQueryDto,
  LocalImageDto,
} from '../../agents/dto/chat.dto';
import { LocalFileService } from '../../agents/services/local-file.service';
import {
  AddTaskAttachmentDto,
  AttachTaskFileDto,
  CreateTaskDto,
  DeleteTaskQueryDto,
  ListTasksQueryDto,
  MoveTaskStatusDto,
  ReorderTasksDto,
  ReportPrepareFailureDto,
  ReportPullRequestMergedDto,
  TaskAttachmentDto,
  TaskAwaitingMergeDto,
  TaskDeletedDto,
  TaskDto,
  TaskImageQueryDto,
  TaskWorkplaceDto,
  UpdateTaskDto,
  UploadTaskFileDto,
} from '../dto/task.dto';
import {
  FindFinishedTasksDto,
  FinishedTasksDto,
  ReconcileTasksDto,
  StartTaskRunDto,
} from '../dto/task-run.dto';
import { TaskAttachmentService } from '../services/task-attachment.service';
import { TaskFilesService } from '../services/task-files.service';
import { TaskImageService } from '../services/task-image.service';
import { TaskMergeService } from '../services/task-merge.service';
import { TaskQueueService } from '../services/task-queue.service';
import { TaskRunsService } from '../services/task-runs.service';
import { TaskSettleService } from '../services/task-settle.service';
import { TaskWorkplaceService } from '../services/task-workplace.service';
import { TasksService } from '../services/tasks.service';
import type {
  TaskAttachmentWire,
  TaskAwaitingMergeWire,
  TaskWire,
  TaskWorkplaceWire,
} from '../tasks.types';

/**
 * Tasks — the cards on a project's board (token-gated by the global
 * LoopbackTokenGuard).
 */
@Controller('v1/tasks')
@ApiTags('tasks')
@ApiBearerAuth()
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly attachments: TaskAttachmentService,
    private readonly files: TaskFilesService,
    private readonly images: TaskImageService,
    private readonly taskRuns: TaskRunsService,
    private readonly settle: TaskSettleService,
    private readonly merges: TaskMergeService,
    private readonly localFiles: LocalFileService,
    private readonly workplaces: TaskWorkplaceService,
    private readonly queue: TaskQueueService,
  ) {}

  /**
   * One project's board. Scoped by query rather than served unfiltered: every
   * screen that reads tasks is looking at one project, and an unscoped list
   * would be a table scan the board never needs.
   */
  @Get()
  @ApiOperation({ operationId: 'listTasks' })
  @ZodResponse({ status: 200, type: [TaskDto] })
  list(@Query() query: ListTasksQueryDto): Promise<TaskWire[]> {
    return this.tasks.listForProject(query.projectId);
  }

  @Post()
  @ApiOperation({ operationId: 'createTask' })
  @ZodResponse({ status: 201, type: TaskDto })
  create(@Body() dto: CreateTaskDto): Promise<TaskWire> {
    return this.tasks.create(dto);
  }

  /**
   * Catch a board up on runs that settled while it was closed.
   *
   * Declared BEFORE the `:taskId` routes so the path is never read as a task
   * id — the same ordering `forget-custom-instructions` takes on the chat
   * controller. It answers with the board so one call serves the load.
   */
  @Post('reconcile')
  @ApiOperation({ operationId: 'reconcileTasks' })
  @ZodResponse({ status: 200, type: [TaskDto] })
  reconcile(@Body() dto: ReconcileTasksDto): Promise<TaskWire[]> {
    return this.settle.reconcileProject(dto.projectId ?? null);
  }

  /**
   * Set one column's order from the ids a drag left it in. Declared before the
   * `:taskId` routes so `reorder` is never read as a task id.
   */
  @Post('reorder')
  @ApiOperation({ operationId: 'reorderTasks' })
  @ZodResponse({ status: 200, type: [TaskDto] })
  reorder(@Body() dto: ReorderTasksDto): Promise<TaskWire[]> {
    return this.tasks.reorder(dto.status, dto.ids);
  }

  /**
   * Which of these tasks' work is finished — asked by the Electron main
   * process's worktree reaper, which knows which worktrees exist and nothing
   * about what became of their cards. Declared before the `:taskId` routes,
   * beside `reconcile`.
   */
  @Post('finished')
  @ApiOperation({ operationId: 'findFinishedTasks' })
  @ZodResponse({ status: 200, type: FinishedTasksDto })
  finished(@Body() dto: FindFinishedTasksDto): Promise<{ taskIds: string[] }> {
    return this.tasks.finishedAmong(dto.taskIds);
  }

  /**
   * The cards a merge could end, for the watcher in the Electron main process.
   *
   * Declared BEFORE the `:taskId` routes, like `reconcile` above, so the path
   * is never read as a task id. It is unscoped by project on purpose: a pull
   * request is merged whether or not the board holding its card is the one on
   * screen, and the watcher is a timer with no board at all.
   */
  @Get('awaiting-merge')
  @ApiOperation({ operationId: 'listTasksAwaitingMerge' })
  @ZodResponse({ status: 200, type: [TaskAwaitingMergeDto] })
  listAwaitingMerge(): Promise<TaskAwaitingMergeWire[]> {
    return this.merges.listAwaitingMerge();
  }

  @Get(':taskId')
  @ApiOperation({ operationId: 'readTask' })
  @ZodResponse({ status: 200, type: TaskDto })
  read(@Param('taskId') taskId: string): Promise<TaskWire> {
    return this.tasks.get(taskId);
  }

  @Patch(':taskId')
  @ApiOperation({ operationId: 'updateTask' })
  @ZodResponse({ status: 200, type: TaskDto })
  update(
    @Param('taskId') taskId: string,
    @Body() dto: UpdateTaskDto,
  ): Promise<TaskWire> {
    return this.tasks.update(taskId, dto);
  }

  /**
   * Move a card between columns. The body carries the status the caller is
   * moving FROM, and a stale one is refused — see {@link MoveTaskStatusDto}.
   */
  @Patch(':taskId/status')
  @ApiOperation({ operationId: 'moveTaskStatus' })
  @ZodResponse({ status: 200, type: TaskDto })
  moveStatus(
    @Param('taskId') taskId: string,
    @Body() dto: MoveTaskStatusDto,
  ): Promise<TaskWire> {
    return this.tasks.moveStatus(taskId, dto);
  }

  /**
   * Report that one of this card's pull requests has been merged.
   *
   * The caller states a FACT it is the only one able to observe — it holds the
   * user's `gh` login — and this daemon decides what the fact means for the
   * card. Hence a route of its own rather than the plain status move the board
   * drags with: the rule that a merge ends a card in review, and ends nothing
   * else, belongs here where the run's captured pull requests can be checked.
   */
  @Post(':taskId/pull-request-merged')
  @ApiOperation({ operationId: 'reportTaskPullRequestMerged' })
  @ZodResponse({ status: 200, type: TaskDto })
  reportPullRequestMerged(
    @Param('taskId') taskId: string,
    @Body() dto: ReportPullRequestMergedDto,
  ): Promise<TaskWire> {
    return this.merges.settleMerged(taskId, dto.url, dto.mergedAt);
  }

  /**
   * Report that the autopilot could not prepare this card's worktree — a fact
   * only Electron main sees, since the daemon runs no git; see
   * `Task.prepareFailedAt` — or had its start refused for good, which holds the
   * card until a person acts (`RefusedStartsService`).
   */
  @Post(':taskId/prepare-failed')
  @ApiOperation({ operationId: 'reportTaskPrepareFailure' })
  @ZodResponse({ status: 200, type: TaskDto })
  async reportPrepareFailure(
    @Param('taskId') taskId: string,
    @Body() dto: ReportPrepareFailureDto,
  ): Promise<TaskWire> {
    if (dto.cause === 'start') {
      const card = await this.tasks.get(taskId);
      await this.queue.holdRefusedStart(card, dto.reason);
      return card;
    }
    return this.tasks.recordPrepareFailure(taskId, dto.reason, dto.cause);
  }

  /** Where this card's next run works, and the threads at work there now. */
  @Get(':taskId/workplace')
  @ApiOperation({ operationId: 'readTaskWorkplace' })
  @ZodResponse({ status: 200, type: TaskWorkplaceDto })
  workplace(@Param('taskId') taskId: string): Promise<TaskWorkplaceWire> {
    return this.workplaces.read(taskId);
  }

  @Delete(':taskId')
  @ApiOperation({ operationId: 'deleteTask' })
  @ZodResponse({ status: 200, type: TaskDeletedDto })
  remove(
    @Param('taskId') taskId: string,
    @Query() query: DeleteTaskQueryDto,
  ): Promise<{ deleted: boolean }> {
    return this.taskRuns.removeCard(taskId, query.stopAgent);
  }

  /**
   * Start an agent on this task, in the worktree Electron main has already made
   * — desktop only: a paired device presses Run through main's own channel.
   *
   * Answers with the TASK rather than the run: the board is what the presser
   * is looking at, and the card now carries the run's id, its branch and its
   * worktree — everything needed to open the conversation from here.
   */
  @Post(':taskId/runs')
  @UseGuards(DesktopOnlyGuard)
  @ApiOperation({ operationId: 'startTaskRun' })
  @ZodResponse({ status: 201, type: TaskDto })
  async startRun(
    @Param('taskId') taskId: string,
    @Body() dto: StartTaskRunDto,
  ): Promise<TaskWire> {
    await this.tasks.requireRunnable(taskId);
    return this.taskRuns.start(taskId, dto);
  }

  /**
   * Take one picture pasted into this card's description and write it where an
   * agent can open it.
   *
   * It answers with the PATH rather than an id, because the caller's next act
   * is to write `![name](path)` into the description — the reference has to be
   * something both readers of that markdown can act on. See
   * `TaskAttachmentService`.
   */
  @Post(':taskId/attachments')
  @ApiOperation({ operationId: 'addTaskAttachment' })
  @ZodResponse({ status: 201, type: TaskAttachmentDto })
  async addAttachment(
    @Param('taskId') taskId: string,
    @Body() dto: AddTaskAttachmentDto,
  ): Promise<TaskAttachmentWire> {
    // The card is required to EXIST before anything is written: without it a
    // path could be minted under any id a caller invented, and nothing would
    // ever collect the directory.
    await this.tasks.get(taskId);
    return this.attachments.save(taskId, dto.mediaType, dto.data, dto.name);
  }

  /**
   * Bind a file the user picked to this card — an archive, a spec, a
   * spreadsheet.
   *
   * A PATH and not bytes, which is the whole design: the file is already on
   * this machine, the agent that reads the card can open it, and copying it
   * would go stale the moment the user edited it. See `TaskFileSchema`.
   *
   * Answers with the whole CARD rather than the row, because the list is what
   * the panel redraws and a client that merged one row itself would be a
   * second place the order is decided.
   */
  @Post(':taskId/files')
  @ApiOperation({ operationId: 'attachTaskFile' })
  @ZodResponse({ status: 201, type: TaskDto })
  attachFile(
    @Param('taskId') taskId: string,
    @Body() dto: AttachTaskFileDto,
  ): Promise<TaskWire> {
    return this.files.attach(taskId, dto.path);
  }

  /**
   * Attach a file by its BYTES, for a device that has no path on this machine
   * to offer — a phone over the LAN gateway. Stored under the card's own
   * directory and then bound like a picked file. See `TaskFilesService.upload`.
   */
  @Post(':taskId/uploads')
  @ApiOperation({ operationId: 'uploadTaskFile' })
  @ZodResponse({ status: 201, type: TaskDto })
  uploadFile(
    @Param('taskId') taskId: string,
    @Body() dto: UploadTaskFileDto,
  ): Promise<TaskWire> {
    return this.files.upload(taskId, dto.name, dto.data);
  }

  /**
   * Drop one reference. The FILE is left exactly where it is — geniro did not
   * put it there, and this is not a delete.
   */
  @Delete(':taskId/files/:attachmentId')
  @ApiOperation({ operationId: 'detachTaskFile' })
  @ZodResponse({ status: 200, type: TaskDto })
  detachFile(
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ): Promise<TaskWire> {
    return this.files.detach(taskId, attachmentId);
  }

  /**
   * A picture the description or report references, read back as base64 for
   * the panel: absolute paths only, inside the folders `TaskImageService` names.
   */
  @Get(':taskId/image')
  @ApiOperation({ operationId: 'readTaskImage' })
  @ZodResponse({ status: 200, type: LocalImageDto })
  readImage(
    @Param('taskId') taskId: string,
    @Query() query: TaskImageQueryDto,
  ): Promise<LocalImageWire> {
    return this.images.read(taskId, query.path);
  }

  /**
   * A local file the description or report links, for the file viewer: its
   * text at once inside the card's folders (`TaskImageService.rootsOf`), else
   * only after the user confirms. `LocalFileService` holds the rules.
   */
  @Get(':taskId/file')
  @ApiOperation({ operationId: 'readTaskFile' })
  @ZodResponse({ status: 200, type: LocalFileDto })
  async readFile(
    @Param('taskId') taskId: string,
    @Query() query: LocalFileQueryDto,
  ): Promise<LocalFileWire> {
    return this.localFiles.read(
      `task:${taskId}`,
      query.path,
      await this.images.rootsOf(taskId),
      { confirm: query.confirm, head: query.head },
    );
  }
}
