import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { RunTeamNotesWire } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { runPullRequestRows } from '../utils/run-pull-request-rows';
import { foldTeamNotes } from '../utils/team-note-fold';
import {
  pullRequestsOfNotes,
  withSettledPointers,
} from '../utils/team-note-settled';
import { teamNotesSheet } from '../utils/team-note-sheet';
import { PullRequestStandings } from './pull-request-standings';

/**
 * Every team note one run holds, newest first, with each supersede pair
 * folded in — what the agents panel lists. A daemon route on
 * {@link ChatArtifactsService}'s reason: the renderer holds one page of the
 * transcript, and the panel lists the whole set. Uncapped like that route:
 * the run's own cap (`TEAM_NOTES_PER_RUN`) bounds it.
 */
@Injectable()
export class ChatTeamNotesService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly standings: PullRequestStandings,
  ) {}

  async read(runId: string): Promise<RunTeamNotesWire> {
    const em = this.em.fork();
    const run = await this.runDao.outcomeContextOf(runId, em);
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', 'no such chat');
    }
    const pullRequests = runPullRequestRows(run);
    const written = foldTeamNotes(await this.itemDao.teamNoteRows(runId, em));
    if (written.length > 0) {
      this.standings.watch([
        ...pullRequests,
        ...pullRequestsOfNotes(written, pullRequests),
      ]);
    }
    const standingOf = this.standings.of.bind(this.standings);
    const notes = withSettledPointers(written, pullRequests, standingOf);
    return {
      notes: notes.toReversed(),
      sheet: teamNotesSheet(notes, pullRequests, standingOf),
    };
  }
}
