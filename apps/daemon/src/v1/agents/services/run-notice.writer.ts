import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import type { ItemKind } from '../../runs/runs.types';
import type { AgentEvent } from '../adapters/adapter.types';
import type {
  AttachmentWire,
  HostRowWire,
  SurfaceRowPayload,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { mapEventToItem } from '../utils/event-to-item';
import { persistItemAndEmit } from '../utils/persist-item';
import { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry } from './agent-session.registry';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';

/** Writes a run-level row for something geniro did outside any turn. */
@Injectable()
export class RunNoticeWriter {
  private readonly logger = new Logger(RunNoticeWriter.name);
  /** The `oncePerRun` notices of this launch: a team's members start at once. */
  private readonly told = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly bus: AgentEventBus,
    private readonly calls: ItemCallIndexService,
    private readonly seqs: ItemSeqAllocator,
    @Optional() sessions?: AgentSessionRegistry,
  ) {
    if (sessions !== undefined) {
      sessions.tellRunOnce = (runId, notice) => void this.once(runId, notice);
    }
  }

  /** Never throws. The thread is asked too, so a restarted daemon does not repeat the row. */
  private async once(runId: string, notice: AgentEvent): Promise<void> {
    const row = mapEventToItem(notice)!;
    const { id } = row.payload as { id: string };
    const key = `${runId} ${id}`;
    if (this.told.has(key)) {
      return;
    }
    this.told.add(key);
    try {
      const rows = await this.itemDao.rowsByPayloadId(runId, ['system'], [id]);
      if (
        rows.length > 0 ||
        (await this.write(runId, row.kind, row.role, row.payload))
      ) {
        return;
      }
    } catch (err) {
      this.logger.error(
        `run ${runId} could not look for its ${id} notice: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.told.delete(key);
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
   * Pictures of the user's that reached no agent, kept as a message of theirs
   * marked "not sent", which offers to send it again.
   */
  async notSent(
    runId: string,
    images: AttachmentWire[],
    reason: string | undefined,
  ): Promise<void> {
    const deliveryId = randomUUID();
    const mark = mapEventToItem({
      type: 'follow_up_dropped',
      deliveryIds: [deliveryId],
      ...(reason === undefined ? {} : { reason }),
    })!;
    if (
      await this.write(runId, 'message', 'user', {
        text: '',
        images,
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
      'threadDone' | 'waitingItems' | 'settingsNotice' | 'startFailed'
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

  /** The row a card changed by geniro itself is reread on; false when none was written. */
  cardChanged(runId: string, payload: SurfaceRowPayload): Promise<boolean> {
    return this.write(runId, 'show_ui', null, payload);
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
