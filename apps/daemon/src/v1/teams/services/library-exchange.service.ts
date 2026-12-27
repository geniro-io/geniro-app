import { readFile } from 'node:fs/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import { z } from 'zod';

import { atomicWrite } from '../../../utils/atomic-file';
import type {
  KnowledgeList,
  KnowledgeListQuery,
} from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { placeKeyOf } from '../../knowledge/utils/knowledge-text';
import { ProjectDao } from '../../projects/dao/project.dao';
import type {
  ExportLibraryInput,
  ImportLibraryInput,
  LibraryExchangeKind,
  LibraryExportOptions,
  LibraryImported,
  LibraryImportPreview,
} from '../library-exchange.types';
import {
  exchangedAgent,
  type ExchangeFile,
  exchangeText,
  type ImportPlan,
  parseExchangeFile,
  planImport,
  sharedBasedTeam,
  sharedOwnTeam,
} from '../utils/library-exchange';
import { teamFileHash } from '../utils/team-hash';
import { slugifyTeamName } from '../utils/team-slug';
import { type TeamFiles, TeamStoreService } from './team-store.service';

const DOCUMENTS_A_PAGE = 200;

/** What an import that never finished may have filed, by where and since when. */
const InterruptedImportSchema = z.object({
  place: z.string(),
  since: z.string(),
});

