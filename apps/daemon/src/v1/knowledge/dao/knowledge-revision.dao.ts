import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { KnowledgeRevision } from '../entity/knowledge-revision.entity';
import type {
  KnowledgeHeadDto,
  KnowledgeRevisionStatus,
  KnowledgeTextDatabase,
} from '../knowledge.types';

export interface PendingRevisions {
  count: number;
  newest: NonNullable<KnowledgeHeadDto['proposal']>;
}

@Injectable()
export class KnowledgeRevisionDao extends BaseDao<KnowledgeRevision> {
  constructor(em: EntityManager) {
    super(em, KnowledgeRevision);
  }

  /** How many revisions wait on review, per document that has any. */
  async pendingCounts(
    documentIds: readonly string[] | null,
    em: EntityManager = this.em,
  ): Promise<Map<string, number>> {
    let query = this.database(em)
      .selectFrom('knowledge_revisions')
      .select('document_id')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('status', '=', 'pending')
      .groupBy('document_id');
    if (documentIds !== null) {
      if (documentIds.length === 0) {
        return new Map();
      }
      query = query.where('document_id', 'in', [...documentIds]);
    }
    const rows = await query.execute();
    return new Map(rows.map((row) => [row.document_id, Number(row.count)]));
  }

  /** What waits on review for each document that has any: how many revisions, and who wrote the newest and when. */
  async pendingOf(
    documentIds: readonly string[],
    em: EntityManager = this.em,
  ): Promise<Map<string, PendingRevisions>> {
    if (documentIds.length === 0) {
      return new Map();
    }
    const rows = await this.database(em)
      .selectFrom('knowledge_revisions')
      .select([
        'document_id',
        'source_actor',
        'source_run_id',
        'source_agent_kind',
        'source_model',
        'created_at',
      ])
      .where('status', '=', 'pending')
      .where('document_id', 'in', [...documentIds])
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    const held = new Map<string, PendingRevisions>();
    for (const row of rows) {
      held.set(row.document_id, {
        count: (held.get(row.document_id)?.count ?? 0) + 1,
        newest: {
          source: {
            actor: row.source_actor,
            runId: row.source_run_id,
            agentKind: row.source_agent_kind,
            model: row.source_model,
          },
          createdAt: new Date(row.created_at).toISOString(),
        },
      });
    }
    return held;
  }

  /** The text of each revision of one document that waits on review. */
  async pendingTexts(
    documentId: string,
    em: EntityManager = this.em,
  ): Promise<{ title: string; whenToRead: string; body: string }[]> {
    const rows = await em.find(
      KnowledgeRevision,
      { documentId, status: 'pending' },
      { fields: ['title', 'whenToRead', 'body'], disableIdentityMap: true },
    );
    return rows.map(({ title, whenToRead, body }) => ({
      title,
      whenToRead,
      body,
    }));
  }

  /** Every revision that waits on review, oldest first, without its body. */
  async pendingHeads(
    em: EntityManager = this.em,
  ): Promise<{ id: string; title: string }[]> {
    const rows = await em.find(
      KnowledgeRevision,
      { status: 'pending' },
      {
        fields: ['id', 'title'],
        orderBy: { createdAt: 'asc', id: 'asc' },
        disableIdentityMap: true,
      },
    );
    return rows.map((row) => ({ id: row.id, title: row.title }));
  }

  /** Newest first; bodies are left for the one revision opened. */
  async heads(
    documentId: string,
    em: EntityManager = this.em,
  ): Promise<KnowledgeRevision[]> {
    return em.find(
      KnowledgeRevision,
      { documentId },
      {
        orderBy: { createdAt: 'desc', rev: 'desc', id: 'desc' },
        exclude: ['body'],
      },
    ) as Promise<KnowledgeRevision[]>;
  }

  /** The applied revision at `rev`, whole, when it is still kept. */
  async appliedAt(
    documentId: string,
    rev: number,
    em: EntityManager = this.em,
  ): Promise<KnowledgeRevision | null> {
    return em.findOne(KnowledgeRevision, {
      documentId,
      rev,
      status: 'applied',
    });
  }

  /** Drop decided revisions past the newest `keep`; pending ones always stay. */
  async trim(
    documentId: string,
    keep: number,
    em: EntityManager,
  ): Promise<void> {
    const decided: KnowledgeRevisionStatus[] = ['applied', 'rejected'];
    const rows = await this.database(em)
      .selectFrom('knowledge_revisions')
      .select('id')
      .where('document_id', '=', documentId)
      .where('status', 'in', decided)
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .offset(keep)
      .limit(1000)
      .execute();
    await this.deleteIds(
      rows.map((row) => row.id),
      em,
    );
  }

  /**
   * Name the place the documents stand in on their waiting changes that name
   * none (rows written before a change recorded it), so a move that follows
   * is seen when one is approved.
   */
  async keepPendingPlace(
    documentIds: readonly string[],
    placeKey: string,
    em: EntityManager,
  ): Promise<void> {
    if (documentIds.length === 0) {
      return;
    }
    await this.database(em)
      .updateTable('knowledge_revisions')
      .set({ place_key: placeKey })
      .where('document_id', 'in', [...documentIds])
      .where('status', '=', 'pending')
      .where('place_key', 'is', null)
      .execute();
  }

  async deleteForDocuments(
    documentIds: readonly string[],
    em: EntityManager,
  ): Promise<void> {
    if (documentIds.length === 0) {
      return;
    }
    await this.database(em)
      .deleteFrom('knowledge_revisions')
      .where('document_id', 'in', [...documentIds])
      .execute();
  }

  private async deleteIds(
    ids: readonly string[],
    em: EntityManager,
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.database(em)
      .deleteFrom('knowledge_revisions')
      .where('id', 'in', [...ids])
      .execute();
  }

  private database(em: EntityManager) {
    return em.getKysely<KnowledgeTextDatabase>({ convertValues: false });
  }
}
