import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import type { RowsReturned, RowThere } from '../../machines/utils/given-rows';
import { KnowledgeDocumentDao } from '../dao/knowledge-document.dao';
import { KnowledgeRevisionDao } from '../dao/knowledge-revision.dao';
import { KnowledgeDocument } from '../entity/knowledge-document.entity';
import {
  KNOWLEDGE_PENDING_MAX,
  KNOWLEDGE_REVISIONS_KEPT,
  type KnowledgeActor,
  type KnowledgeText,
} from '../knowledge.types';
import {
  copyText,
  revisionOf,
  sourceOf,
  stampSource,
} from '../utils/knowledge-row';
import { freeHandle, placeKeyOf } from '../utils/knowledge-text';
import {
  markedDocument,
  type MarkedDocuments,
  saysAsMarked,
  type TravellingDocument,
  type TravellingProposal,
} from '../utils/knowledge-travel';
import { KnowledgeService } from './knowledge.service';

/**
 * This Mac's side of the documents its chats on other machines work with. What
 * comes back stands as an agent's write under the user's own review setting; a
 * document changed on both sides keeps this Mac's text, and the other waits as
 * a proposal. Nothing said there deletes a document here.
 */
@Injectable()
export class KnowledgeReturns {
  constructor(
    private readonly em: EntityManager,
    private readonly documents: KnowledgeDocumentDao,
    private readonly revisions: KnowledgeRevisionDao,
    private readonly knowledge: KnowledgeService,
  ) {}

  /** The documents a machine is to hold, each with its mark. */
  async sharedWith(placeKeys: ReadonlySet<string>): Promise<MarkedDocuments> {
    const rows = await this.documents.getAll(
      { placeKey: { $in: [...placeKeys] } },
      undefined,
      this.em.fork(),
    );
    return new Map(rows.map((row) => [row.id, markedDocument(row)]));
  }

  /** `where` is the machine's name, for the words the user reads. */
  take(
    rows: readonly RowThere<TravellingDocument>[],
    placeKeys: ReadonlySet<string>,
    where: string,
  ): Promise<RowsReturned> {
    return this.knowledge.inOrder(async () => {
      const taken = new Set<string>();
      const refused = new Set<string>();
      for (const { id, base, now, row } of rows) {
        if (!this.knowledge.agentsMayWrite) {
          refused.add(id);
          continue;
        }
        if (row === null) {
          if (now === null && base !== null) {
            await this.archive(id, base, placeKeys);
          }
          continue;
        }
        const end =
          row.id === id && (await this.mayTake(row, placeKeys))
            ? await this.takeOne(row, base, where)
            : 'refused';
        if (end === 'taken') {
          taken.add(id);
        } else if (end === 'refused') {
          refused.add(id);
        }
      }
      return { taken, refused };
    });
  }

  /** What agents there propose to documents they did not change: `taken` waits for the user here now, or has nothing to wait for. */
  takeProposals(
    proposals: readonly TravellingProposal[],
    placeKeys: ReadonlySet<string>,
  ): Promise<RowsReturned> {
    return this.knowledge.inOrder(async () => {
      const taken = new Set<string>();
      const refused = new Set<string>();
      const em = this.em.fork();
      for (const proposal of proposals) {
        const row = await this.documents.getById(proposal.documentId, em);
        // A document deleted here takes its proposals along; any other end leaves one waiting there.
        const isSettled =
          row === null ||
          (this.knowledge.agentsMayWrite &&
            placeKeys.has(row.placeKey) &&
            this.knowledge.refusalOf(proposal) === null &&
            (await this.propose(row, proposal, proposal.reason, em)));
        (isSettled ? taken : refused).add(proposal.id);
      }
      return { taken, refused };
    });
  }

  private async mayTake(
    row: TravellingDocument,
    placeKeys: ReadonlySet<string>,
  ): Promise<boolean> {
    if (
      placeKeyOf(row) !== row.placeKey ||
      !placeKeys.has(row.placeKey) ||
      this.knowledge.refusalOf(row) !== null
    ) {
      return false;
    }
    const mine = await this.documents.getById(row.id, this.em.fork());
    return mine === null || placeKeys.has(mine.placeKey);
  }

  /** The user deleted it from a card there. Here it is put away, where it can be brought back. */
  private async archive(
    id: string,
    base: string,
    placeKeys: ReadonlySet<string>,
  ): Promise<void> {
    const em = this.em.fork();
    const mine = await this.documents.getById(id, em);
    if (
      mine?.status !== 'active' ||
      !placeKeys.has(mine.placeKey) ||
      !saysAsMarked(markedDocument(mine).row, base)
    ) {
      return;
    }
    mine.status = 'archived';
    await em.flush();
    this.knowledge.announce(mine, 'archived');
  }

