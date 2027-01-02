import type { EntityManager } from '@mikro-orm/sqlite';

import type { EmbeddingIndexService } from '../../embeddings/services/embedding-index.service';
import type { ItemDao } from '../dao/item.dao';
import { PullRequestStandings } from '../services/pull-request-standings';
import {
  TeamNoteBroker,
  type TeamNoteWriter,
} from '../services/team-note.broker';
import { TeamNoteEmbeddingSource } from '../services/team-note-embedding-source.service';

/** A note broker with no pull request read and search by meaning off, unless a spec hands it either. */
export function teamNoteBrokerOver(
  em: EntityManager,
  itemDao: ItemDao,
  {
    standings = new PullRequestStandings(),
    embeddings,
  }: {
    standings?: PullRequestStandings;
    embeddings?: EmbeddingIndexService;
  } = {},
): TeamNoteBroker {
  return new TeamNoteBroker(
    em,
    itemDao,
    standings,
    new TeamNoteEmbeddingSource(em, itemDao, embeddings),
  );
}

export function writerOf(caller: string): TeamNoteWriter {
  const [memberId, conversationId] = caller.split('/');
  return {
    memberId: memberId!,
    conversationId: conversationId ?? null,
    callId: conversationId === undefined ? null : `call-${conversationId}`,
  };
}
