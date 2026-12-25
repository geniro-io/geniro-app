import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import type { RecommendationsPayload } from '../../agents/chat.types';
import type { MovedRuleCheck } from '../../agents/utils/recommendations-card';
import { ProjectDao } from '../../projects/dao/project.dao';
import { projectBlocksOf } from '../../projects/utils/project-instruction-blocks';
import { ruleTextHeld } from '../utils/rule-move-text';
import { TeamChangeLogService } from './team-change-log.service';
import { TeamOverlayStoreService } from './team-overlay-store.service';

/**
 * What a W- item's save asks before it takes a rule out of the team: whether
 * the text the project or overlay item adds stands there now, and whether
 * that item was written under the card.
 */
@Injectable()
export class RuleMoveCheckService {
  private readonly logger = new Logger(RuleMoveCheckService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly changeLog: TeamChangeLogService,
    private readonly projects: ProjectDao,
    private readonly overlays: TeamOverlayStoreService,
  ) {}

  for(caller: MovedRuleCheck['caller']): MovedRuleCheck {
    return {
      caller,
      written: (chatRunId, cardSeq) =>
        this.changeLog.idsWrittenBy(chatRunId, cardSeq),
      holds: (item, teamSlug) => this.holds(item, teamSlug),
    };
  }

  private async holds(
    item: RecommendationsPayload['items'][number],
    teamSlug: string | null,
  ): Promise<boolean> {
    if (item.target === 'project') {
      const project = await this.projects.getById(
        item.location,
        this.em.fork(),
      );
      return (
        project !== null &&
        ruleTextHeld(item, { blocks: projectBlocksOf(project) })
      );
    }
    if (item.target !== 'overlay' || teamSlug === null) {
      return false;
    }
    try {
      const stored = await this.overlays.get(teamSlug, item.location);
      return stored !== null && ruleTextHeld(item, { overlay: stored.overlay });
    } catch (error) {
      this.logger.warn(
        `overlay of ${teamSlug} for ${item.location} not read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
