import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { MonitorStopNote } from '../../runs/entity/monitor-stop-note.entity';

@Injectable()
export class MonitorStopNoteDao extends BaseDao<MonitorStopNote> {
  constructor(em: EntityManager) {
    super(em, MonitorStopNote);
  }

  async listAll(em: EntityManager): Promise<MonitorStopNote[]> {
    return em.find(MonitorStopNote, {}, { orderBy: { createdAt: 'asc' } });
  }

  async save(note: MonitorStopNote, em: EntityManager): Promise<void> {
    await em.upsert(MonitorStopNote, note);
  }
}
