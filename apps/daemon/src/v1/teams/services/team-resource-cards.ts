import type { Stats } from 'node:fs';
import { lstat } from 'node:fs/promises';

import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BaseException } from '@packages/common';

import {
  HOST_DELETE_TEAM_TOOL,
  HOST_EXPORT_TEAM_TOOL,
  HOST_IMPORT_TEAM_TOOL,
  type HostResourceOutcome,
  type ResourceCardConsequence,
} from '../../agents/chat.types';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import { notSavedOf, refusalOf } from '../../agents/utils/resource-card-values';
import type {
  LibraryExchangeKind,
  LibraryImportItem,
  LibraryImportPreview,
} from '../library-exchange.types';
import { isAbsoluteYamlPath } from '../utils/team-file-paths';
import { LibraryExchangeService } from './library-exchange.service';
import { TeamChatService } from './team-chat.service';
import { TeamLibraryService } from './team-library.service';
import { TeamStoreService } from './team-store.service';

export interface DeleteTeamArgs {
  slug: string;
}

export interface ImportTeamArgs {
  path: string;
}

export interface ExportTeamArgs {
  slug?: string;
  /** A saved agent's id, in place of a team. */
  agent?: string;
  path: string;
}

function refused(code: string, message: string): ResourceCardPrepared {
  return { ok: false, code, message };
}

