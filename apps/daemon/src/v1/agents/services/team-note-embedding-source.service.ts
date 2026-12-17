import { createHash } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';

import {
  EMBEDDING_MEANING_CANDIDATES,
  type EmbedDocument,
  TEAM_NOTES_SOURCE,
} from '../../embeddings/embeddings.types';
import { EmbeddingIndexService } from '../../embeddings/services/embedding-index.service';
import { ItemDao } from '../dao/item.dao';
import { foldTeamNotes } from '../utils/team-note-fold';

function sourceIdOf(runId: string, seq: number): string {
  return `${runId}/${seq}`;
}

function seqOf(sourceId: string): number {
  return Number(sourceId.slice(sourceId.lastIndexOf('/') + 1));
}

/**
 * Team notes as search by meaning reads them. Only the notes of a thread at
 * work are embedded: {@link keep} is called with its notes when a pass starts
 * and with each note as it is written, so old threads cost nothing until they
 * run again. The vectors go with the run, as its chat messages' do.
 */
@Injectable()
export class TeamNoteEmbeddingSource implements OnModuleInit {
  constructor(
    private readonly em: EntityManager,
    private readonly itemDao: ItemDao,
    @Optional() private readonly embeddings?: EmbeddingIndexService,
  ) {}

  onModuleInit(): void {
    this.embeddings?.registerDocuments({
      source: TEAM_NOTES_SOURCE,
      inventory: () => Promise.resolve([]),
      documents: (ids) => this.documents(ids),
    });
  }

  keep(runId: string, seqs: readonly number[]): void {
    this.embeddings?.enqueue(
      TEAM_NOTES_SOURCE,
      seqs.map((seq) => sourceIdOf(runId, seq)),
    );
  }

  /** Those of `seqs` whose meaning is nearest the query, best first; none when search by meaning cannot answer. */
  async nearest(
    runId: string,
    query: string,
    seqs: readonly number[],
  ): Promise<number[]> {
    const scored =
      (await this.embeddings?.scoreDocuments(
        TEAM_NOTES_SOURCE,
        query,
        seqs.map((seq) => sourceIdOf(runId, seq)),
        EMBEDDING_MEANING_CANDIDATES,
      )) ?? [];
    return scored.map(({ sourceId }) => seqOf(sourceId));
  }

  private async documents(ids: readonly string[]): Promise<EmbedDocument[]> {
    const byRun = new Map<string, Set<number>>();
    for (const id of ids) {
      const runId = id.slice(0, id.lastIndexOf('/'));
      byRun.set(runId, (byRun.get(runId) ?? new Set()).add(seqOf(id)));
    }
    const documents: EmbedDocument[] = [];
    for (const [runId, seqs] of byRun) {
      for (const note of foldTeamNotes(
        await this.itemDao.teamNoteRows(runId, this.em.fork()),
      )) {
        if (seqs.has(note.seq)) {
          const text =
            note.subject === null ? note.text : `${note.subject}\n${note.text}`;
          documents.push({
            sourceId: sourceIdOf(runId, note.seq),
            textHash: createHash('sha256').update(text).digest('hex'),
            chunks: [text],
          });
        }
      }
    }
    return documents;
  }
}