  /** `taken`: this Mac has just that document afterwards; `refused`: it could not be kept here at all. */
  private async takeOne(
    row: TravellingDocument,
    base: string | null,
    where: string,
  ): Promise<'taken' | 'beside' | 'refused'> {
    const em = this.em.fork();
    const mine = await this.documents.getById(row.id, em);
    if (mine === null) {
      if (row.status !== 'archived') {
        await this.create(
          row,
          // With a base it was here once: the user deleted it, and only the user brings it back.
          base === null
            ? null
            : `Changed by a chat on ${where} after it was deleted on this Mac.`,
          em,
        );
      }
      return row.status === 'archived' ? 'beside' : 'taken';
    }
    const { row: now, mark } = markedDocument(mine);
    const untouched =
      base === null
        ? mine.sourceRunId === row.sourceRunId && mine.approvedAt === null
        : saysAsMarked(now, base);
    const newText = !sameText(now, row);
    const direct = this.knowledge.settings.agentWrites === 'direct';
    if (!untouched || (newText && !direct)) {
      const kept =
        !newText ||
        (await this.propose(
          mine,
          row,
          untouched
            ? row.reason
            : `Changed by a chat on ${where} while it was changed on this Mac too.`,
          em,
        ));
      return kept ? 'beside' : 'refused';
    }
    if (newText) {
      await this.apply(mine, row, em);
    }
    if (mark === base && mine.searchOnly !== row.searchOnly) {
      mine.searchOnly = row.searchOnly;
      await em.flush();
      this.knowledge.announce(mine, 'updated');
    }
    const stands = await this.place(mine, row, em);
    return stands && mine.status !== 'proposed' ? 'taken' : 'beside';
  }

  /** `asked`: why the user is asked first, whatever agents may do. */
  private async create(
    row: TravellingDocument,
    asked: string | null,
    em: Entities,
  ): Promise<void> {
    const direct =
      asked === null &&
      this.knowledge.settings.agentWrites === 'direct' &&
      row.status === 'active';
    const actor = authorOf(row);
    const made = new KnowledgeDocument();
    made.id = row.id;
    made.placeKey = row.placeKey;
    made.projectId = row.projectId;
    made.teamSlug = row.teamSlug;
    made.handle = freeHandle(
      row.handle,
      new Set(await this.documents.handlesIn(row.placeKey, em)),
    );
    made.status = direct ? 'active' : 'proposed';
    made.rev = direct ? Math.max(row.rev, 1) : 0;
    copyText(made, row);
    stampSource(made, sourceOf(actor));
    em.persist(made);
    em.persist(
      revisionOf(
        { ...made, rev: 0 },
        row,
        actor,
        asked ?? row.reason,
        direct ? 'applied' : 'pending',
        direct ? made.rev : null,
      ),
    );
    await em.flush();
    this.knowledge.announce(made, direct ? 'created' : 'proposed');
  }

  private async apply(
    mine: KnowledgeDocument,
    row: TravellingDocument,
    em: Entities,
  ): Promise<void> {
    const rev = Math.max(mine.rev + 1, row.rev);
    const actor = authorOf(row);
    em.persist(revisionOf(mine, row, actor, row.reason, 'applied', rev));
    copyText(mine, row);
    mine.rev = rev;
    mine.approvedAt = null;
    stampSource(mine, sourceOf(actor));
    await em.flush();
    await this.revisions.trim(mine.id, KNOWLEDGE_REVISIONS_KEPT, em);
    this.knowledge.announce(mine, 'updated');
  }

  /** Whether it stands where the user put it from a card of that chat, and whether it is archived. */
  private async place(
    mine: KnowledgeDocument,
    row: TravellingDocument,
    em: Entities,
  ): Promise<boolean> {
    const moved = mine.placeKey !== row.placeKey || mine.handle !== row.handle;
    if (moved) {
      const there = await this.documents.handlesIn(row.placeKey, em);
      if ([...there].includes(row.handle)) {
        return false;
      }
      await this.knowledge.leaveAddress(mine, em);
      await this.revisions.keepPendingPlace([mine.id], mine.placeKey, em);
      mine.placeKey = row.placeKey;
      mine.projectId = row.projectId;
      mine.teamSlug = row.teamSlug;
      mine.handle = row.handle;
    }
    const settled =
      mine.status !== 'proposed' &&
      row.status !== 'proposed' &&
      mine.status !== row.status;
    if (settled) {
      mine.status = row.status;
    }
    if (moved || settled) {
      await em.flush();
      this.knowledge.announce(
        mine,
        settled && mine.status === 'archived' ? 'archived' : 'updated',
      );
    }
    return true;
  }

  private async propose(
    row: KnowledgeDocument,
    text: KnowledgeText & Author,
    reason: string | null,
    em: Entities,
  ): Promise<boolean> {
    const waiting = await this.revisions.pendingTexts(row.id, em);
    if (
      sameText(row, text) ||
      waiting.some((proposal) => sameText(proposal, text))
    ) {
      return true;
    }
    if (waiting.length >= KNOWLEDGE_PENDING_MAX) {
      return false;
    }
    em.persist(revisionOf(row, text, authorOf(text), reason, 'pending', null));
    await em.flush();
    this.knowledge.announce(row, 'proposed');
    return true;
  }
}

type Entities = ReturnType<EntityManager['fork']>;
type Author = Pick<
  TravellingDocument,
  'sourceRunId' | 'sourceAgentKind' | 'sourceModel'
>;

function authorOf(row: Author): KnowledgeActor {
  return {
    kind: 'agent',
    runId: row.sourceRunId ?? '',
    memberId: '',
    agentKind: row.sourceAgentKind,
    model: row.sourceModel,
  };
}

function sameText(mine: KnowledgeText, theirs: KnowledgeText): boolean {
  return (
    mine.title === theirs.title.trim() &&
    mine.whenToRead === theirs.whenToRead.trim() &&
    mine.body === theirs.body.trim()
  );
}
