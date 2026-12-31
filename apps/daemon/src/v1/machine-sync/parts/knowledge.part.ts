import type { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { KnowledgeAddress } from '../../knowledge/entity/knowledge-address.entity';
import { KnowledgeDocument } from '../../knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../knowledge/entity/knowledge-revision.entity';
import { KnowledgeConfigSchema } from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { KnowledgeEventBus } from '../../knowledge/services/knowledge-events.bus';
import { KnowledgeReturns } from '../../knowledge/services/knowledge-returns.service';
import { placeKeyOf } from '../../knowledge/utils/knowledge-text';
import {
  arrived,
  markedDocument,
  type TravellingDocument,
  TravellingDocumentSchema,
  TravellingProposalSchema,
} from '../../knowledge/utils/knowledge-travel';
import {
  counted,
  inLots,
  type SyncAnswer,
  type SyncedMachine,
  SyncedPart,
  waiting,
} from '../../machines/adapters/synced-part';
import {
  answerRows,
  GivenRows,
  isChanged,
  markOf,
  rowGivenSchema,
  rowGoneSchema,
  rowThereSchema,
} from '../../machines/utils/given-rows';
import { KNOWLEDGE_SETTINGS } from '../services/home-store';
import { HomeStores } from '../services/home-stores.service';
import { SettledReturns } from '../services/settled-returns.service';

const SETTINGS_MARK = 'knowledge-settings-mark';

const thereSchema = z.object({
  rows: z.array(rowThereSchema(TravellingDocumentSchema)),
  proposals: z.array(TravellingProposalSchema),
  settings: z.string().nullable().describe('The mark of the settings there'),
});
type There = z.infer<typeof thereSchema>;

const givenSchema = z.object({
  settings: z
    .object({
      mark: z.string(),
      knowledge: KnowledgeConfigSchema,
      projects: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .nullable(),
  rows: z.array(rowGivenSchema(TravellingDocumentSchema)),
  gone: z.array(rowGoneSchema),
  proposals: z.array(z.string()).describe('Proposals the Mac has by now'),
});
type Given = z.infer<typeof givenSchema>;

/** What the machine keeps of a Mac's documents, row by row. */
const documents = new GivenRows<TravellingDocument>('knowledge', {
  markNow: async (id, em) => {
    const row = await em.findOne(KnowledgeDocument, { id }, { refresh: true });
    return row === null ? null : markedDocument(row).mark;
  },
  put: async (row, em) => {
    const document = arrived(row);
    await em.nativeDelete(KnowledgeDocument, { id: row.id });
    // What an agent proposed since the Mac looked goes there with the next look.
    await em.nativeDelete(KnowledgeRevision, {
      documentId: row.id,
      status: { $ne: 'pending' },
    });
    em.clear();
    await em.insert(KnowledgeDocument, document);
    return markedDocument(document).mark;
  },
  remove: async (id, em) => {
    await em.nativeDelete(KnowledgeRevision, { documentId: id });
    await em.nativeDelete(KnowledgeAddress, { documentId: id });
    await em.nativeDelete(KnowledgeDocument, { id });
  },
});

/** The knowledge base, of the whole Mac and of the projects and teams at work on the machine. */
@Injectable()
export class KnowledgePart extends SyncedPart<There, Given> {
  readonly id = 'knowledge';
  readonly title = 'Memory and knowledge';
  readonly thereSchema = thereSchema;
  readonly givenSchema = givenSchema;

  constructor(
    private readonly homes: HomeStores,
    private readonly knowledge: KnowledgeService,
    private readonly returns: KnowledgeReturns,
    private readonly events: KnowledgeEventBus,
    private readonly settled: SettledReturns,
  ) {
    super();
  }

  async read(home: string): Promise<There> {
    const store = await this.homes.open(home);
    return store.knowledge.inOrder(async () => {
      const em = store.fork();
      const rows = await em.find(KnowledgeDocument, {});
      const revisions = await em.find(
        KnowledgeRevision,
        {},
        { orderBy: { createdAt: 'asc' } },
      );
      const reasons = new Map(
        revisions.map(({ documentId, reason }) => [documentId, reason]),
      );
      const proposed = new Set(
        rows.filter(({ status }) => status === 'proposed').map(({ id }) => id),
      );
      return {
        rows: await documents.look(
          new Map(
            rows.map((row) => [
              row.id,
              markedDocument(row, reasons.get(row.id) ?? null),
            ]),
          ),
          em,
        ),
        proposals: revisions
          .filter(
            ({ status, documentId }) =>
              status === 'pending' && !proposed.has(documentId),
          )
          .map((revision) => ({
            id: revision.id,
            documentId: revision.documentId,
            title: revision.title,
            whenToRead: revision.whenToRead,
            body: revision.body,
            sourceRunId: revision.sourceRunId,
            sourceAgentKind: revision.sourceAgentKind,
            sourceModel: revision.sourceModel,
            reason: revision.reason,
          })),
        settings: await store.fact(SETTINGS_MARK),
      };
    });
  }

  override async unreturned(home: string): Promise<string[]> {
    const { rows, proposals } = await this.read(home);
    const changed = rows.filter(isChanged).length + proposals.length;
    return changed === 0 ? [] : [counted(changed, 'document')];
  }

  async take(home: string, given: Given): Promise<void> {
    const store = await this.homes.open(home);
    await store.knowledge.inOrder(() =>
      store.fork().transactional(async (em) => {
        await em.nativeDelete(KnowledgeRevision, {
          id: { $in: given.proposals },
        });
        await documents.take(
          given.rows,
          await withoutProposals(given.gone, em),
          em,
        );
        if (given.settings !== null) {
          const { mark, knowledge, projects } = given.settings;
          await store.setProjects(projects, em);
          await store.setFact(
            KNOWLEDGE_SETTINGS,
            JSON.stringify(knowledge),
            em,
          );
          await store.setFact(SETTINGS_MARK, mark, em);
        }
      }),
    );
    if (given.settings !== null) {
      store.knowledge.setConfig(given.settings.knowledge);
    }
  }

  async answer(
    there: There,
    machine: SyncedMachine,
  ): Promise<SyncAnswer<Given>> {
    const places = placesOf(
      machine.projects.map(({ id }) => id),
      machine.teams,
    );
    const known = placesOf(machine.known.projectIds, machine.known.teams);
    const returned = await this.settled.settle(
      { geniroId: machine.geniroId, kind: this.id },
      there.rows.filter(isChanged),
      (rows) => this.returns.take(rows, known, machine.name),
    );
    const proposed = await this.settled.settle(
      { geniroId: machine.geniroId, kind: 'knowledge-proposal' },
      there.proposals.map((proposal) => ({ ...proposal, now: proposal.id })),
      (proposals) => this.returns.takeProposals(proposals, known),
    );
    const shared = await this.returns.sharedWith(places);
    const { rows, gone } = answerRows(there.rows, shared, returned);
    // A document takes its proposals along, and these have no other place yet.
    const waitedFor = new Set(
      there.proposals
        .filter(({ id }) => proposed.refused.has(id))
        .map(({ documentId }) => documentId),
    );
    const settings = {
      knowledge: this.knowledge.settings,
      projects: machine.projects.map(({ id, name }) => ({ id, name })),
    };
    const mark = markOf(settings);
    const nothing: Given = {
      settings: null,
      rows: [],
      gone: [],
      proposals: [],
    };
    const lots = inLots(rows).map((lot, at) => ({
      ...nothing,
      ...(at === 0
        ? {
            settings: there.settings === mark ? null : { mark, ...settings },
            gone: gone.filter(({ id }) => !waitedFor.has(id)),
            proposals: [...proposed.taken],
          }
        : {}),
      rows: lot,
    }));
    return {
      gives: lots.filter((given) => markOf(given) !== markOf(nothing)),
      holds: shared.size === 0 ? null : counted(shared.size, 'document'),
      stayed: waiting(
        returned.refused.size + proposed.refused.size,
        'document',
        machine.name,
        this.knowledge.agentsMayWrite,
      ),
    };
  }

  onChanged(listener: () => void): () => void {
    const listening = this.events.allChanges().subscribe(listener);
    const stop = this.knowledge.onConfigured(listener);
    return () => {
      listening.unsubscribe();
      stop();
    };
  }
}

/** Those of the documents to go to which no agent proposed anything since the Mac looked. */
async function withoutProposals(
  gone: Given['gone'],
  em: EntityManager,
): Promise<Given['gone']> {
  const ids = gone.map(({ id }) => id);
  const [filed, proposals] = await Promise.all([
    em.find(KnowledgeDocument, { id: { $in: ids }, status: 'proposed' }),
    em.find(KnowledgeRevision, {
      documentId: { $in: ids },
      status: 'pending',
    }),
  ]);
  const own = new Set(filed.map(({ id }) => id));
  const waiting = new Set(proposals.map(({ documentId }) => documentId));
  return gone.filter(({ id }) => own.has(id) || !waiting.has(id));
}

/** This Mac's own place with those of the projects and the teams. */
function placesOf(
  projectIds: readonly string[],
  teams: readonly string[],
): Set<string> {
  return new Set([
    placeKeyOf({ projectId: null, teamSlug: null }),
    ...projectIds.map((projectId) => placeKeyOf({ projectId, teamSlug: null })),
    ...teams.map((teamSlug) => placeKeyOf({ projectId: null, teamSlug })),
  ]);
}