/** Agents and teams as one file each, for another Mac. */
@Injectable()
export class LibraryExchangeService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LibraryExchangeService.name);

  constructor(
    private readonly store: TeamStoreService,
    private readonly knowledge: KnowledgeService,
    private readonly projects: ProjectDao,
    private readonly em: EntityManager,
  ) {}

  /** An import a stop cut off leaves no agents or teams, so its documents go too. */
  async onApplicationBootstrap(): Promise<void> {
    await this.store.agents
      .settleInterrupted(async (note) => {
        const cut = InterruptedImportSchema.safeParse(JSON.parse(note));
        if (
          cut.success &&
          !(await this.takeBack(await this.importedSince(cut.data)))
        ) {
          throw new Error('not every document could be taken back');
        }
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `documents of an unfinished import stay until the next launch: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }

  private async importedSince({
    place,
    since,
  }: z.infer<typeof InterruptedImportSchema>): Promise<string[]> {
    const documents = await this.documentsIn({ place, status: 'waiting' });
    return documents.flatMap(({ id, status, createdAt, source }) =>
      status === 'proposed' && source.actor === 'import' && createdAt >= since
        ? [id]
        : [],
    );
  }

  private async documentsIn(
    query: Pick<KnowledgeListQuery, 'place' | 'status'>,
  ): Promise<KnowledgeList['documents']> {
    const documents: KnowledgeList['documents'] = [];
    let cursor: string | undefined;
    do {
      const page = await this.knowledge.list({
        ...query,
        limit: DOCUMENTS_A_PAGE,
        ...(cursor === undefined ? {} : { cursor }),
      });
      documents.push(...page.documents);
      cursor = page.next ?? undefined;
    } while (cursor !== undefined);
    return documents;
  }

  async options(
    kind: LibraryExchangeKind,
    id: string,
  ): Promise<LibraryExportOptions> {
    const files = await this.store.files();
    const file = this.collect(files, kind, id);
    const name = file.team?.name ?? file.agents.get(file.agentId!)?.name ?? id;
    const used = new Set(
      [file.team, file.baseTeam].flatMap((team) =>
        team === null
          ? []
          : 'basedOn' in team
            ? (team.changes.add ?? []).map(({ uses }) => uses)
            : team.members.map(({ uses }) => uses),
      ),
    );
    return {
      kind,
      name,
      fileName: `${slugifyTeamName(name)}.${kind}.yaml`,
      agents: [...file.agents].map(([agentId, agent]) => ({
        id: agentId,
        name: agent.name,
        base: kind === 'agent' ? agentId !== file.agentId : !used.has(agentId),
      })),
      baseTeam: file.baseTeam?.name ?? null,
      documents: kind === 'team' ? await this.documentsOf(files, id) : [],
    };
  }

  async exportTo(input: ExportLibraryInput): Promise<void> {
    if (!/\.ya?ml$/i.test(input.path)) {
      throw new BadRequestException(
        'LIBRARY_EXPORT_FAILED',
        'Export target must be a .yaml file',
      );
    }
    const file = this.collect(await this.store.files(), input.kind, input.id);
    for (const id of input.documentIds) {
      const document = await this.knowledge.get(id);
      if (document === null) {
        throw new ConflictException(
          'KNOWLEDGE_CHANGED',
          'A picked document is gone: open the export again',
        );
      }
      const { handle, title, whenToRead, body } = document;
      file.documents.push({ handle, title, whenToRead, body });
    }
    try {
      await atomicWrite(input.path, exchangeText(file));
    } catch {
      throw new BadRequestException(
        'LIBRARY_EXPORT_FAILED',
        `Cannot write ${input.path}`,
      );
    }
  }

  async preview(input: {
    path: string;
    use: readonly string[];
  }): Promise<LibraryImportPreview> {
    const { file, hash } = await this.read(input.path);
    const plan = planImport(file, await this.store.files(), new Set(input.use));
    const handles =
      plan.documentsTeam === null
        ? []
        : await this.knowledge.importHandles(
            placeKeyOf({
              projectId: null,
              teamSlug: plan.documentsTeam.slug,
            }),
            file.documents.map(({ handle }) => handle),
          );
    return {
      kind: file.kind,
      name: plan.main.name,
      hash,
      items: plan.items,
      documents: file.documents.map(({ handle, title, whenToRead }, at) => ({
        title,
        whenToRead,
        handle,
        as: handles[at] ?? handle,
      })),
      documentsPlace:
        file.documents.length === 0 ? null : (plan.documentsTeam?.name ?? null),
      notApplied: plan.notApplied,
    };
  }

  /** Write the file's agents, teams and documents, all or none. */
  async importFrom(input: ImportLibraryInput): Promise<LibraryImported> {
    const { file, hash } = await this.read(input.path);
    if (input.hash !== undefined && input.hash !== hash) {
      throw new ConflictException(
        'LIBRARY_FILE_CHANGED',
        'The file changed since it was opened: open it again',
      );
    }
    let plan: ImportPlan | null = null;
    await this.store.landNew(
      (files) => {
        plan = planImport(file, files, new Set(input.use));
        return plan.entries;
      },
      {
        note: () =>
          file.documents.length === 0
            ? undefined
            : JSON.stringify({
                place: this.documentsPlaceOf(plan!),
                since: new Date().toISOString(),
              }),
        first: async () => {
          const made = await this.fileDocuments(
            file,
            this.documentsPlaceOf(plan!),
          );
          return async () => {
            await this.takeBack(made);
          };
        },
      },
    );
    const { main, entries } = plan!;
    return {
      kind: file.kind,
      ...main,
      agents: entries.agents.length,
      documents: file.documents.length,
    };
  }

  private documentsPlaceOf(plan: ImportPlan): string {
    return placeKeyOf({
      projectId: null,
      teamSlug: plan.documentsTeam?.slug ?? null,
    });
  }

  /** The documents of a file as proposals in `place`, all or none. */
  private async fileDocuments(
    file: ExchangeFile,
    place: string,
  ): Promise<string[]> {
    const made: string[] = [];
    try {
      for (const text of file.documents) {
        const outcome = await this.knowledge.create(
          { ...text, place },
          'import',
        );
        if (outcome.kind !== 'applied' && outcome.kind !== 'proposed') {
          throw new BadRequestException(
            'LIBRARY_DOCUMENT_REFUSED',
            `The document “${text.title}” cannot be added, so nothing was imported`,
          );
        }
        if (outcome.created) {
          made.push(outcome.document.id);
        }
      }
      return made;
    } catch (error) {
      await this.takeBack(made);
      throw error;
    }
  }

  /** Whether every one of them is gone. */
  private async takeBack(documentIds: readonly string[]): Promise<boolean> {
    let gone = true;
    for (const id of documentIds) {
      try {
        const [waiting] = (await this.knowledge.revisions(id)).revisions;
        const outcome =
          waiting === undefined
            ? null
            : await this.knowledge.reject(waiting.id);
        if (outcome === null || outcome.kind !== 'rejected') {
          throw new Error(`document ${id} is not a proposal any more`);
        }
      } catch (error) {
        gone = false;
        this.logger.warn(
          `a document of a refused import stays: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return gone;
  }

  private async read(
    path: string,
  ): Promise<{ file: ExchangeFile; hash: string }> {
    let source: string;
    try {
      source = await readFile(path, 'utf8');
    } catch {
      throw new BadRequestException(
        'LIBRARY_FILE_UNREADABLE',
        `Cannot read ${path}`,
      );
    }
    return { file: parseExchangeFile(source), hash: teamFileHash(source) };
  }

  /** The entry and everything it stands on: its base, its agents and theirs. */
  private collect(
    files: TeamFiles,
    kind: LibraryExchangeKind,
    id: string,
  ): ExchangeFile {
    const file: ExchangeFile = {
      kind,
      agents: new Map(),
      agentId: kind === 'agent' ? id : null,
      team: null,
      baseTeam: null,
      documents: [],
    };
    const addAgent = (agentId: string): void => {
      if (file.agents.has(agentId)) {
        return;
      }
      this.store.agents.wireOf(files.agents, agentId);
      const { definition } = files.agents.agents.get(agentId)!;
      if ('basedOn' in definition) {
        addAgent(definition.basedOn);
      }
      file.agents.set(agentId, exchangedAgent(agentId, definition));
    };
    if (kind === 'agent') {
      addAgent(id);
      return file;
    }
    this.store.wireOf(files, id);
    const document = files.teams.get(id)?.document;
    const base =
      document?.kind === 'based'
        ? files.teams.get(document.definition.basedOn)?.document
        : undefined;
    if (document === undefined || document.kind === 'inline') {
      throw new NotFoundException('TEAM_NOT_FOUND', `No team '${id}'`);
    }
    if (document.kind === 'own') {
      document.definition.members.forEach(({ uses }) => addAgent(uses));
      file.team = sharedOwnTeam(document.definition);
      return file;
    }
    if (base?.kind !== 'own') {
      throw new NotFoundException(
        'TEAM_NOT_FOUND',
        `No team '${document.definition.basedOn}'`,
      );
    }
    base.definition.members.forEach(({ uses }) => addAgent(uses));
    (document.definition.changes.add ?? []).forEach(({ uses }) =>
      addAgent(uses),
    );
    file.team = sharedBasedTeam(document.definition, base.definition);
    file.baseTeam = {
      ...sharedOwnTeam(base.definition),
      id: document.definition.basedOn,
    };
    return file;
  }

  private async documentsOf(
    files: TeamFiles,
    slug: string,
  ): Promise<LibraryExportOptions['documents']> {
    const entry = this.store.entriesOf(files).find(({ id }) => id === slug)!;
    const team = entry.basedOn ?? slug;
    const project =
      entry.projectId === null
        ? null
        : await this.projects.getById(entry.projectId, this.em.fork());
    const places = [
      {
        key: placeKeyOf({ projectId: null, teamSlug: team }),
        place: 'team' as const,
        name: this.store.wireOf(files, team).team.name,
      },
      ...(project === null
        ? []
        : [
            {
              key: placeKeyOf({ projectId: project.id, teamSlug: null }),
              place: 'project' as const,
              name: project.name,
            },
          ]),
      {
        key: placeKeyOf({ projectId: null, teamSlug: null }),
        place: 'global' as const,
        name: 'Global',
      },
    ];
    const documents: LibraryExportOptions['documents'] = [];
    for (const { key, place, name } of places) {
      documents.push(
        ...(await this.documentsIn({ place: key })).map((document) => ({
          id: document.id,
          title: document.title,
          bodyBytes: document.bodyBytes,
          place,
          placeName: name,
          reviewed: document.approvedAt !== null,
          ticked: place === 'team',
        })),
      );
    }
    return documents;
  }
}
