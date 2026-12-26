import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { memberName } from '../../teams/utils/stage-text';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { asRecord, asString, parseJsonColumn } from '../utils/json-util';
import { type ThreadExcerpt, threadExcerpt } from '../utils/thread-excerpt';
import { ItemCallIndexService } from './item-call-index.service';

/** The newest rows of each kind an excerpt is chosen from: more than its characters hold. */
const ROWS_PER_KIND = 200;

/** The main flow of a run, as `Item.inCall` names it. */
const OWN_FLOW = [''];

@Injectable()
export class ThreadExcerptService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly calls: ItemCallIndexService,
  ) {}

  /** The end of a thread's own conversation; null when it is gone or no agent has spoken in it. */
  async read(runId: string): Promise<ThreadExcerpt | null> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      return null;
    }
    await this.calls.ensureIndexed(runId);
    const agentMessages = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      {
        kinds: ['message'],
        said: 'text',
        ownThread: true,
        limit: ROWS_PER_KIND,
      },
      em,
    );
    const userMessages = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { userMessages: true, kinds: ['message'], limit: ROWS_PER_KIND },
      em,
    );
    const verdicts = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { kinds: ['approval_verdict'], limit: ROWS_PER_KIND },
      em,
    );
    const [outcome] = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { kinds: ['thread_outcome'], limit: 1 },
      em,
    );
    const requests = await this.itemDao.rowsByPayloadId(
      runId,
      ['approval_request'],
      verdicts.flatMap(
        (row) => asString(asRecord(parseJsonColumn(row.payload))?.id) ?? [],
      ),
      undefined,
      em,
    );
    const members =
      run.teamId === null
        ? null
        : (readTeamSnapshot(run.teamSnapshot ?? null)?.members ?? []);
    return threadExcerpt(
      {
        userMessages: newestFirst(userMessages),
        agentMessages: newestFirst(agentMessages),
        verdicts: newestFirst(verdicts),
        requests,
        outcome: outcome ?? null,
      },
      (memberId) =>
        members === null || memberId === null
          ? 'Assistant'
          : `Assistant (${memberName(members, memberId)})`,
    );
  }
}

function newestFirst<T extends { seq: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.seq - a.seq);
}
