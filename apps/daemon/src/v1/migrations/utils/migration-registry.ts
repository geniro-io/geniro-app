import type { Migration } from '../migrations.types';
import { appMigrationsJournal } from './m0001-app-migrations-journal';
import { workflowToTeamNames } from './m0002-workflow-to-team-names';
import { teamLibraryFiles } from './m0003-team-library-files';
import { teamMemberColumns } from './m0004-team-member-columns';
import { teamShapeFiles } from './m0005-team-shape-files';
import { teamModeKey } from './m0006-team-mode-key';
import { knowledgeSearchOnly } from './m0007-knowledge-search-only';
import { pluginFolders } from './m0008-plugin-folders';
import { savedAgentsAndBasedOnTeams } from './m0009-saved-agents-and-based-on-teams';
import { taskTypes } from './m0010-task-types';
import { runStartedFrom } from './m0011-run-started-from';
import { pullRequestGreenSha } from './m0012-pull-request-green-sha';

/** Every migration, in the order a profile applies them. Append only. */
export const MIGRATIONS: readonly Migration[] = [
  appMigrationsJournal,
  workflowToTeamNames,
  teamLibraryFiles,
  teamMemberColumns,
  teamShapeFiles,
  teamModeKey,
  knowledgeSearchOnly,
  pluginFolders,
  savedAgentsAndBasedOnTeams,
  taskTypes,
  runStartedFrom,
  pullRequestGreenSha,
];
