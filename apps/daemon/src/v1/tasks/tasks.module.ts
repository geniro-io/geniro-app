import { Module, type OnModuleInit } from '@nestjs/common';

import { AgentLibraryModule } from '../agent-library/agent-library.module';
import { LibraryPlacesService } from '../agent-library/services/library-places.service';
import { AgentsModule } from '../agents/agents.module';
import { RunGroupDao } from '../agents/dao/run-group.dao';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { KnowledgeService } from '../knowledge/services/knowledge.service';
import { MachinesModule } from '../machines/machines.module';
import { ProjectsModule } from '../projects/projects.module';
import { TeamsModule } from '../teams/teams.module';
import { EpicsController } from './controllers/epics.controller';
import { LabelInstructionsController } from './controllers/label-instructions.controller';
import { TaskQueueController } from './controllers/task-queue.controller';
import { TaskViewsController } from './controllers/task-views.controller';
import { TasksController } from './controllers/tasks.controller';
import { BoardReceiptDao } from './dao/board-receipt.dao';
import { EpicCheckDao } from './dao/epic-check.dao';
import { EpicPlanDao } from './dao/epic-plan.dao';
import { LabelInstructionDao } from './dao/label-instruction.dao';
import { TaskDao } from './dao/task.dao';
import { TaskViewDao } from './dao/task-view.dao';
import { BoardProjectRemovalService } from './services/board-project-removal.service';
import { BoardReceiptsService } from './services/board-receipts.service';
import { EpicReaderService } from './services/epic-reader.service';
import { EpicsService } from './services/epics.service';
import { LabelInstructionsService } from './services/label-instructions.service';
import {
  DeleteLabelInstructionsCard,
  SaveLabelInstructionsCard,
} from './services/label-instructions-card';
import { RefusedStartsService } from './services/refused-starts.service';
import { TaskArchiveCloseService } from './services/task-archive-close.service';
import { TaskAttachmentService } from './services/task-attachment.service';
import { TaskBoardToolService } from './services/task-board-tool.service';
import { TaskBoardVocabularyService } from './services/task-board-vocabulary.service';
import { TaskEventBus } from './services/task-events.bus';
import { TaskFilesService } from './services/task-files.service';
import { TaskImageService } from './services/task-image.service';
import { TaskLinkService } from './services/task-link.service';
import { TaskMergeService } from './services/task-merge.service';
import { TaskQueueService } from './services/task-queue.service';
import { TaskRunsService } from './services/task-runs.service';
import { TaskSettleService } from './services/task-settle.service';
import { TaskViewsService } from './services/task-views.service';
import { TaskWorkplaceService } from './services/task-workplace.service';
import { TasksService } from './services/tasks.service';
import { UnlinksThereService } from './services/unlinks-there.service';

/**
 * Tasks — the cards on a project's board.
 *
 * Imports `ProjectsModule` for `ProjectDao`, because a task must name a
 * project that exists. The dependency runs in this direction only; see
 * `ProjectsModule`'s note on how the reverse need is met without a cycle.
 *
 * `TaskEventBus` is exported for `NotificationsModule`, on `AgentEventBus`'s
 * own precedent: the module that writes the rows owns the bus, and the WS
 * gateway is the one fan-out subscriber. `TasksService` is exported for the
 * command center, whose manager files cards (`start_thread`).
 *
 * It also imports `AgentsModule`, for `ChatService`: pressing Run on a card
 * starts an ORDINARY chat, so this module borrows that engine rather than
 * growing one. The import runs THIS way only — `AgentsModule` must never
 * import the tasks module back — which is the same direction `TeamsModule`
 * already takes to the same place, and is what keeps the graph acyclic.
 *
 * And `TeamsModule`, for `TeamExecutorService`, on exactly the same terms: a
 * card may name a TEAM instead of an agent, and the second engine is
 * borrowed rather than rebuilt. Acyclic for the same reason — `TeamsModule`
 * imports `AgentsModule` and nothing else here, so tasks → teams → agents runs
 * one way throughout.
 *
 * `TaskQueueController` / `TaskQueueService` are the reason both imports are
 * needed TOGETHER: splitting a project's waiting cards into eligible/blocked
 * needs `ProjectQueueService`'s raw read (from `ProjectsModule`) AND the
 * team library (`TeamStoreService`, from `TeamsModule`) to check a
 * card's team slug still exists — a question `ProjectsModule` alone has
 * no way to answer. The controller keeps the `v1/projects/:projectId/queue`
 * URL it has always answered on; see its own doc for why it lives here.
 */
@Module({
  imports: [
    MachinesModule,
    ProjectsModule,
    AgentsModule,
    TeamsModule,
    AgentLibraryModule,
    KnowledgeModule,
  ],
  controllers: [
    TasksController,
    TaskQueueController,
    LabelInstructionsController,
    TaskViewsController,
    EpicsController,
  ],
  providers: [
    BoardReceiptDao,
    BoardReceiptsService,
    TaskDao,
    LabelInstructionDao,
    EpicPlanDao,
    EpicCheckDao,
    TaskViewDao,
    RunGroupDao,
    TaskEventBus,
    TaskAttachmentService,
    TaskFilesService,
    TaskImageService,
    EpicReaderService,
    TasksService,
    EpicsService,
    BoardProjectRemovalService,
    TaskViewsService,
    LabelInstructionsService,
    SaveLabelInstructionsCard,
    DeleteLabelInstructionsCard,
    TaskRunsService,
    TaskSettleService,
    TaskArchiveCloseService,
    TaskBoardToolService,
    TaskBoardVocabularyService,
    TaskMergeService,
    TaskQueueService,
    RefusedStartsService,
    TaskWorkplaceService,
    TaskLinkService,
    UnlinksThereService,
  ],
  exports: [
    TaskDao,
    TaskEventBus,
    TasksService,
    TaskRunsService,
    TaskSettleService,
    TaskWorkplaceService,
  ],
})
export class TasksModule implements OnModuleInit {
  constructor(
    private readonly places: LibraryPlacesService,
    private readonly tasks: TaskDao,
    private readonly labels: LabelInstructionsService,
    private readonly knowledge: KnowledgeService,
  ) {}

  onModuleInit(): void {
    this.knowledge.useLabelTexts((handles, em) =>
      this.labels.knowledgeReferences(handles, em),
    );
    this.places.addSource(async ({ kind, id }) =>
      (await this.tasks.openNaming(kind, id)).map((task) => ({
        kind: 'task',
        id: task.id,
        name: task.title,
        projectId: task.projectId,
      })),
    );
  }
}
