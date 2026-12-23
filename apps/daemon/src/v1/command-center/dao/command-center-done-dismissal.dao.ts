import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { CommandCenterDoneDismissal } from '../entity/command-center-done-dismissal.entity';

/** The owner of a dismissal made while no manager chat existed. */
const NO_MANAGER = '';

function ownersOf(managerRunId: string | null): string[] {
  return managerRunId === null ? [NO_MANAGER] : [NO_MANAGER, managerRunId];
}

/** One row per thread: the newest dismissal's finish, through the furthest Done row either dismissed. */
function mergedByThread(
  rows: readonly CommandCenterDoneDismissal[],
): CommandCenterDoneDismissal[] {
  const merged = new Map<string, CommandCenterDoneDismissal>();
  for (const row of rows) {
    const held = merged.get(row.runId);
    if (held === undefined) {
      merged.set(row.runId, row);
      continue;
    }
    const newest = row.dismissedAt > held.dismissedAt ? row : held;
    newest.throughSeq = Math.max(row.throughSeq, held.throughSeq);
    merged.set(row.runId, newest);
  }
  return [...merged.values()];
}

/** `command_center_done_dismissals` — how far each thread's Done cards were dismissed. */
@Injectable()
export class CommandCenterDoneDismissalDao extends BaseDao<CommandCenterDoneDismissal> {
  constructor(em: EntityManager) {
    super(em, CommandCenterDoneDismissal);
  }

  /** Each thread's dismissal under this manager, or made while there was none, of `runIds` only when given. */
  async list(
    managerRunId: string | null,
    runIds?: readonly string[],
  ): Promise<CommandCenterDoneDismissal[]> {
    return mergedByThread(
      await this.getRepo(this.em.fork()).find(
        {
          managerRunId: { $in: ownersOf(managerRunId) },
          ...(runIds === undefined ? {} : { runId: { $in: [...runIds] } }),
        },
        { orderBy: { runId: 'asc' }, disableIdentityMap: true },
      ),
    );
  }

  /** {@link list} for one thread; null when its finish was never dismissed. */
  async of(
    managerRunId: string | null,
    runId: string,
    txEm?: EntityManager,
  ): Promise<CommandCenterDoneDismissal | null> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(
      { managerRunId: { $in: ownersOf(managerRunId) }, runId },
      { disableIdentityMap: true },
    );
    return mergedByThread(rows)[0] ?? null;
  }

  /** False when the thread was already dismissed through `seq` or later, at the same finish. */
  async dismiss(
    managerRunId: string | null,
    runId: string,
    seq: number,
    finishKey: string | null,
    at: Date,
  ): Promise<boolean> {
    const owner = managerRunId ?? NO_MANAGER;
    const em = this.em.fork();
    const repo = this.getRepo(em);
    const known = await repo.findOne({ managerRunId: owner, runId });
    if (known === null) {
      repo.create(
        {
          managerRunId: owner,
          runId,
          throughSeq: seq,
          finishKey,
          dismissedAt: at,
        },
        { partial: true },
      );
      await em.flush();
      return true;
    }
    const throughSeq = Math.max(known.throughSeq, seq);
    if (throughSeq === known.throughSeq && known.finishKey === finishKey) {
      return false;
    }
    await repo.nativeUpdate(
      { id: known.id },
      { throughSeq, finishKey, dismissedAt: at },
    );
    return true;
  }

  /** A deleted run's rows: the dismissals it managed, and its own made with no manager. */
  async deleteOf(runId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({
      $or: [{ managerRunId: runId }, { managerRunId: NO_MANAGER, runId }],
    });
  }
}
