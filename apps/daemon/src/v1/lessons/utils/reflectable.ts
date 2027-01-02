import { isAnalysisRun } from '../../agents/utils/analysed-runs';
import type { Run } from '../../runs/entity/run.entity';

/** Whether a run may be reflected on: never an analysis, a team builder or a project chat, nor one another Geniro started, which reflects on it itself. */
export function isReflectable(
  run: Pick<
    Run,
    | 'analysisSourceRunId'
    | 'analysisTeamSlug'
    | 'analysisPurpose'
    | 'editsTeamSlug'
    | 'editsProjectId'
    | 'home'
  >,
): boolean {
  return (
    !isAnalysisRun(run) &&
    run.editsTeamSlug === null &&
    run.editsProjectId === null &&
    run.home === null
  );
}
