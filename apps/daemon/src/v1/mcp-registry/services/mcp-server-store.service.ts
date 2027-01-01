import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import { environment } from '../../../environments';
import {
  ApprovedFileStore,
  type StoredApprovedFile,
} from '../../../utils/approved-file-store';
import {
  MCP_GLOBAL_DIR,
  MCP_NPX_DIR,
  MCP_PROJECTS_DIR,
  MCP_SERVER_NAME_RE,
  MCP_SERVER_SUFFIX,
  MCP_SERVERS_DIR_NAME,
  type McpServerFile,
} from '../mcp-registry.types';
import { readMcpServerText } from '../utils/mcp-server-file';
import { McpRegistryEventBus } from './mcp-registry-events.bus';

export interface McpServerStoreOptions {
  /** Directory override (test seam); default `<userData>/mcp-servers`. */
  root?: string;
}

/** A project id is a path segment here, so it must be one. */
const PROJECT_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

export type StoredMcpServer = StoredApprovedFile<McpServerFile>;

/**
 * The registry's files: `<root>/global/<name>.mcp.yaml` and
 * `<root>/projects/<projectId>/<name>.mcp.yaml`, each approved only while its
 * text equals its copy in `.approved/` beside it.
 */
@Injectable()
export class McpServerStoreService {
  readonly root: string;
  /** Where npx, pnpm, yarn and bun find the packages of the global servers, whatever folder those work in. */
  readonly npxDir: string;
  private readonly stores = new Map<string, ApprovedFileStore<McpServerFile>>();

  constructor(
    options: McpServerStoreOptions = {},
    private readonly events?: McpRegistryEventBus,
  ) {
    this.root =
      options.root ?? join(environment.userDataDir, MCP_SERVERS_DIR_NAME);
    this.npxDir = join(this.root, MCP_NPX_DIR);
  }

  /** `global`, or the project's own list. */
  files(projectId: string | null): ApprovedFileStore<McpServerFile> {
    const scope = projectId ?? MCP_GLOBAL_DIR;
    const cached = this.stores.get(scope);
    if (cached !== undefined) {
      return cached;
    }
    const files = new ApprovedFileStore<McpServerFile>({
      dir: this.dirOf(projectId),
      suffix: MCP_SERVER_SUFFIX,
      key: MCP_SERVER_NAME_RE,
      keyRule:
        'An MCP server name is lowercase letters and digits, joined by single - or _',
      noun: 'MCP server',
      code: 'MCP_SERVER',
      keyCode: 'MCP_SERVER_NAME_INVALID',
      read: readMcpServerText,
      onChange: () => this.events?.publish({ scope, reason: 'changed' }),
      backupsGoWithFile: true,
      isPrivate: true,
    });
    this.stores.set(scope, files);
    return files;
  }

  /** Every server of a project's folder goes with it, approved copies and backups included. */
  async removeProject(projectId: string): Promise<void> {
    this.stores.delete(projectId);
    await rm(this.dirOf(projectId), { recursive: true, force: true });
    this.events?.publish({ scope: projectId, reason: 'changed' });
  }

  private dirOf(projectId: string | null): string {
    if (projectId === null) {
      return join(this.root, MCP_GLOBAL_DIR);
    }
    if (!PROJECT_ID_RE.test(projectId)) {
      throw new BadRequestException(
        'MCP_SERVER_SCOPE_INVALID',
        `not a project id: ${projectId}`,
      );
    }
    return join(this.root, MCP_PROJECTS_DIR, projectId);
  }
}

/** The list of the servers a Mac gave its chats here, whatever their project. */
export function listOfMac(geniroId: string): string {
  return `mac-${geniroId}`;
}

/** Whether a list is every chat's, not one project's: this Geniro's own, or a Mac's. */
export function isForEveryProject(list: string | null): boolean {
  return list === null || list.startsWith('mac-');
}

/** A server id: `global/<name>` or `project/<projectId>/<name>`. */
export function mcpServerId(projectId: string | null, name: string): string {
  return projectId === null ? `global/${name}` : `project/${projectId}/${name}`;
}

/** The list and the name of a server id. */
export function mcpServerPlaceOf(id: string): {
  projectId: string | null;
  name: string;
} {
  const parts = id.split('/');
  return parts[0] === 'project'
    ? { projectId: parts[1] ?? null, name: parts.slice(2).join('/') }
    : { projectId: null, name: parts.slice(1).join('/') };
}

/** `global`, or the project id, of a server id. */
export function mcpServerScopeOf(id: string): string {
  return mcpServerPlaceOf(id).projectId ?? 'global';
}
