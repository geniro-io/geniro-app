import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import type { RowsReturned } from '../../machines/utils/given-rows';
import { MachineReturn } from '../entity/machine-return.entity';

/** One change made on a machine: a row as it stands there, or its end. */
export interface Change {
  id: string;
  /** The mark of what stands there; null when it is gone. */
  now: string | null;
}

/** Has every change made on a machine decided here once, however often its answer is lost on the way back. */
@Injectable()
export class SettledReturns {
  constructor(private readonly em: EntityManager) {}

  /** `changes` is all the machine says now; `take` gets those nothing was decided of yet. */
  async settle<One extends Change, Told extends RowsReturned>(
    { geniroId, kind }: { geniroId: string; kind: string },
    changes: readonly One[],
    take: (fresh: readonly One[]) => Promise<Told>,
  ): Promise<Told> {
    const em = this.em.fork();
    const known = new Map(
      (await em.find(MachineReturn, { geniroId, kind })).map((row) => [
        row.rowId,
        row,
      ]),
    );
    const isSettled = ({ id, now }: One): boolean =>
      known.get(id)?.mark === (now ?? '');
    const told = await take(changes.filter((change) => !isSettled(change)));
    const taken = new Set(told.taken);
    const said = new Set(changes.map(({ id }) => id));
    for (const row of known.values()) {
      if (!said.has(row.rowId)) {
        em.remove(row);
      }
    }
    for (const change of changes) {
      const before = known.get(change.id);
      if (isSettled(change)) {
        if (before?.taken === true) {
          taken.add(change.id);
        }
      } else if (!told.refused.has(change.id)) {
        em.persist(
          Object.assign(before ?? new MachineReturn(), {
            geniroId,
            kind,
            rowId: change.id,
            mark: change.now ?? '',
            taken: told.taken.has(change.id),
          }),
        );
      }
    }
    await em.flush();
    return { ...told, taken };
  }
}
