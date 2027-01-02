import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { memberName } from '../../teams/utils/stage-text';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { asRecord, asString, parseJsonColumn } from '../utils/json-util';
import {
  answeredAnotherChatAt,
  type ExcerptRow,
  type ThreadExcerpt,
  threadExcerpt,
  type ThreadStanding,
} from '../utils/thread-excerpt';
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
    const { agentMessages, userMessages, verdicts, outcome } =
      await this.newestRows(runId, ROWS_PER_KIND, em);
    const requests = await this.requestsOf(runId, verdicts, em);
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
        outcome,
      },
      (memberId) =>
        members === null || memberId === null
          ? 'Assistant'
          : `Assistant (${memberName(members, memberId)})`,
    );
  }

  /**
   * Where a thread's own conversation stands: the newest of its messages,
   * answered cards and recorded outcomes, who spoke last and as which member.
   * An answer on another chat's card is the user speaking. Null while nobody has.
   */
  async standing(runId: string): Promise<ThreadStanding | null> {
    const em = this.em.fork();
    const newest = await this.newestRows(runId, 1, em);
    const [agent] = newest.agentMessages;
    const [user] = newest.userMessages;
    const said = [agent, user, newest.verdicts[0], newest.outcome].flatMap(
      (row) => (row ? [row.seq] : []),
    );
    if (said.length === 0) {
      return null;
    }
    return {
      afterSeq: Math.max(...said),
      agentSpokeLast:
        agent !== undefined &&
        agent.seq > (user?.seq ?? -1) &&
        !(
          (newest.verdicts[0]?.seq ?? -1) > agent.seq &&
          (await this.answeredAnotherChatSince(runId, agent.seq, em))
        ),
      memberId: agent?.memberId ?? null,
    };
  }

  private async answeredAnotherChatSince(
    runId: string,
    seq: number,
    em: EntityManager,
  ): Promise<boolean> {
    const verdicts = await this.newestVerdicts(runId, ROWS_PER_KIND, em);
    const requests = await this.requestsOf(runId, verdicts, em);
    return (answeredAnotherChatAt(verdicts, requests) ?? -1) > seq;
  }

  private newestVerdicts(runId: string, limit: number, em: EntityManager) {
    return this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { kinds: ['approval_verdict'], limit },
      em,
    );
  }

  /** The cards these verdicts answer, and the newest ones: a question back stands on the card after it. */
  private async requestsOf(
    runId: string,
    verdicts: readonly ExcerptRow[],
    em: EntityManager,
  ): Promise<ExcerptRow[]> {
    const answered = await this.itemDao.rowsByPayloadId(
      runId,
      ['approval_request'],
      verdicts.flatMap(
        (row) => asString(asRecord(parseJsonColumn(row.payload))?.id) ?? [],
      ),
      undefined,
      em,
    );
    const newest = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { kinds: ['approval_request'], limit: ROWS_PER_KIND },
      em,
    );
    return [...answered, ...newest];
  }

  private async newestRows(runId: string, limit: number, em: EntityManager) {
    await this.calls.ensureIndexed(runId);
    const agentMessages = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { kinds: ['message'], said: 'text', ownThread: true, limit },
      em,
    );
    const userMessages = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { userMessages: true, kinds: ['message'], limit },
      em,
    );
    const verdicts = await this.newestVerdicts(runId, limit, em);
    const [outcome] = await this.itemDao.newestRowsInCalls(
      runId,
      OWN_FLOW,
      { kinds: ['thread_outcome'], limit: 1 },
      em,
    );
    return { agentMessages, userMessages, verdicts, outcome: outcome ?? null };
  }
}

function newestFirst<T extends { seq: number }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.seq - a.seq);
}
