import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';

import { CommandCenterDoneDismissal } from '../../../v1/command-center/entity/command-center-done-dismissal.entity';
import { CommandCenterNotice } from '../../../v1/command-center/entity/command-center-notice.entity';
import { CommandCenterRosterEntry } from '../../../v1/command-center/entity/command-center-roster.entity';
import { CommandCenterStartGroup } from '../../../v1/command-center/entity/command-center-start-group.entity';
import { CommandCenterThreadStart } from '../../../v1/command-center/entity/command-center-thread-start.entity';
import { KnowledgeAddress } from '../../../v1/knowledge/entity/knowledge-address.entity';
import { KnowledgeDocument } from '../../../v1/knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../../v1/knowledge/entity/knowledge-revision.entity';
import { LessonProposal } from '../../../v1/lessons/entity/lesson-proposal.entity';
import { Memory } from '../../../v1/memory/entity/memory.entity';
import { MemoryHandleBlock } from '../../../v1/memory/entity/memory-handle-block.entity';
import { Project } from '../../../v1/projects/entity/project.entity';
import { CallContext } from '../../../v1/runs/entity/call-context.entity';
import { Goal } from '../../../v1/runs/entity/goal.entity';
import { GoalCheck } from '../../../v1/runs/entity/goal-check.entity';
import { Item } from '../../../v1/runs/entity/item.entity';
import { NodeState } from '../../../v1/runs/entity/node-state.entity';
import { Run } from '../../../v1/runs/entity/run.entity';
import { RunGroup } from '../../../v1/runs/entity/run-group.entity';
import { ThreadMessage } from '../../../v1/runs/entity/thread-message.entity';
import { UiSurface } from '../../../v1/runs/entity/ui-surface.entity';
import { WallTurn } from '../../../v1/runs/entity/wall-turn.entity';
import { Schedule } from '../../../v1/schedules/entity/schedule.entity';
import { ArtifactShare } from '../../../v1/shares/entity/artifact-share.entity';
import { LineBaseline } from '../../../v1/stats/entity/line-baseline.entity';
import { MemberAssessmentRecord } from '../../../v1/stats/entity/member-assessment.entity';
import { MemberCommit } from '../../../v1/stats/entity/member-commit.entity';
import { TeamRecommendation } from '../../../v1/stats/entity/team-recommendation.entity';
import { TeamVersion } from '../../../v1/stats/entity/team-version.entity';
import { ToolCallEvent } from '../../../v1/stats/entity/tool-call-event.entity';
import { UsageActivity } from '../../../v1/stats/entity/usage-activity.entity';
import { UsageEvent } from '../../../v1/stats/entity/usage-event.entity';
import { EpicCheck } from '../../../v1/tasks/entity/epic-check.entity';
import { EpicPlan } from '../../../v1/tasks/entity/epic-plan.entity';
import { LabelInstruction } from '../../../v1/tasks/entity/label-instruction.entity';
import { Task } from '../../../v1/tasks/entity/task.entity';
import { TaskView } from '../../../v1/tasks/entity/task-view.entity';
import mikroOrmConfig from '../../mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../sqlite.driver';

/**
 * The stand scenarios' database: the command center's tables plus the spend
 * ledger, the executor's own tables, the sidebar groups, the shared pages and
 * the schedules, on the production schema. The shared `commandCenterDb` has no ledger, and
 * the scenarios write one.
 */
export async function standFixtureDb() {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [
        Run,
        Item,
        NodeState,
        Task,
        EpicPlan,
        EpicCheck,
        TaskView,
        LabelInstruction,
        ThreadMessage,
        CallContext,
        WallTurn,
        UsageActivity,
        UsageEvent,
        LineBaseline,
        ToolCallEvent,
        Goal,
        GoalCheck,
        Project,
        RunGroup,
        ArtifactShare,
        CommandCenterRosterEntry,
        CommandCenterThreadStart,
        CommandCenterStartGroup,
        CommandCenterNotice,
        CommandCenterDoneDismissal,
        MemberAssessmentRecord,
        KnowledgeDocument,
        KnowledgeRevision,
        KnowledgeAddress,
        TeamRecommendation,
        TeamVersion,
        MemberCommit,
        UiSurface,
        LessonProposal,
        Memory,
        MemoryHandleBlock,
        Schedule,
      ],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  return { orm, em: orm.em };
}
