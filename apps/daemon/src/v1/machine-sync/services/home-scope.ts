import { librarySlugOf } from '../../agents/utils/run-kind';
import type { RunPlace, RunPlaceFacts } from '../../projects/projects.types';
import {
  ProjectScopeService,
  type RunPlaceColumns,
} from '../../projects/services/project-scope.service';
import { type RunHome, RunHomeSchema } from '../../runs/runs.types';

/** Places of runs another Geniro started here, as they are there: its project, never the folder's here. */
export class HomeScope extends ProjectScopeService {
  override async placeOf(run: RunPlaceColumns): Promise<RunPlace> {
    return {
      projectId: homeOf(run.home)?.projectId ?? null,
      teamSlug: librarySlugOf(run.teamId),
    };
  }

  override async placeFor(facts: RunPlaceFacts): Promise<RunPlace> {
    return {
      projectId: facts.home?.projectId ?? null,
      teamSlug: facts.teamSlug ?? null,
    };
  }
}

function homeOf(kept: string | null): RunHome | null {
  return kept === null ? null : RunHomeSchema.parse(JSON.parse(kept));
}