function codeOf(error: unknown): string {
  return error instanceof BaseException
    ? error.errorCode
    : 'TEAM_IMPORT_INVALID';
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

/** The file at `path` as it stands, or null when nothing is there (a link is its own entry). */
async function entryAt(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

/** The card a `delete_team` call raises, and its write: the library file and its builder chat go. */
@Injectable()
export class DeleteTeamCard
  implements ResourceCardAdapter<DeleteTeamArgs>, OnModuleInit
{
  readonly toolName = HOST_DELETE_TEAM_TOOL;

  constructor(
    private readonly store: TeamStoreService,
    private readonly chats: TeamChatService,
    private readonly library: TeamLibraryService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: DeleteTeamArgs): Promise<ResourceCardPrepared> {
    try {
      const wire = await this.store.get(args.slug);
      await this.library.refuseDeleteInUse(args.slug);
      const consequences: ResourceCardConsequence[] = [
        {
          kind: 'deleted',
          label: 'Team file',
          detail: `${args.slug}.team.yaml`,
          path: true,
        },
        { kind: 'deleted', label: 'Its builder chat' },
        {
          kind: 'kept',
          label: 'A copy of its file',
          detail: 'in the library’s .backups folder',
        },
        { kind: 'kept', label: 'Its memory' },
        { kind: 'kept', label: 'Its knowledge', detail: 'moves to Global' },
        {
          kind: 'kept',
          label: 'Its past runs',
          detail: 'stay in the chat list',
        },
      ];
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: { slug: args.slug, hash: wire.hash },
          input: {
            resource: 'team',
            action: 'delete',
            name: wire.team.name,
            summary: `Delete team ${wire.team.name}`,
            primary: 'Delete team',
            consequences,
          },
        },
      };
    } catch (error) {
      return refusalOf(error);
    }
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { slug, hash } = plan as { slug: string; hash: string };
    try {
      if ((await this.store.get(slug)).hash !== hash) {
        return {
          status: 'not-saved',
          reason: 'the team changed since the card was shown',
        };
      }
      await this.chats.deleteTeam(slug, 'keep', 'global');
      return { status: 'saved', id: slug };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}

/** The card an `import_team` call raises, and its write: the agents, teams and documents of one file. */
@Injectable()
export class ImportTeamCard
  implements ResourceCardAdapter<ImportTeamArgs>, OnModuleInit
{
  readonly toolName = HOST_IMPORT_TEAM_TOOL;

  constructor(
    private readonly exchange: LibraryExchangeService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: ImportTeamArgs): Promise<ResourceCardPrepared> {
    if (!isAbsoluteYamlPath(args.path)) {
      return refused(
        'INVALID_PATH',
        'an import needs an absolute path to a .yaml or .yml file',
      );
    }
    let preview: LibraryImportPreview;
    try {
      preview = await this.exchange.preview({ path: args.path, use: [] });
    } catch (error) {
      return refused(
        codeOf(error),
        'that file is not a readable agent or team: nothing was read into the card',
      );
    }
    const added = preview.items.some(({ state }) => state !== 'same');
    if (!added) {
      return refused(
        'NOTHING_TO_IMPORT',
        `${preview.name} is already in the library, the same as in the file`,
      );
    }
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: { path: args.path, hash: preview.hash },
        input: {
          resource: preview.kind,
          action: 'import',
          name: preview.name,
          summary: `Import ${preview.kind} ${preview.name}`,
          primary: 'Import',
          path: args.path,
          rows: preview.items.map((item) => ({
            label: item.kind === 'team' ? 'Team' : 'Agent',
            value: importedAs(item),
          })),
          notices: [
            'New agents start in Ask and cannot be called by other agents',
            ...(preview.documents.length === 0
              ? []
              : [
                  `${preview.documents.length} knowledge document${preview.documents.length === 1 ? '' : 's'} wait for your review in ${preview.documentsPlace ?? preview.name}`,
                ]),
            ...preview.documents
              .filter(({ handle, as }) => handle !== as)
              .map(
                ({ title, handle, as }) =>
                  `“${title}” gets the handle ${as}: ${handle} is taken there`,
              ),
          ],
        },
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { path, hash } = plan as { path: string; hash: string };
    try {
      const imported = await this.exchange.importFrom({ path, hash, use: [] });
      return { status: 'saved', id: imported.id };
    } catch (error) {
      if (error instanceof BaseException) {
        return {
          status: 'not-saved',
          reason:
            error.errorCode === 'LIBRARY_FILE_CHANGED'
              ? 'the file changed since the card was shown'
              : 'the file could not be imported',
        };
      }
      throw error;
    }
  }
}

function importedAs({ name, as, state }: LibraryImportItem): string {
  switch (state) {
    case 'same':
      return `${name} — the same as yours, yours is used`;
    case 'renamed':
      return `${name}, added as ${as}`;
    default:
      return `${as} — new`;
  }
}

/** The card an `export_team` call raises, and its write: a team or an agent, with all it stands on, as one file at a path the user chose. */
@Injectable()
export class ExportTeamCard
  implements ResourceCardAdapter<ExportTeamArgs>, OnModuleInit
{
  readonly toolName = HOST_EXPORT_TEAM_TOOL;

  constructor(
    private readonly exchange: LibraryExchangeService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: ExportTeamArgs): Promise<ResourceCardPrepared> {
    if (!isAbsoluteYamlPath(args.path)) {
      return refused(
        'INVALID_PATH',
        'an export needs an absolute path to a .yaml or .yml file',
      );
    }
    if ((args.slug === undefined) === (args.agent === undefined)) {
      return refused(
        'INVALID_ARGUMENTS',
        'name one of the two: a team by its slug, or an agent by its id',
      );
    }
    const entry = await entryAt(args.path);
    if (entry?.isSymbolicLink()) {
      return refused(
        'TEAM_EXPORT_LINK',
        'that path is a link: choose a plain file path',
      );
    }
    const kind = args.agent === undefined ? 'team' : 'agent';
    const id = args.agent ?? args.slug!;
    try {
      const options = await this.exchange.options(kind, id);
      const documents = options.documents.filter(({ ticked }) => ticked);
      const existed = entry !== null;
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: {
            kind,
            id,
            path: args.path,
            existed,
            documentIds: documents.map((document) => document.id),
          },
          input: {
            resource: kind,
            action: 'export',
            name: options.name,
            summary: `Export ${kind} ${options.name}`,
            primary: 'Export',
            path: args.path,
            rows: [
              ...(options.baseTeam === null
                ? []
                : [{ label: 'Based on', value: options.baseTeam }]),
              {
                label: 'Agents',
                value: options.agents.map(({ name }) => name).join(', '),
              },
              ...(documents.length === 0
                ? []
                : [
                    {
                      label: 'Knowledge',
                      value: documents.map(({ title }) => title).join(', '),
                    },
                  ]),
            ],
            notices: [
              'Whoever gets this file can read all of it',
              ...(existed
                ? ['A file is already there and will be replaced']
                : []),
            ],
          },
        },
      };
    } catch (error) {
      return refusalOf(error);
    }
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { kind, id, path, existed, documentIds } = plan as {
      kind: LibraryExchangeKind;
      id: string;
      path: string;
      existed: boolean;
      documentIds: string[];
    };
    try {
      const entry = await entryAt(path);
      if (entry?.isSymbolicLink()) {
        return { status: 'not-saved', reason: 'the target is a link now' };
      }
      if (!existed && entry !== null) {
        return {
          status: 'not-saved',
          reason: 'a file appeared at that path since the card was shown',
        };
      }
      await this.exchange.exportTo({ kind, id, path, documentIds });
      return { status: 'saved', note: path };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}
