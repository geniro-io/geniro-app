import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { SINGLE_AGENT_NODE } from '../chat.types';
import { CallContextDao } from '../dao/call-context.dao';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { spendOnlyUsage } from '../utils/fold-turn-complete';
import { interruptedSpendPayload } from '../utils/interrupted-spend';
import { persistItemAndEmit } from '../utils/persist-item';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';
import { callOfKey, ownerOfKey } from './partial-stream.service';
import { ProfileIdentityService } from './profile-identity.service';
import { UnrecordedSpendStore } from './unrecorded-spend.store';

/**
 * Files on a row what a daemon that died mid-turn had on `Run.unrecordedSpend`
 * alone. The next turn of that conversation drops the live figure, so without a
 * row the thread's total falls by that much — until the CLI's next `result`,
 * or for good when its process was killed before saving its own total.
 *
 * Called from `main.ts` after the reconciles: their closing rows end the turns,
 * and this one only carries money.
 */
@Injectable()
export class InterruptedSpendService {
  private readonly logger = new Logger(InterruptedSpendService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly spendStore: UnrecordedSpendStore,
    private readonly itemDao: ItemDao,
    private readonly nodeStateDao: NodeStateDao,
    private readonly callContextDao: CallContextDao,
    private readonly bus: AgentEventBus,
    private readonly calls: ItemCallIndexService,
    private readonly seqs: ItemSeqAllocator,
    private readonly adapters: AgentAdapterRegistry,
    /** Absent (the positional specs): every run is this profile's. */
    @Optional() private readonly profiles?: ProfileIdentityService,
  ) {}

  async record(): Promise<void> {
    try {
      const outstanding = await this.spendStore.loadAll();
      const runIds = [...outstanding.keys()];
      // A run copied from another profile is left as it was copied.
      const owned = this.profiles
        ? await this.profiles.ownedIdsOf(runIds)
        : runIds;
      for (const runId of owned) {
        const { spend, estimates } = outstanding.get(runId)!;
        const em = this.em.fork();
        const sessions = await this.callContextDao.sessionsByCall(runId, em);
        for (const [ownerKey, costUsd] of spend) {
          const member = ownerOfKey(ownerKey);
          const callId = callOfKey(ownerKey);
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
              memberId: member === SINGLE_AGENT_NODE ? null : member,
              seq: await this.seqs.reserve(runId),
              kind: 'turn_cancelled',
              role: null,
              payload: interruptedSpendPayload(
                spendOnlyUsage(costUsd, estimates.get(ownerKey) ?? null),
                {
                  memberId: member === SINGLE_AGENT_NODE ? null : member,
                  callId,
                },
              ),
            },
          );
          this.spendStore.set(runId, ownerKey, null);
          const sessionId =
            callId === null
              ? ((await this.nodeStateDao.getByRunNode(runId, member, em))
                  ?.agentSessionId ?? null)
              : (sessions.get(callId)?.at(-1) ?? null);
          if (sessionId !== null) {
            for (const adapter of this.adapters.all().values()) {
              adapter.noteSpendRecorded(sessionId, costUsd);
            }
          }
        }
        await this.spendStore.flushed(runId);
      }
    } catch (err) {
      this.logger.error(
        `could not file what interrupted turns spent: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
