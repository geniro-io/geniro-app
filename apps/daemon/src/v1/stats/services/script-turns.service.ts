import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import {
  MIN_COMPARED_TURNS,
  type ScriptTurnsWire,
} from '../../agents/chat.types';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { MetricLedgerDao } from '../dao/metric-ledger.dao';
import {
  scriptTurnGroups,
  type ScriptTurnRow,
  type ScriptTurnTallies,
  tallyScriptTurns,
} from '../utils/script-turns-fold';

const DAY_MS = 24 * 60 * 60_000;

/** Runs whose turn ends and journal one read takes in. */
export const SCRIPT_TURNS_RUN_WINDOW = 200;

/**
 * Turns with and without scripts over a period, per agent and model: each turn
 * of the ledger (`usage_events`) with the tool calls the journal holds for it.
 * Turns before the journal's oldest row are left out, since what they did is
 * no longer known.
 */
@Injectable()
export class ScriptTurnsService {
  constructor(
    private readonly em: EntityManager,
    private readonly ledger: MetricLedgerDao,
  ) {}

  async read(days: number, now: number = Date.now()): Promise<ScriptTurnsWire> {
    const em = this.em.fork();
    const from = now - days * DAY_MS;
    const oldest = await this.ledger.oldestToolCallAt(em);
    const coveredFrom = oldest === null ? now : Math.max(from, oldest);
    const turns =
      oldest === null
        ? []
        : await this.ledger.turnsBetween(coveredFrom, now, em);
    const byRun = new Map<string, ScriptTurnRow[]>();
    for (const turn of turns) {
      byRun.set(turn.runId, [...(byRun.get(turn.runId) ?? []), turn]);
    }
    const runIds = [...byRun.keys()];
    const tallies: ScriptTurnTallies = new Map();
    const slice = eventLoopSlicer();
    for (let at = 0; at < runIds.length; at += SCRIPT_TURNS_RUN_WINDOW) {
      const window = runIds.slice(at, at + SCRIPT_TURNS_RUN_WINDOW);
      tallyScriptTurns(tallies, {
        turns: window.flatMap((runId) => byRun.get(runId) ?? []),
        ends: await this.ledger.turnEnds(window, em),
        calls: await this.ledger.turnCalls(window, em),
      });
      await slice();
    }
    return {
      days,
      from: new Date(from).toISOString(),
      to: new Date(now).toISOString(),
      coveredFrom:
        coveredFrom > from ? new Date(coveredFrom).toISOString() : null,
      minComparedTurns: MIN_COMPARED_TURNS,
      groups: scriptTurnGroups(tallies),
    };
  }
}
