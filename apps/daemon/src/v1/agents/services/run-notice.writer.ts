import { randomUUID } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { environment } from '../../../environments';
import type { ItemKind } from '../../runs/runs.types';
import type { AgentEvent } from '../adapters/adapter.types';
import type { AttachmentWire, HostRowWire } from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { mapEventToItem, type MappedItem } from '../utils/event-to-item';
import { literalAnswer, literalMark } from '../utils/literal-answer';
import { persistItemAndEmit } from '../utils/persist-item';
import { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry } from './agent-session.registry';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';

export const SHOWN_NOTICES_FILE = 'shown-notices';

/** Writes a run-level row for something geniro did outside any turn. */
@Injectable()
export class RunNoticeWriter {
  private readonly logger = new Logger(RunNoticeWriter.name);
  /** The once-only notices of this launch, each with the newest try at its row: a team's members start at once. */
  private readonly tries = new Map<string, Promise<boolean>>();
  private readonly shownPath: string;

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly bus: AgentEventBus,
    private readonly calls: ItemCallIndexService,
    private readonly seqs: ItemSeqAllocator,
    @Optional() sessions?: AgentSessionRegistry,
    @Optional() shownPath?: string,
  ) {
    this.shownPath =
      shownPath ?? join(environment.userDataDir, SHOWN_NOTICES_FILE);
    if (sessions !== undefined) {
      sessions.tellRunOnce = (runId, notice) => void this.once(runId, notice);
    }
  }

  private once(runId: string, notice: AgentEvent): Promise<boolean> {
    const perInstall =
      notice.type === 'notice' && notice.oncePerInstall !== undefined;
    const row = mapEventToItem(notice)!;
    const { id } = row.payload as { id: string };
    const key = perInstall ? id : `${runId} ${id}`;
    const attempt = (this.tries.get(key) ?? Promise.resolve(false)).then(
      (told) => told || this.tell(runId, row, id, perInstall),
    );
    this.tries.set(key, attempt);
    return attempt;
  }

  /** Never rejects, so the next in line still gets its try. The rows are asked too, so a restarted daemon does not repeat the row. */
  private async tell(
    runId: string,
    row: MappedItem,
    id: string,
    perInstall: boolean,
  ): Promise<boolean> {
    const report = (err: unknown): false => {
      this.logger.error(
        `run ${runId} ${id} notice: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    };
    try {
      if (
        perInstall
          ? await this.shownOnThisMac(id)
          : (await this.itemDao.rowsByPayloadId(runId, ['system'], [id]))
              .length > 0
      ) {
        return true;
      }
      if (!(await this.write(runId, row.kind, row.role, row.payload))) {
        return false;
      }
    } catch (err) {
      return report(err);
    }
    if (perInstall) {
      await this.markShown(id).catch(report);
    }
    return true;
  }

  /** Never throws: a launch carries what was already told before anything can delete the rows, and must not stop on it. */
  async rememberShown(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      try {
        await this.shownOnThisMac(id);
      } catch (err) {
        this.logger.error(
          `notice ${id} could not be carried over: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private async shownOnThisMac(id: string): Promise<boolean> {
    if ((await this.markedShown()).includes(id)) {
      return true;
    }
    if (!(await this.itemDao.openableRunHoldsPayloadId('system', id))) {
      return false;
    }
    await this.markShown(id);
    return true;
  }

  private async markedShown(): Promise<string[]> {
    try {
      return (await readFile(this.shownPath, 'utf8')).split('\n');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  private async markShown(id: string): Promise<void> {
    await appendFile(this.shownPath, `${id}\n`);
  }

  /** Never throws; a deleted run gets no row. */
  async warn(runId: string, message: string, caption: string): Promise<void> {
    const row = mapEventToItem({
      type: 'notice',
      message,
      severity: 'warning',
      caption,
    })!;
    await this.write(runId, row.kind, row.role, row.payload);
  }

  /**
   * Pictures or an answer of the user's that reached no agent, kept as a
   * message of theirs marked "not sent", which offers to send it again. An
   * answer names its card, as the row that handed it over does, and the team
   * member that asked, who gets it when it is.
   */
  async notSent(
    runId: string,
    images: AttachmentWire[],
    reason: string | undefined,
    text = '',
    cardId?: string,
    memberId?: string,
  ): Promise<void> {
    const deliveryId = randomUUID();
    const mark = mapEventToItem({
      type: 'follow_up_dropped',
      deliveryIds: [deliveryId],
      ...(reason === undefined ? {} : { reason }),
    })!;
    if (
      await this.write(runId, 'message', 'user', {
        text,
        ...literalMark(literalAnswer(text)),
        ...(images.length > 0 ? { images } : {}),
        ...(cardId === undefined ? {} : { cardIds: [cardId] }),
        ...(memberId === undefined ? {} : { answerFor: memberId }),
        deliveryId,
      })
    ) {
      await this.write(runId, mark.kind, mark.role, mark.payload);
    }
  }

  /** A host row that opens no turn; false when no row was written. Never throws; a deleted run gets no row. */
  async info(
    runId: string,
    message: string,
    fields?: Pick<
      HostRowWire,
      | 'threadDone'
      | 'threadReplied'
      | 'waitingItems'
      | 'settingsNotice'
      | 'startFailed'
      | 'goalEvent'
      | 'permissionGiven'
      | 'permissionEnded'
      | 'pluginMessage'
      | 'pluginStart'
    >,
  ): Promise<boolean> {
    const payload: HostRowWire = {
      severity: 'info',
      message,
      woke: false,
      ...fields,
    };
    return this.write(runId, 'system', null, payload);
  }

  private async write(
    runId: string,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
  ): Promise<boolean> {
    try {
      const em = this.em.fork();
      if ((await this.runDao.getById(runId, em)) === null) {
        return false;
      }
      await persistItemAndEmit(
        {
          itemDao: this.itemDao,
          bus: this.bus,
          calls: this.calls,
          seqs: this.seqs,
        },
        em,
        {
          runId,
          memberId: null,
          seq: await this.seqs.reserve(runId),
          kind,
          role,
          payload,
        },
      );
      return true;
    } catch (err) {
      this.logger.error(
        `run ${runId} notice row failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }
}
