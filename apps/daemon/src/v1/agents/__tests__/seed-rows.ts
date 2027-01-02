import type { MikroORM } from '@mikro-orm/sqlite';

import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';

export async function seedItemInto(
  orm: MikroORM,
  runId: string,
  seq: number,
): Promise<void> {
  const em = orm.em.fork();
  em.persist(
    Object.assign(new Item(), {
      runId,
      seq,
      kind: 'message',
      role: 'assistant',
      payload: JSON.stringify({ text: 'hi' }),
    } as Item),
  );
  await em.flush();
}

export async function seedRunInto(
  orm: MikroORM,
  id: string,
  extra: Partial<Run> = {},
): Promise<void> {
  const em = orm.em.fork();
  em.persist(
    Object.assign(new Run(), { id, status: 'running', ...extra } as Run),
  );
  await em.flush();
}
