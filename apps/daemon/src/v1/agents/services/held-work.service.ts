import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import type { ItemKind } from '../../runs/runs.types';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import {
  type CardRow,
  cardTimeOf,
  closedCards,
  type TurnHold,
  turnHolds,
} from '../utils/card-holds';
import { USAGE_ITEM_KINDS } from '../utils/usage-figures';
import { RunKindRowsCache } from './run-kind-rows.cache';

const CARD_KINDS: readonly ItemKind[] = [
  'approval_request',
  'approval_verdict',
];

/**
 * How long answered approval cards held each CLI-timed turn of a run — the
 * rule in `utils/card-holds.ts`, read off the run's own rows — and the
 * per-agent totals the served worked time subtracts (`Run.heldMs`,
 * `NodeState.heldMs`).
 *
 * A catch-up recomputes the whole run and writes each total as the larger of
 * what the row holds and what it measured: a run's holds only grow as turns
 * end, so two catch-ups racing each other, or the boot sweep beside a live
 * turn, can never take a hold back.
 */
@Injectable()
export class HeldWorkService {
  constructor(
    private readonly kindRows: RunKindRowsCache,
    private readonly runDao: RunDao,
    private readonly nodeStateDao: NodeStateDao,
  ) {}

  /**
   * Each CLI-timed usage row a card held, keyed by its seq. A run that never
   * had a card answered reads no usage row at all; the usage rows are the same
   * cached set the chat totals and the analysis read. `atLeast` is the
   * cache's own floor (`RunKindRowsCache.rowsOf`).
   */
  async turnHoldsOf(
    runId: string,
    atLeast: number | 'fresh' = -1,
  ): Promise<Map<number, TurnHold>> {
    const closed = closedCards(
      await this.kindRows.rowsOf(runId, CARD_KINDS, atLeast),
    );
    if (closed.length === 0) {
      return new Map();
    }
    const holds = turnHolds(
      await this.kindRows.rowsOf(runId, USAGE_ITEM_KINDS, atLeast),
      cardTimeOf(closed),
    );
    return new Map([...holds].filter(([, hold]) => hold.heldMs > 0));
  }

  /** The hold of one usage row of the run, or null when its CLI timed nothing. */
  async heldOfTurn(runId: string, row: CardRow): Promise<number | null> {
    const cards = await this.kindRows.rowsOf(runId, CARD_KINDS, row.seq);
    return (
      turnHolds([row], cardTimeOf(closedCards(cards))).get(row.seq)?.heldMs ??
      null
    );
  }

  /**
   * Record the run's holds on its agents' rows: the chat's on the run, each
   * member's on its `node_state`. Only a `turn_complete` counts, the one
   * terminal whose duration `rememberWork` adds. Returns the per-turn holds
   * it measured, for a caller that files them elsewhere too.
   */
  async catchUpRun(
    runId: string,
    txEm?: EntityManager,
  ): Promise<Map<number, TurnHold>> {
    // A read begun after the turn's own row was written: one already in flight
    // may predate it, and a run's last turn has no later catch-up to repair it.
    const holds = await this.turnHoldsOf(runId, 'fresh');
    const byAgent = new Map<string | null, number>();
    for (const hold of holds.values()) {
      if (hold.kind === 'turn_complete') {
        byAgent.set(
          hold.memberId,
          (byAgent.get(hold.memberId) ?? 0) + hold.heldMs,
        );
      }
    }
    for (const [memberId, heldMs] of byAgent) {
      if (memberId === null) {
        await this.runDao.rememberHeld(runId, heldMs, txEm);
      } else {
        await this.nodeStateDao.rememberHeld(runId, memberId, heldMs, txEm);
      }
    }
    return holds;
  }
}
