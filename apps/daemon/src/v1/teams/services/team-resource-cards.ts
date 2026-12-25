import type { Stats } from 'node:fs';
import { lstat } from 'node:fs/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { BaseException } from '@packages/common';

import {
  HOST_DELETE_TEAM_TOOL,
  HOST_EXPORT_TEAM_TOOL,
  HOST_IMPORT_TEAM_TOOL,
  type HostResourceOutcome,
  type ResourceCardConsequence,
  type ResourceCardMember,
} from '../../agents/chat.types';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import { notSavedOf, refusalOf } from '../../agents/utils/resource-card-values';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Team } from '../teams.types';
import { isAbsoluteYamlPath } from '../utils/team-file-paths';
import { isUnattendedApproval } from '../utils/unattended';
import { TeamChatService } from './team-chat.service';
import { TeamStoreService } from './team-store.service';

export interface DeleteTeamArgs {
  slug: string;
}

export interface ImportTeamArgs {
  path: string;
}

export interface ExportTeamArgs {
  slug: string;
  path: string;
}

const UNREADABLE_TEAM_FILE =
  'that file is not a readable team: nothing was read into the card';

function refused(code: string, message: string): ResourceCardPrepared {
  return { ok: false, code, message };
}

function codeOf(error: unknown): string {
  return error instanceof BaseException
    ? error.errorCode
    : 'TEAM_IMPORT_INVALID';
}

/**
 * The MCP servers a member may use, one line: every server, every server but
 * the named ones, or only the named ones (`only: none` when none).
 */
function mcpServersOf(
  allowed: string[] | undefined,
  disabled: string[] | undefined,
): string[] {
  if (allowed !== undefined) {
    return [
      allowed.length === 0 ? 'only: none' : `only: ${allowed.join(', ')}`,
    ];
  }
  const off = disabled ?? [];
  return [off.length === 0 ? 'all' : `all except: ${off.join(', ')}`];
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
    private readonly em: EntityManager,
    private readonly store: TeamStoreService,
    private readonly chats: TeamChatService,
    private readonly projects: ProjectDao,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: DeleteTeamArgs): Promise<ResourceCardPrepared> {
    try {
      const wire = await this.store.get(args.slug);
      const affected = (await this.projects.listAll(this.em.fork())).filter(
        (project) => project.teamSlug === args.slug,
      );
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
        ...affected.map((project) => ({
          kind: 'affected' as const,
          label: project.name,
          detail:
            'its board cards will not start until another team or agent is chosen',
        })),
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

/** The card an `import_team` call raises, and its write: a team file copied into the library. */
@Injectable()
export class ImportTeamCard
  implements ResourceCardAdapter<ImportTeamArgs>, OnModuleInit
{
  readonly toolName = HOST_IMPORT_TEAM_TOOL;

  constructor(
    private readonly store: TeamStoreService,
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
    let preview: Awaited<ReturnType<TeamStoreService['previewImport']>>;
    try {
      preview = await this.store.previewImport(args.path);
    } catch (error) {
      return refused(codeOf(error), UNREADABLE_TEAM_FILE);
    }
    const { team } = preview;
    const members = this.memberRowsOf(team);
    const notices = members
      .filter((member) => member.runsUnasked)
      .map(
        (member) =>
          `${member.name} runs without asking: its CLI acts without an approval step`,
      );
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: { path: args.path, hash: preview.hash },
        input: {
          resource: 'team',
          action: 'import',
          name: team.name,
          summary: `Import team ${team.name}`,
          primary: 'Import',
          path: args.path,
          members,
          ...(notices.length > 0 ? { notices } : {}),
        },
      },
    };
  }

  private memberRowsOf(team: Team): ResourceCardMember[] {
    return team.members.flatMap((member) => [
      this.memberRow({
        name: member.name,
        agent: member.agent,
        model: member.model,
        approval: member.approval,
        configDir: member.configDir,
        mcpAllowed: member.mcpAllowed,
        mcpDisabled: member.mcpDisabled,
      }),
      ...(member.pool ?? []).map((pool, index) =>
        this.memberRow({
          name: `${member.name}, pool member ${index + 2}`,
          agent: pool.agent,
          model: pool.model,
          approval: pool.approval ?? member.approval,
          configDir: pool.configDir,
          mcpAllowed: pool.mcpAllowed,
          mcpDisabled: pool.mcpDisabled,
        }),
      ),
    ]);
  }

  private memberRow(source: {
    name: string;
    agent: string;
    model?: string;
    approval: string;
    configDir?: string;
    mcpAllowed?: string[];
    mcpDisabled?: string[];
  }): ResourceCardMember {
    return {
      name: source.name,
      agent: source.agent,
      model: source.model ?? null,
      approval: source.approval,
      runsUnasked: isUnattendedApproval(source.approval),
      profile:
        source.configDir === undefined
          ? null
          : this.resources.profileName(source.configDir),
      mcpServers: mcpServersOf(source.mcpAllowed, source.mcpDisabled),
    };
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { path, hash } = plan as { path: string; hash: string };
    try {
      if ((await this.store.previewImport(path)).hash !== hash) {
        return {
          status: 'not-saved',
          reason: 'the file changed since the card was shown',
        };
      }
      const imported = await this.store.importFrom(path);
      return { status: 'saved', id: imported.slug };
    } catch (error) {
      if (error instanceof BaseException) {
        return {
          status: 'not-saved',
          reason: 'the team could not be imported',
        };
      }
      throw error;
    }
  }
}

/** The card an `export_team` call raises, and its write: a library team copied to a path the user chose. */
@Injectable()
export class ExportTeamCard
  implements ResourceCardAdapter<ExportTeamArgs>, OnModuleInit
{
  readonly toolName = HOST_EXPORT_TEAM_TOOL;

  constructor(
    private readonly store: TeamStoreService,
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
    const entry = await entryAt(args.path);
    if (entry?.isSymbolicLink()) {
      return refused(
        'TEAM_EXPORT_LINK',
        'that path is a link: choose a plain file path',
      );
    }
    try {
      const wire = await this.store.get(args.slug);
      const existed = entry !== null;
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: { slug: args.slug, path: args.path, existed },
          input: {
            resource: 'team',
            action: 'export',
            name: wire.team.name,
            summary: `Export team ${wire.team.name}`,
            primary: 'Export',
            path: args.path,
            ...(existed
              ? { notices: ['A file is already there and will be replaced'] }
              : {}),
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
    const { slug, path, existed } = plan as {
      slug: string;
      path: string;
      existed: boolean;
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
      await this.store.exportTo(slug, path);
      return { status: 'saved', note: path };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}
